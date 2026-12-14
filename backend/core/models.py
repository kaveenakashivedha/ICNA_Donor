import uuid
from django.contrib.auth.models import AbstractBaseUser, BaseUserManager, PermissionsMixin
from django.db import models

from drp.outbox import AbstractOutboxEvent


class DRPRole(models.TextChoices):
    DONOR = "donor", "Donor"
    STAFF = "staff", "Staff"
    FINANCE = "finance", "Finance Administrator"
    VOLUNTEER_COORDINATOR = "volunteer_coordinator", "Volunteer Coordinator"
    PORTAL_ADMIN = "portal_admin", "Portal Administrator"


class PortalUserManager(BaseUserManager):
    def create_user(self, email, password=None, **extra_fields):
        email = self.normalize_email(email)
        user = self.model(email=email, **extra_fields)
        user.set_password(password)  # None marks the password unusable
        user.save(using=self._db)
        return user

    def create_superuser(self, email, password, **extra_fields):
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        return self.create_user(email, password, **extra_fields)


class PortalUser(AbstractBaseUser, PermissionsMixin):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    email = models.EmailField(unique=True)
    first_name = models.CharField(max_length=150, blank=True)
    last_name = models.CharField(max_length=150, blank=True)

    # Mailing address. An official tax receipt must show it.
    street = models.CharField(max_length=255, blank=True)
    city = models.CharField(max_length=100, blank=True)
    province = models.CharField(max_length=100, blank=True)
    postal_code = models.CharField(max_length=20, blank=True)
    country = models.CharField(max_length=100, default="Canada")

    # Entra External ID subject claim
    entra_object_id = models.CharField(max_length=255, unique=True, null=True, blank=True)

    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = []

    objects = PortalUserManager()

    class Meta:
        db_table = "portal_users"

    def __str__(self):
        return self.email

    @property
    def full_name(self):
        return f"{self.first_name} {self.last_name}".strip()

    @property
    def mailing_address(self):
        """The address as it is printed, or nothing if a part is missing."""
        if not (self.street and self.city and self.province and self.postal_code):
            return ""
        lines = [self.street, f"{self.city}, {self.province}  {self.postal_code}"]
        return "\n".join(lines if self.country in ("", "Canada") else [*lines, self.country])

    def get_roles(self):
        return list(self.roles.values_list("role", flat=True))

    def has_role(self, role: str) -> bool:
        return self.roles.filter(role=role).exists()


class UserRole(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(PortalUser, on_delete=models.CASCADE, related_name="roles")
    role = models.CharField(max_length=50, choices=DRPRole.choices)
    organization_id = models.UUIDField(null=True, blank=True)
    assigned_by = models.ForeignKey(
        PortalUser, on_delete=models.SET_NULL, null=True, related_name="assigned_roles"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "user_roles"
        constraints = [
            # Also treats two empty organizations as the same, so a role cannot be given twice
            models.UniqueConstraint(
                fields=["user", "role", "organization_id"],
                name="user_role_unique",
                nulls_distinct=False,
            ),
        ]

    def __str__(self):
        return f"{self.user.email} → {self.role}"


class SalesforceLink(models.Model):
    """Links a DRP portal user to a Salesforce Contact record."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.OneToOneField(PortalUser, on_delete=models.CASCADE, related_name="sf_link")
    sf_contact_id = models.CharField(max_length=18, unique=True)
    sf_account_id = models.CharField(max_length=18, blank=True)
    match_method = models.CharField(
        max_length=20,
        choices=[("email", "Email match"), ("created", "Contact created"), ("manual", "Manual match")],
    )
    matched_at = models.DateTimeField(auto_now_add=True)
    last_synced_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "salesforce_links"

    def __str__(self):
        return f"{self.user.email} → SF:{self.sf_contact_id}"


class NotificationPreference(models.Model):
    user = models.OneToOneField(PortalUser, on_delete=models.CASCADE, related_name="notification_prefs")
    donation_confirmation = models.BooleanField(default=True)
    receipt_issued = models.BooleanField(default=True)
    volunteer_confirmation = models.BooleanField(default=True)
    volunteer_reminder = models.BooleanField(default=True)
    finance_review = models.BooleanField(default=True)

    class Meta:
        db_table = "notification_preferences"


class EventCampaign(models.Model):
    """
    An event with its dates, shown on the donor calendar. Volunteer jobs belong to one.
    In Salesforce this is a Campaign. TODO (phase 7): sync it, along with jobs, shifts and hours.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=80)  # The limit of a Salesforce Campaign name
    description = models.TextField(blank=True)
    location = models.CharField(max_length=255, blank=True)
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    is_published = models.BooleanField(default=False)
    sf_campaign_id = models.CharField(max_length=18, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "event_campaigns"
        ordering = ["starts_at"]
        constraints = [
            models.CheckConstraint(condition=models.Q(ends_at__gt=models.F("starts_at")), name="event_ends_after_start"),
        ]

    def __str__(self):
        return self.name


class VolunteerJob(models.Model):
    """A role volunteers can take on, such as Registration desk. Its shifts say when."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    campaign = models.ForeignKey(EventCampaign, on_delete=models.PROTECT, related_name="jobs")
    name = models.CharField(max_length=80)
    description = models.TextField(blank=True)
    location = models.CharField(max_length=255, blank=True)  # Empty: same place as the event
    is_published = models.BooleanField(default=False)
    sf_job_id = models.CharField(max_length=18, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "volunteer_jobs"
        ordering = ["-created_at"]

    def __str__(self):
        return self.name


class VolunteerShift(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    job = models.ForeignKey(VolunteerJob, on_delete=models.PROTECT, related_name="shifts")
    starts_at = models.DateTimeField(db_index=True)
    ends_at = models.DateTimeField()
    places = models.PositiveIntegerField()
    cancelled_at = models.DateTimeField(null=True, blank=True)
    cancel_reason = models.TextField(blank=True)
    sf_shift_id = models.CharField(max_length=18, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "volunteer_shifts"
        ordering = ["starts_at"]
        constraints = [
            models.CheckConstraint(condition=models.Q(ends_at__gt=models.F("starts_at")), name="shift_ends_after_start"),
            models.CheckConstraint(condition=models.Q(places__gte=1), name="shift_has_places"),
        ]

    def __str__(self):
        return f"{self.job} {self.starts_at:%Y-%m-%d %H:%M}"

    @property
    def hours(self):
        return round((self.ends_at - self.starts_at).total_seconds() / 3600, 2)


class ShiftSignup(models.Model):
    """One person on one shift's roster. Someone who leaves and joins again keeps the same record."""

    class Status(models.TextChoices):
        CONFIRMED = "confirmed", "Confirmed"
        CANCELLED = "cancelled", "Cancelled"
        COMPLETED = "completed", "Completed"
        NO_SHOW = "no_show", "No-show"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    shift = models.ForeignKey(VolunteerShift, on_delete=models.PROTECT, related_name="signups")
    volunteer = models.ForeignKey(PortalUser, on_delete=models.PROTECT, related_name="shift_signups")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.CONFIRMED)
    hours = models.DecimalField(max_digits=4, decimal_places=2, null=True, blank=True)  # Once attendance is recorded
    joined_at = models.DateTimeField()
    reminded_at = models.DateTimeField(null=True, blank=True)
    sf_hours_id = models.CharField(max_length=18, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "shift_signups"
        ordering = ["joined_at"]
        constraints = [models.UniqueConstraint(fields=["shift", "volunteer"], name="signup_once_per_shift")]

    def __str__(self):
        return f"{self.volunteer} ({self.status})"


class AuditEvent(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(PortalUser, on_delete=models.SET_NULL, null=True)
    action = models.CharField(max_length=100)
    resource_type = models.CharField(max_length=50)
    resource_id = models.CharField(max_length=255)
    metadata = models.JSONField(default=dict)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "audit_events"
        ordering = ["-created_at"]


class OutboxEvent(AbstractOutboxEvent):
    """Events committed together with core data, e.g. VolunteerShiftJoined."""

    delivery_task = "tasks.core_tasks.deliver_core_events"

    class Meta(AbstractOutboxEvent.Meta):
        db_table = "outbox_events"
