import uuid
from django.db import models


class Donation(models.Model):
    """
    Canonical donation record. Created from a confirmed PaymentIntent (online)
    or from an OfflineGiving record (cheque/cash/bank transfer).
    Uses drp-donation-db via ServiceDatabaseRouter.
    """

    class DonationType(models.TextChoices):
        ONLINE = "online", "Online"
        OFFLINE = "offline", "Offline"

    class SyncStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        SYNCED = "synced", "Synced"
        FAILED = "failed", "Failed"
        SKIPPED = "skipped", "Skipped"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    # Cross-service reference — no FK (payment DB boundary)
    payment_intent_id = models.UUIDField(null=True, blank=True, db_index=True)
    donor_id = models.UUIDField(db_index=True)  # references core.PortalUser

    donation_type = models.CharField(max_length=20, choices=DonationType.choices, default=DonationType.ONLINE)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    currency = models.CharField(max_length=3, default="CAD")

    designation = models.CharField(max_length=255, blank=True)
    campaign_id = models.CharField(max_length=255, blank=True)
    organization_id = models.CharField(max_length=255, blank=True)
    is_anonymous = models.BooleanField(default=False)
    dedication_message = models.TextField(blank=True)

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
        ]

    def __str__(self):
        return f"Donation {self.id} — {self.amount} {self.currency}"


class OfflineGiving(models.Model):
    """
    Cheque, cash, bank-transfer, or in-kind gifts entered by staff.
    Requires Finance Admin review before a Donation record is created.
    """

    class GivingMethod(models.TextChoices):
        CHEQUE = "cheque", "Cheque"
        CASH = "cash", "Cash"
        BANK_TRANSFER = "bank_transfer", "Bank Transfer"
        IN_KIND = "in_kind", "In-Kind"
        OTHER = "other", "Other"

    class ReviewStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    donation = models.OneToOneField(
        Donation,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="offline_detail",
    )
    donor_id = models.UUIDField(db_index=True)
    entered_by_id = models.UUIDField()  # Staff user who keyed in the record

    method = models.CharField(max_length=30, choices=GivingMethod.choices)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    currency = models.CharField(max_length=3, default="CAD")
    received_date = models.DateField()
    reference_number = models.CharField(max_length=100, blank=True)
    notes = models.TextField(blank=True)

    # SharePoint document reference for proof of gift
    sharepoint_document_url = models.URLField(blank=True)

    review_status = models.CharField(max_length=20, choices=ReviewStatus.choices, default=ReviewStatus.PENDING)
    reviewed_by_id = models.UUIDField(null=True, blank=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)
    rejection_reason = models.TextField(blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        app_label = "donation"
        ordering = ["-created_at"]

    def __str__(self):
        return f"OfflineGiving {self.id} — {self.method} {self.amount}"


class TaxReceipt(models.Model):
    """
    CRA-compliant tax receipt. Generated via WeasyPrint, stored in SharePoint,
    and written back as Tax_Receipt__c on the Salesforce Opportunity.
    """

    class ReceiptStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        GENERATED = "generated", "Generated"
        ISSUED = "issued", "Issued"
        VOID = "void", "Void"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    donation = models.OneToOneField(Donation, on_delete=models.PROTECT, related_name="tax_receipt")
    donor_id = models.UUIDField(db_index=True)

    receipt_number = models.CharField(max_length=50, unique=True)
    tax_year = models.PositiveSmallIntegerField()
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    currency = models.CharField(max_length=3, default="CAD")

    # PDF storage
    sharepoint_url = models.URLField(blank=True)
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

    def __str__(self):
        return f"Receipt {self.receipt_number} — {self.tax_year}"


class ReceiptBatch(models.Model):
    """
    Annual batch run that groups receipts by tax year for bulk generation.
    Triggered by Finance Admin via the portal.
    """

    class BatchStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        RUNNING = "running", "Running"
        COMPLETED = "completed", "Completed"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tax_year = models.PositiveSmallIntegerField()
    initiated_by_id = models.UUIDField()

    status = models.CharField(max_length=20, choices=BatchStatus.choices, default=BatchStatus.PENDING)
    total_receipts = models.PositiveIntegerField(default=0)
    generated_count = models.PositiveIntegerField(default=0)
    failed_count = models.PositiveIntegerField(default=0)
    error_log = models.TextField(blank=True)

    started_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        app_label = "donation"
        ordering = ["-tax_year", "-created_at"]

    def __str__(self):
        return f"ReceiptBatch {self.tax_year} — {self.status}"
