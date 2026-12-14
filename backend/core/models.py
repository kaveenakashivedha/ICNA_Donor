import uuid
from django.contrib.auth.models import AbstractBaseUser, BaseUserManager, PermissionsMixin
from django.db import models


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
        if password:
            user.set_password(password)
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
        unique_together = ("user", "role", "organization_id")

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


class OutboxEvent(models.Model):
    """Transactional outbox — events committed atomically with business data."""

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        DELIVERED = "delivered", "Delivered"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event_type = models.CharField(max_length=100)
    payload = models.JSONField()
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    attempt_count = models.PositiveSmallIntegerField(default=0)
    last_error = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    delivered_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "outbox_events"
        ordering = ["created_at"]
