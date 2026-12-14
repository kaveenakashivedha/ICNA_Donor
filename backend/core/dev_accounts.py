"""Accounts offered by the development-only login. Never available in production."""
from .models import DRPRole

DEV_ACCOUNTS = {
    "donor@drp.test": ("Test", "Donor", [DRPRole.DONOR]),
    "finance@drp.test": ("Test", "Finance", [DRPRole.FINANCE]),
    "volunteer@drp.test": ("Test", "Coordinator", [DRPRole.VOLUNTEER_COORDINATOR]),
    "admin@drp.test": ("Test", "Admin", [DRPRole.PORTAL_ADMIN]),
}
