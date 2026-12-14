from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from core.models import AuditEvent, DRPRole, PortalUser, UserRole


class Command(BaseCommand):
    help = "Give an existing user a role. Use it to create the first Portal Administrator."

    def add_arguments(self, parser):
        parser.add_argument("email")
        parser.add_argument("role", choices=DRPRole.values)

    @transaction.atomic
    def handle(self, *args, email, role, **options):
        user = PortalUser.objects.filter(email__iexact=email).first()
        if not user:
            raise CommandError(f"No user with email {email}. They need to sign in once first.")
        if user.has_role(role):
            self.stdout.write(f"{user.email} already has the role {role}.")
            return
        UserRole.objects.create(user=user, role=role)
        AuditEvent.objects.create(
            action="user.role_granted_by_command",
            resource_type="portal_user",
            resource_id=str(user.id),
            metadata={"role": role},
        )
        self.stdout.write(self.style.SUCCESS(f"Gave {user.email} the role {role}."))
