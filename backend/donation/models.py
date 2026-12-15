import uuid

from django.core.files.storage import storages
from django.core.validators import RegexValidator
from django.db import models
from django.db.models import F, Q
from django.db.models.functions import Lower

from drp.outbox import AbstractOutboxEvent


class ReviewStatus(models.TextChoices):
    """Finance review state shared by offline gifts and pledges."""

    PENDING = "pending", "Pending finance review"
    APPROVED = "approved", "Approved"
    RETURNED = "returned", "Returned for changes"
    CANCELLED = "cancelled", "Cancelled"


class TaxStatus(models.TextChoices):
    PENDING = "pending", "Pending finance review"
    ELIGIBLE = "eligible", "Eligible"
    NOT_ELIGIBLE = "not_eligible", "Not eligible"


class DonorReference(models.Model):
    """
    Who gave. Finance can record gifts for a Salesforce Contact who has never
    signed in to the portal, so either identifier is enough.
    """

    donor_id = models.UUIDField(null=True, blank=True, db_index=True)  # references core.PortalUser
    sf_contact_id = models.CharField(max_length=18, blank=True, db_index=True)
    donor_name = models.CharField(max_length=255, blank=True)
    donor_email = models.EmailField(blank=True)

    class Meta:
        abstract = True


class GiftDesignation(models.Model):
    """
    Where the gift goes. Values come from Salesforce picklists, so they are
    stored as text instead of being fixed in code.
    """

    donate_to = models.CharField(max_length=255, blank=True)  # Department_Donated__c
    donation_type = models.CharField(max_length=255, blank=True)  # Donation_Category__c, e.g. Zakat
    project = models.CharField(max_length=255, blank=True)  # Donated_For__c

    class Meta:
        abstract = True


class DesignationOption(models.Model):
    """One choice in a donation preference list. Gifts keep the name as text, so a change here never alters them."""

    class Field(models.TextChoices):
        DONATE_TO = "donate_to", "Donate to"
        DONATION_TYPE = "donation_type", "Donation type"
        PROJECT = "project", "Project"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    field = models.CharField(max_length=20, choices=Field.choices)
    name = models.CharField(max_length=80)
    position = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)  # Hidden choices stay, because gifts and receipts may use them

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        app_label = "donation"
        ordering = ["field", "position", "created_at"]
        constraints = [
            models.UniqueConstraint("field", Lower("name"), name="designation_option_unique_name"),
        ]

    def __str__(self):
        return f"{self.get_field_display()}: {self.name}"


def donor_required(name):
    return models.CheckConstraint(
        condition=Q(donor_id__isnull=False) | ~Q(sf_contact_id=""),
        name=name,
    )


def positive_amount(name):
    return models.CheckConstraint(condition=Q(amount__gt=0), name=name)


class Donation(DonorReference, GiftDesignation):
    """
    Canonical donation record. Created from a confirmed PaymentIntent (online)
    or from an approved OfflineGiving record.
    Uses drp-donation-db via ServiceDatabaseRouter.
    """

    class Channel(models.TextChoices):
        ONLINE = "online", "Online"
        OFFLINE = "offline", "Offline"

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        CONFIRMED = "confirmed", "Confirmed"
        FAILED = "failed", "Failed"
        CANCELLED = "cancelled", "Cancelled"
        PARTIALLY_REFUNDED = "partially_refunded", "Partially refunded"
        REFUNDED = "refunded", "Refunded"
        DISPUTED = "disputed", "Disputed"

    class SourceSystem(models.TextChoices):
        DRP = "drp", "DRP"
        SALESFORCE = "salesforce", "Salesforce"
        LEGACY = "legacy", "Legacy system"
        OTHER = "other", "Other"

    class SyncStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        SYNCED = "synced", "Synced"
        FAILED = "failed", "Failed"
        SKIPPED = "skipped", "Skipped"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    # Cross-service reference, so no FK. Unique so a repeated Stripe event cannot record a gift twice.
    payment_intent_id = models.UUIDField(null=True, blank=True, unique=True)

    channel = models.CharField(max_length=20, choices=Channel.choices, default=Channel.ONLINE)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    tax_status = models.CharField(max_length=20, choices=TaxStatus.choices, default=TaxStatus.PENDING)

    amount = models.DecimalField(max_digits=12, decimal_places=2)
    refunded_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    currency = models.CharField(max_length=3, default="CAD")

    campaign_id = models.CharField(max_length=255, blank=True)
    organization_id = models.CharField(max_length=255, blank=True)
    is_anonymous = models.BooleanField(default=False)
    dedication_message = models.TextField(blank=True)

    # Provenance: which system the gift came from, and its ID there
    source_system = models.CharField(max_length=20, choices=SourceSystem.choices, default=SourceSystem.DRP)
    source_donation_id = models.CharField(max_length=255, blank=True)

    # Salesforce sync
    sf_opportunity_id = models.CharField(max_length=50, blank=True, db_index=True)
    sf_sync_status = models.CharField(max_length=20, choices=SyncStatus.choices, default=SyncStatus.PENDING)
    sf_sync_attempted_at = models.DateTimeField(null=True, blank=True)
    sf_sync_error = models.TextField(blank=True)

    donated_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        app_label = "donation"
        ordering = ["-donated_at"]
        indexes = [
            models.Index(fields=["donor_id", "donated_at"]),
            models.Index(fields=["sf_sync_status", "created_at"]),
            models.Index(fields=["status", "donated_at"]),
        ]
        constraints = [
            donor_required("donation_has_donor"),
            positive_amount("donation_amount_positive"),
            models.CheckConstraint(
                condition=Q(refunded_amount__gte=0) & Q(refunded_amount__lte=F("amount")),
                name="donation_refund_within_amount",
            ),
            models.UniqueConstraint(
                fields=["source_system", "source_donation_id"],
                condition=~Q(source_donation_id=""),
                name="donation_unique_source_record",
            ),
        ]

    def __str__(self):
        return f"Donation {self.id} — {self.amount} {self.currency}"


class OfflineSubmission(DonorReference, GiftDesignation):
    """Fields shared by offline gifts and pledges, which both need finance review."""

    class SubmittedBy(models.TextChoices):
        DONOR = "donor", "Donor"
        STAFF = "staff", "Staff"

    submitted_by = models.CharField(max_length=10, choices=SubmittedBy.choices, default=SubmittedBy.DONOR)
    entered_by_id = models.UUIDField()  # Portal user who submitted the record (donor or staff)

    amount = models.DecimalField(max_digits=12, decimal_places=2)
    currency = models.CharField(max_length=3, default="CAD")
    message = models.TextField(blank=True)

    review_status = models.CharField(max_length=20, choices=ReviewStatus.choices, default=ReviewStatus.PENDING)
    reviewed_by_id = models.UUIDField(null=True, blank=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)
    review_note = models.TextField(blank=True)  # Why it was returned or cancelled

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class OfflinePledge(OfflineSubmission):
    """A promise to give offline, once or on a schedule. Not a donation until money is received."""

    class Frequency(models.TextChoices):
        ONCE = "once", "Once"
        WEEKLY = "weekly", "Weekly"
        MONTHLY = "monthly", "Monthly"
        ANNUALLY = "annually", "Annually"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    frequency = models.CharField(max_length=20, choices=Frequency.choices, default=Frequency.MONTHLY)
    next_expected_date = models.DateField(null=True, blank=True)
    end_date = models.DateField(null=True, blank=True)

    class Meta:
        app_label = "donation"
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["review_status", "created_at"])]
        constraints = [
            donor_required("pledge_has_donor"),
            positive_amount("pledge_amount_positive"),
        ]

    def __str__(self):
        return f"OfflinePledge {self.id} — {self.amount} {self.frequency}"


def proof_storage():
    """Private storage, never served by address. Configured as "proofs" in STORAGES."""
    return storages["proofs"]


class OfflineGiving(OfflineSubmission):
    """
    Cash, cheque, e-transfer, bank deposit or in-kind gift, submitted by a donor
    or entered by staff. Finance must approve it before a Donation is created.
    """

    class GivingMethod(models.TextChoices):
        CHEQUE = "cheque", "Cheque"
        CASH = "cash", "Cash"
        E_TRANSFER = "e_transfer", "E-Transfer"
        BANK_DEPOSIT = "bank_deposit", "Bank deposit"
        IN_KIND = "in_kind", "In-Kind"
        OTHER = "other", "Other"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    donation = models.OneToOneField(
        Donation,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="offline_detail",
    )
    # Set when this gift fulfils a pledge
    pledge = models.ForeignKey(
        OfflinePledge,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="gifts",
    )

    method = models.CharField(max_length=30, choices=GivingMethod.choices)
    received_date = models.DateField()
    reference_number = models.CharField(max_length=100, blank=True)
    notes = models.TextField(blank=True)

    # Proof of gift, in SharePoint when that is connected
    proof_file = models.FileField(storage=proof_storage, upload_to="offline-proofs/%Y/%m/", max_length=255, blank=True)
    sharepoint_document_url = models.URLField(max_length=1000, blank=True)
    proof_file_name = models.CharField(max_length=255, blank=True)  # The name the donor gave it

    class Meta:
        app_label = "donation"
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["review_status", "created_at"])]
        constraints = [
            donor_required("offline_has_donor"),
            positive_amount("offline_amount_positive"),
        ]

    def __str__(self):
        return f"OfflineGiving {self.id} — {self.method} {self.amount}"

    @property
    def tax_status(self):
        """Offline gifts are not tax eligible until Finance approves them."""
        if self.review_status == ReviewStatus.APPROVED:
            return self.donation.tax_status if self.donation else TaxStatus.ELIGIBLE
        if self.review_status == ReviewStatus.CANCELLED:
            return TaxStatus.NOT_ELIGIBLE
        return TaxStatus.PENDING


class ReceiptIssuer(models.Model):
    """Registered charity that issues official tax receipts."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    legal_name = models.CharField(max_length=255)
    registration_number = models.CharField(
        max_length=15,
        unique=True,
        validators=[RegexValidator(r"^\d{9}RR\d{4}$", "Use the CRA format, for example 123456789RR0001.")],
    )
    address = models.TextField()
    signatory_name = models.CharField(max_length=255, blank=True)
    signatory_title = models.CharField(max_length=255, blank=True)
    place_of_issue = models.CharField(max_length=255, blank=True)  # City and province, printed on the receipt
    receipt_prefix = models.CharField(
        max_length=10,
        blank=True,
        validators=[RegexValidator(r"^[A-Z0-9]{2,10}$", "Use 2 to 10 capital letters or digits.")],
    )
    # The "Donate to" choices this charity issues receipts for. Empty means every choice no other issuer has.
    covers = models.JSONField(default=list, blank=True)
    is_active = models.BooleanField(default=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        app_label = "donation"
        ordering = ["legal_name"]

    def __str__(self):
        return f"{self.legal_name} ({self.registration_number})"


class ReceiptSequence(models.Model):
    """The last receipt number used in a series, such as ICNA-2026. Numbers are never used again."""

    series = models.CharField(max_length=40, unique=True)
    last_number = models.PositiveIntegerField(default=0)

    class Meta:
        app_label = "donation"


class ReceiptBatch(models.Model):
    """Creates every missing receipt for a tax year. Started by Finance."""

    class BatchStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        RUNNING = "running", "Running"
        COMPLETED = "completed", "Completed"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tax_year = models.PositiveSmallIntegerField()
    initiated_by_id = models.UUIDField()

    status = models.CharField(max_length=20, choices=BatchStatus.choices, default=BatchStatus.PENDING)
    total_receipts = models.PositiveIntegerField(default=0)  # Gifts without a receipt when it started
    generated_count = models.PositiveIntegerField(default=0)
    failed_count = models.PositiveIntegerField(default=0)  # Gifts that still have no receipt
    error_log = models.TextField(blank=True)

    started_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)  # Shows whether a running batch is still moving

    class Meta:
        app_label = "donation"
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(fields=["status"], condition=Q(status="running"), name="receipt_batch_one_running"),
        ]

    def __str__(self):
        return f"ReceiptBatch {self.tax_year} — {self.status}"


def receipt_storage():
    """Private storage, never served by address. Configured as "receipts" in STORAGES."""
    return storages["receipts"]


class TaxReceipt(DonorReference):
    """
    Official tax receipt. Generated via WeasyPrint, stored in SharePoint,
    and written back to Salesforce as Tax_Receipt__c. Donor name, email and
    address are copied here so an issued receipt never changes with the profile.
    """

    class ReceiptStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        GENERATED = "generated", "Generated"
        ISSUED = "issued", "Issued"
        VOID = "void", "Void"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    # A voided receipt stays on record, so one donation can have several receipts but only one active
    donation = models.ForeignKey(Donation, on_delete=models.PROTECT, related_name="tax_receipts")
    issuer = models.ForeignKey(
        ReceiptIssuer, on_delete=models.PROTECT, null=True, blank=True, related_name="receipts"
    )
    batch = models.ForeignKey(
        ReceiptBatch, on_delete=models.SET_NULL, null=True, blank=True, related_name="receipts"
    )
    replaces = models.OneToOneField(
        "self", on_delete=models.PROTECT, null=True, blank=True, related_name="replaced_by"
    )
    donor_address = models.TextField(blank=True)

    receipt_number = models.CharField(max_length=50, unique=True)
    tax_year = models.PositiveSmallIntegerField()
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    currency = models.CharField(max_length=3, default="CAD")

    # Made before ICNA approved the template, so not valid for tax purposes
    is_sample = models.BooleanField(default=False)
    property_description = models.TextField(blank=True)  # What was given, for gifts in kind
    issued_by_id = models.UUIDField(null=True, blank=True)
    voided_by_id = models.UUIDField(null=True, blank=True)

    # PDF storage
    pdf_file = models.FileField(storage=receipt_storage, upload_to="tax-receipts/%Y/", max_length=255, blank=True)
    sharepoint_url = models.URLField(max_length=1000, blank=True)
    pdf_generated_at = models.DateTimeField(null=True, blank=True)

    # Salesforce writeback
    sf_tax_receipt_id = models.CharField(max_length=50, blank=True)

    status = models.CharField(max_length=20, choices=ReceiptStatus.choices, default=ReceiptStatus.PENDING)
    issued_at = models.DateTimeField(null=True, blank=True)
    voided_at = models.DateTimeField(null=True, blank=True)
    void_reason = models.TextField(blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        app_label = "donation"
        ordering = ["-tax_year", "-created_at"]
        constraints = [
            donor_required("receipt_has_donor"),
            positive_amount("receipt_amount_positive"),
            models.UniqueConstraint(
                fields=["donation"],
                condition=~Q(status="void"),
                name="receipt_one_active_per_donation",
            ),
            models.CheckConstraint(
                condition=Q(issuer__isnull=False) | ~Q(status="issued"),
                name="receipt_issued_has_issuer",
            ),
        ]

    def __str__(self):
        return f"Receipt {self.receipt_number} — {self.tax_year}"


class DonationOutboxEvent(AbstractOutboxEvent):
    """Events committed together with donation data, e.g. DonationConfirmed."""

    delivery_task = "tasks.donation_tasks.deliver_donation_events"

    class Meta(AbstractOutboxEvent.Meta):
        app_label = "donation"
        db_table = "donation_outbox_events"
