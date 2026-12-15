"""
The choices on the donation form. Portal administrators edit them under Donation preferences.
Phase 7 may read them from the Salesforce picklists instead.
"""

from contextlib import contextmanager

from django.db import IntegrityError, transaction

from donation.models import DesignationOption, ReceiptIssuer

Field = DesignationOption.Field


class OptionConflict(Exception):
    """The change clashes with another choice or a receipt issuer. The message is for the administrator."""


def current_options():
    """What donors can choose now: {"donate_to": [names], "donation_type": [...], "project": [...]}"""
    options = {field: [] for field in Field.values}
    for field, name in DesignationOption.objects.filter(is_active=True).values_list("field", "name"):
        options[field].append(name)
    return options


def every_name(field):
    """Every name in a list, hidden ones included."""
    return list(DesignationOption.objects.filter(field=field).values_list("name", flat=True))


def _locked(field):
    """The whole list, held until the transaction ends so two administrators cannot mix up its order."""
    return list(DesignationOption.objects.using("donation").select_for_update().filter(field=field))


def _check_free(options, name, own_id=None):
    for other in options:
        if other.id != own_id and other.name.lower() == name.lower():
            hidden = "" if other.is_active else " It is hidden, so show it again instead."
            raise OptionConflict(f"{other.name} is already in this list.{hidden}")


@contextmanager
def _saving():
    """Two administrators adding the same name at once: the database refuses the second."""
    try:
        with transaction.atomic(using="donation"):
            yield
    except IntegrityError as exc:
        raise OptionConflict("Someone else just added this name. Refresh the page to see it.") from exc


def _next_position(options):
    return max((o.position for o in options), default=-1) + 1


@transaction.atomic(using="donation")
def add_option(field, name):
    options = _locked(field)
    _check_free(options, name)
    with _saving():
        return DesignationOption.objects.create(field=field, name=name, position=_next_position(options))


@transaction.atomic(using="donation")
def change_option(option, name=None, is_active=None):
    options = _locked(option.field)
    option = next(o for o in options if o.id == option.id)
    if name is not None and name != option.name:
        _check_free(options, name, option.id)
        if option.field == Field.DONATE_TO:
            _keep_issuer(option.name, name)
        option.name = name
    if is_active is not None and is_active != option.is_active:
        option.is_active = is_active
        if is_active:
            option.position = _next_position(options)  # Comes back at the end
    with _saving():
        option.save()
    return option


def _keep_issuer(old, new):
    """
    Receipts find their charity by this name. The issuer keeps the old name for gifts already made
    and recurring gifts still running, and gets the new one for gifts from now on.
    """
    issuers = list(ReceiptIssuer.objects.using("donation").select_for_update())
    for other in issuers:
        if other.is_active and new in other.covers and old not in other.covers:
            raise OptionConflict(f"{other.legal_name} already issues receipts for {new}. Use a different name.")
    # Retired issuers change too, so bringing one back does not lose the choice
    for issuer in issuers:
        if old in issuer.covers and new not in issuer.covers:
            issuer.covers = [*issuer.covers, new]
            issuer.save(update_fields=["covers", "updated_at"])


@transaction.atomic(using="donation")
def move_option(option, step):
    """Swap a choice with the one above (-1) or below (1). Returns False at the end of the list."""
    options = _locked(option.field)
    shown = [o for o in options if o.is_active]
    index = next((i for i, o in enumerate(shown) if o.id == option.id), None)
    if index is None or not 0 <= index + step < len(shown):
        return False
    shown[index], shown[index + step] = shown[index + step], shown[index]
    ordered = shown + [o for o in options if not o.is_active]
    for position, each in enumerate(ordered):
        each.position = position
    DesignationOption.objects.bulk_update(ordered, ["position"])
    return True
