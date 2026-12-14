from core.models import AuditEvent


def record_audit(request, action, resource_type, resource_id, metadata):
    """Note who did what. Metadata must be plain JSON values."""
    AuditEvent.objects.create(
        user=request.user,
        action=action,
        resource_type=resource_type,
        resource_id=str(resource_id),
        metadata=metadata,
        ip_address=request.META.get("REMOTE_ADDR") or None,
    )
