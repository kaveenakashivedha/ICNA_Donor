"""Recurring gifts. The gateway charges the card on schedule; each payment becomes its own donation."""
import logging

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

from payment.gateways import GatewayError, get_gateway
from payment.models import Gateway, PaymentIntent, RecurringSchedule
from payment.services import announce_payment

logger = logging.getLogger(__name__)
Status = RecurringSchedule.Status
LIVE = [Status.ACTIVE, Status.PAST_DUE, Status.PAUSED]
PER_YEAR = {"weekly": 52, "monthly": 12, "annually": 1}


class ScheduleConflict(Exception):
    """The change does not fit the schedule's current state."""


def start_schedule(*, donor, amount, frequency, designation, gateway=Gateway.STRIPE):
    """Save the schedule first, then send the donor to the gateway for the first payment."""
    schedule = RecurringSchedule.objects.create(
        donor_id=donor.id, donor_name=donor.full_name, donor_email=donor.email,
        gateway=gateway, amount=amount, frequency=frequency, metadata=designation,
    )
    try:
        checkout = get_gateway(gateway).create_schedule_checkout(schedule)
    except GatewayError:
        RecurringSchedule.objects.filter(id=schedule.id).update(status=Status.CANCELLED)
        raise
    schedule.provider_session_id = checkout.session_id
    schedule.save(update_fields=["provider_session_id", "updated_at"])
    return schedule, checkout.url


def started(schedules):
    """Leaves out checkouts the donor never finished."""
    return schedules.exclude(provider_subscription_id=None)


@transaction.atomic(using="payment")
def refresh_schedule(schedule_id):
    """
    Copy the gateway's current state, and record payments DRP has not seen. Safe to repeat.
    The row stays locked meanwhile, so an older answer can never replace a newer one.
    """
    schedule = RecurringSchedule.objects.select_for_update().get(id=schedule_id)
    if not schedule.provider_session_id:
        return schedule
    state = get_gateway(schedule.gateway).fetch_schedule(schedule)
    if state is None:
        return schedule
    schedule.status = state.status
    schedule.next_payment_date = state.next_payment_date
    schedule.provider_subscription_id = state.provider_subscription_id or schedule.provider_subscription_id
    if state.amount:
        schedule.amount = state.amount
    if state.status == Status.CANCELLED and not schedule.cancelled_at:
        schedule.cancelled_at = timezone.now()
    schedule.save()

    for paid in state.payments:
        payment, created = PaymentIntent.objects.get_or_create(
            gateway=schedule.gateway,
            provider_payment_id=paid.provider_payment_id,
            defaults={
                "schedule": schedule,
                "donor_id": schedule.donor_id,
                "donor_name": schedule.donor_name,
                "donor_email": schedule.donor_email,
                "amount": paid.amount,
                "currency": paid.currency,
                "status": PaymentIntent.Status.SUCCEEDED,
                "metadata": schedule.metadata,
                "confirmed_at": paid.paid_at,
            },
        )
        if created:
            announce_payment(payment)
    return schedule


def refresh_schedule_by_id(gateway, schedule_id):
    if RecurringSchedule.objects.filter(id=schedule_id, gateway=gateway).exists():
        return refresh_schedule(schedule_id)
    logger.warning("Recurring gift %s is not known to DRP", schedule_id)


def _change(schedule, allowed, action):
    if schedule.status not in allowed:
        raise ScheduleConflict(f"This recurring gift is {schedule.get_status_display().lower()}.")
    action(get_gateway(schedule.gateway))
    return refresh_schedule(schedule.id)


def change_amount(schedule, amount):
    return _change(schedule, LIVE, lambda gateway: gateway.change_schedule_amount(schedule, amount))


def pause(schedule):
    return _change(schedule, [Status.ACTIVE, Status.PAST_DUE], lambda gateway: gateway.pause_schedule(schedule))


def resume(schedule):
    return _change(schedule, [Status.PAUSED], lambda gateway: gateway.resume_schedule(schedule))


def cancel(schedule):
    return _change(schedule, LIVE, lambda gateway: gateway.cancel_schedule(schedule))


def start_card_change(schedule):
    if schedule.status not in LIVE:
        raise ScheduleConflict(f"This recurring gift is {schedule.get_status_display().lower()}.")
    return get_gateway(schedule.gateway).create_card_checkout(schedule).url


def apply_new_card(gateway, schedule_id, session_id):
    schedule = RecurringSchedule.objects.filter(id=schedule_id, gateway=gateway, status__in=LIVE).first()
    if schedule:
        get_gateway(gateway).use_new_card(schedule, session_id)
        return refresh_schedule(schedule.id)


def recurring_summary(donor_id):
    """For the donor dashboard. Different frequencies are shown as one monthly amount."""
    active = RecurringSchedule.objects.filter(donor_id=donor_id, status=Status.ACTIVE)
    yearly = sum(s.amount * PER_YEAR[s.frequency] for s in active)
    return {"active": len(active), "monthly_cents": round(yearly / 12)}


def serialize_schedule(schedule):
    return {
        "id": str(schedule.id),
        "amount_cents": schedule.amount,
        "frequency": schedule.frequency,
        "status": schedule.status,
        "next_payment_date": schedule.next_payment_date,
        "given_cents": schedule.payments.filter(
            status__in=[PaymentIntent.Status.SUCCEEDED, PaymentIntent.Status.PARTIALLY_REFUNDED]
        ).aggregate(t=Sum("amount"))["t"] or 0,
        "donate_to": schedule.metadata.get("donate_to", ""),
        "donation_type": schedule.metadata.get("donation_type", ""),
        "project": schedule.metadata.get("project", ""),
        "created_at": schedule.created_at,
        "cancelled_at": schedule.cancelled_at,
    }
