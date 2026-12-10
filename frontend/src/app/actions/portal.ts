"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "~/server/db";
import { requireDonor } from "~/server/auth";
import { publish, kickOutbox } from "~/server/outbox";
import { parseCard, providerRef } from "~/server/payments";
import { addPeriod, date, money } from "~/lib/format";
import { bool, cents, int, isEmail, msg, optional, str } from "~/lib/form";

function back(path: string, text: string, kind: "ok" | "error" = "ok"): never {
  redirect(`${path}${path.includes("?") ? "&" : "?"}${kind}=${msg(text)}`);
}

async function ownPlan(form: FormData) {
  const donor = await requireDonor();
  const id = int(form, "planId");
  const plan = id ? await db.recurringPlan.findFirst({ where: { id, donorId: donor.id }, include: { organization: true } }) : null;
  if (!plan) back("/portal/recurring", "That recurring gift wasn't found.", "error");
  return { donor, plan };
}

export async function updatePlanAmountAction(form: FormData) {
  const { donor, plan } = await ownPlan(form);
  const amount = cents(form, "amount");
  if (!amount || amount < 500) back("/portal/recurring", "Recurring gifts must be at least $5.", "error");
  if (plan.status === "CANCELLED") back("/portal/recurring", "Cancelled gifts can't be changed.", "error");
  await db.$transaction(async (tx) => {
    await tx.recurringPlan.update({ where: { id: plan.id }, data: { amountCents: amount } });
    await publish(tx, "RecurringPlanUpdated", "RecurringPlan", plan.id, { donor: donor.email, amountCents: amount }, ["CRM", "PAYMENTS"]);
  });
  kickOutbox();
  back("/portal/recurring", `Your gift to ${plan.organization.name} is now ${money(amount)}.`);
}

export async function updatePlanCardAction(form: FormData) {
  const { donor, plan } = await ownPlan(form);
  const cardId = int(form, "cardId");
  const card = cardId ? await db.paymentCard.findFirst({ where: { id: cardId, donorId: donor.id } }) : null;
  if (!card) back("/portal/recurring", "Choose one of your saved cards.", "error");
  await db.recurringPlan.update({ where: { id: plan.id }, data: { cardId: card.id } });
  back("/portal/recurring", `Future gifts to ${plan.organization.name} will use ${card.brand} •••• ${card.last4}.`);
}

export async function setPlanStatusAction(form: FormData) {
  const { donor, plan } = await ownPlan(form);
  const next = str(form, "status");
  if (plan.status === "CANCELLED") back("/portal/recurring", "This gift is already cancelled.", "error");
  const data =
    next === "PAUSED"
      ? { status: "PAUSED" as const, pausedAt: new Date() }
      : next === "ACTIVE"
        ? { status: "ACTIVE" as const, pausedAt: null, nextChargeAt: plan.nextChargeAt && plan.nextChargeAt > new Date() ? plan.nextChargeAt : addPeriod(new Date(), plan.frequency) }
        : next === "CANCELLED"
          ? { status: "CANCELLED" as const, cancelledAt: new Date(), nextChargeAt: null }
          : null;
  if (!data) back("/portal/recurring", "Unknown change.", "error");
  await db.$transaction(async (tx) => {
    await tx.recurringPlan.update({ where: { id: plan.id }, data });
    await publish(tx, `RecurringPlan${data.status === "ACTIVE" ? "Resumed" : data.status === "PAUSED" ? "Paused" : "Cancelled"}`, "RecurringPlan", plan.id, { donor: donor.email }, ["CRM", "PAYMENTS"]);
  });
  kickOutbox();
  const label = data.status === "ACTIVE" ? "resumed" : data.status === "PAUSED" ? "paused" : "cancelled";
  back("/portal/recurring", `Your recurring gift to ${plan.organization.name} is ${label}.`);
}

export async function updateProfileAction(form: FormData) {
  const donor = await requireDonor();
  const firstName = str(form, "firstName", 120);
  const lastName = str(form, "lastName", 120);
  if (!firstName || !lastName) back("/portal/profile", "Enter your first and last name.", "error");
  await db.$transaction(async (tx) => {
    await tx.donor.update({
      where: { id: donor.id },
      data: {
        firstName,
        lastName,
        phone: optional(form, "phone", 64),
        addressLine1: optional(form, "addressLine1", 255),
        city: optional(form, "city", 120),
        region: optional(form, "region", 120),
        postalCode: optional(form, "postalCode", 32),
        country: optional(form, "country", 80),
      },
    });
    await publish(tx, "DonorProfileUpdated", "Donor", donor.id, { email: donor.email }, ["CRM"]);
  });
  kickOutbox();
  back("/portal/profile", "Your profile is saved.");
}

export async function updatePreferencesAction(form: FormData) {
  const donor = await requireDonor();
  await db.donor.update({
    where: { id: donor.id },
    data: {
      emailUpdates: bool(form, "emailUpdates"),
      smsUpdates: bool(form, "smsUpdates"),
      giftReminders: bool(form, "giftReminders"),
      paperReceipts: bool(form, "paperReceipts"),
    },
  });
  back("/portal/profile#preferences", "Communication preferences updated.");
}

export async function addCardAction(form: FormData) {
  const donor = await requireDonor();
  const parsed = parseCard({ number: str(form, "cardNumber", 32), expiry: str(form, "cardExpiry", 8), cvc: str(form, "cardCvc", 4), name: "" });
  if ("error" in parsed) back("/portal/profile#payment-methods", parsed.error ?? "Check the card details.", "error");
  const count = await db.paymentCard.count({ where: { donorId: donor.id } });
  await db.paymentCard.create({
    data: { donorId: donor.id, brand: parsed.brand, last4: parsed.last4, expMonth: parsed.expMonth, expYear: parsed.expYear, isDefault: count === 0, providerRef: providerRef("pm") },
  });
  back("/portal/profile#payment-methods", `${parsed.brand} •••• ${parsed.last4} added.`);
}

export async function defaultCardAction(form: FormData) {
  const donor = await requireDonor();
  const id = int(form, "cardId");
  const card = id ? await db.paymentCard.findFirst({ where: { id, donorId: donor.id } }) : null;
  if (!card) back("/portal/profile#payment-methods", "Card not found.", "error");
  await db.$transaction([
    db.paymentCard.updateMany({ where: { donorId: donor.id }, data: { isDefault: false } }),
    db.paymentCard.update({ where: { id: card.id }, data: { isDefault: true } }),
  ]);
  back("/portal/profile#payment-methods", `${card.brand} •••• ${card.last4} is now your default card.`);
}

export async function removeCardAction(form: FormData) {
  const donor = await requireDonor();
  const id = int(form, "cardId");
  const card = id ? await db.paymentCard.findFirst({ where: { id, donorId: donor.id }, include: { plans: { where: { status: { not: "CANCELLED" } } } } }) : null;
  if (!card) back("/portal/profile#payment-methods", "Card not found.", "error");
  if (card.plans.length) back("/portal/profile#payment-methods", "This card pays for a recurring gift. Move that gift to another card first.", "error");
  await db.paymentCard.delete({ where: { id: card.id } });
  back("/portal/profile#payment-methods", `${card.brand} •••• ${card.last4} removed.`);
}

export async function rsvpAction(form: FormData) {
  const donor = await requireDonor();
  const eventId = int(form, "eventId");
  const event = eventId ? await db.event.findFirst({ where: { id: eventId, status: "PUBLISHED" }, include: { _count: { select: { rsvps: true } }, rsvps: { select: { guests: true } } } }) : null;
  if (!event) back("/portal/events", "That event isn't open for RSVPs.", "error");
  const cancel = str(form, "intent") === "cancel";
  if (cancel) {
    await db.eventRsvp.deleteMany({ where: { eventId: event.id, donorId: donor.id } });
    back("/portal/events", `You're no longer going to ${event.title}.`);
  }
  const guests = Math.min(Math.max(Number(str(form, "guests")) || 0, 0), 4);
  const taken = event.rsvps.reduce((s, r) => s + 1 + r.guests, 0);
  if (event.capacity && taken + 1 + guests > event.capacity) back("/portal/events", "Sorry — that event is full.", "error");
  await db.$transaction(async (tx) => {
    await tx.eventRsvp.upsert({
      where: { eventId_donorId: { eventId: event.id, donorId: donor.id } },
      update: { guests },
      create: { eventId: event.id, donorId: donor.id, guests },
    });
    await publish(tx, "EventRsvpCreated", "Event", event.id, {
      email: donor.email,
      template: "event_rsvp",
      vars: { name: donor.firstName, event: event.title, date: date(event.startsAt, "long"), location: event.location },
    }, ["CRM", "EMAIL"]);
  });
  kickOutbox();
  back("/portal/events", `You're going to ${event.title}. A confirmation is on its way.`);
}

export async function shiftAction(form: FormData) {
  const donor = await requireDonor();
  const shiftId = int(form, "shiftId");
  const shift = shiftId
    ? await db.volunteerShift.findFirst({ where: { id: shiftId, status: "PUBLISHED" }, include: { organization: true, signups: { where: { status: { in: ["SIGNED_UP", "ATTENDED"] } } } } })
    : null;
  if (!shift) back("/portal/volunteer", "That shift isn't available.", "error");
  if (str(form, "intent") === "leave") {
    await db.$transaction(async (tx) => {
      await tx.shiftSignup.updateMany({ where: { shiftId: shift.id, donorId: donor.id, status: "SIGNED_UP" }, data: { status: "CANCELLED" } });
      await publish(tx, "VolunteerShiftLeft", "VolunteerShift", shift.id, { donor: donor.email }, ["CRM"]);
    });
    kickOutbox();
    back("/portal/volunteer", `You've left the ${shift.title} shift.`);
  }
  if (shift.startsAt < new Date()) back("/portal/volunteer", "This shift has already started.", "error");
  if (shift.signups.length >= shift.slots) back("/portal/volunteer", "That shift is full. Try another time.", "error");
  const overlap = await db.shiftSignup.findFirst({
    where: { donorId: donor.id, status: "SIGNED_UP", shiftId: { not: shift.id }, shift: { startsAt: { lt: shift.endsAt }, endsAt: { gt: shift.startsAt } } },
    include: { shift: true },
  });
  if (overlap) back("/portal/volunteer", `That overlaps with your ${overlap.shift.title} shift.`, "error");
  await db.$transaction(async (tx) => {
    await tx.shiftSignup.upsert({
      where: { shiftId_donorId: { shiftId: shift.id, donorId: donor.id } },
      update: { status: "SIGNED_UP" },
      create: { shiftId: shift.id, donorId: donor.id },
    });
    await publish(tx, "VolunteerShiftJoined", "VolunteerShift", shift.id, {
      email: donor.email,
      template: "shift_confirmed",
      vars: { name: donor.firstName, shift: shift.title, organization: shift.organization.name, date: date(shift.startsAt, "long"), location: shift.location },
    }, ["CRM", "EMAIL"]);
  });
  kickOutbox();
  back("/portal/volunteer", `You're signed up for ${shift.title}. Thank you!`);
}

export async function followAction(form: FormData) {
  const donor = await requireDonor();
  const organizationId = int(form, "organizationId");
  if (!organizationId) back("/portal/organizations", "Organization not found.", "error");
  if (str(form, "intent") === "unfollow") {
    await db.orgFollow.deleteMany({ where: { donorId: donor.id, organizationId } });
  } else {
    await db.orgFollow.upsert({
      where: { donorId_organizationId: { donorId: donor.id, organizationId } },
      update: {},
      create: { donorId: donor.id, organizationId },
    });
  }
  revalidatePath("/portal/organizations");
  redirect("/portal/organizations");
}

export async function markNotificationsReadAction() {
  const donor = await requireDonor();
  await db.notification.updateMany({ where: { donorId: donor.id, readAt: null }, data: { readAt: new Date() } });
  redirect("/portal/notifications");
}

export async function supportRequestAction(form: FormData) {
  const donor = await requireDonor();
  const subject = str(form, "subject", 200);
  const message = str(form, "message", 2000);
  const organizationId = int(form, "organizationId");
  if (!subject || !message) back("/portal/help", "Add a subject and a message.", "error");
  const org = organizationId ? await db.organization.findUnique({ where: { id: organizationId } }) : null;
  const to = org?.email ?? process.env.SUPPORT_EMAIL ?? "support@kindredrelief.example";
  if (!isEmail(to)) back("/portal/help", "That organization has no support email.", "error");
  await db.$transaction(async (tx) => {
    await publish(tx, "SupportRequested", "Donor", donor.id, {
      email: to,
      template: "support_request",
      vars: { name: `${donor.firstName} ${donor.lastName}`.trim(), donorEmail: donor.email, subject, message },
    }, ["EMAIL", "CRM"]);
  });
  kickOutbox();
  back("/portal/help", `Your message was sent to ${org?.name ?? "Kindred support"}. They'll reply by email.`);
}
