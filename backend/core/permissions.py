from rest_framework.permissions import BasePermission
from .models import DRPRole


class IsDonor(BasePermission):
    def has_permission(self, request, view):
        return request.user.is_authenticated and request.user.has_role(DRPRole.DONOR)


class IsFinanceAdmin(BasePermission):
    def has_permission(self, request, view):
        return request.user.is_authenticated and request.user.has_role(DRPRole.FINANCE)


class IsVolunteerCoordinator(BasePermission):
    def has_permission(self, request, view):
        return request.user.is_authenticated and request.user.has_role(DRPRole.VOLUNTEER_COORDINATOR)


class IsPortalAdmin(BasePermission):
    def has_permission(self, request, view):
        return request.user.is_authenticated and request.user.has_role(DRPRole.PORTAL_ADMIN)


class IsFinanceOrPortalAdmin(BasePermission):
    def has_permission(self, request, view):
        return request.user.is_authenticated and (
            request.user.has_role(DRPRole.FINANCE) or request.user.has_role(DRPRole.PORTAL_ADMIN)
        )


class IsFinanceOrCoordinator(BasePermission):
    def has_permission(self, request, view):
        return request.user.is_authenticated and (
            request.user.has_role(DRPRole.FINANCE) or request.user.has_role(DRPRole.VOLUNTEER_COORDINATOR)
        )
