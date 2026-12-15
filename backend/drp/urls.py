from django.conf import settings
from django.contrib import admin
from django.urls import path, include

urlpatterns = [
    path("api/v1/auth/", include("core.urls.auth")),
    path("api/v1/donor/", include("core.urls.donor")),
    path("api/v1/dashboard/", include("core.urls.dashboard")),
    path("api/v1/campaigns/", include("core.urls.campaigns")),
    path("api/v1/payments/", include("payment.urls")),
    path("api/v1/donations/", include("donation.urls")),
    path("api/v1/receipts/", include("donation.urls_receipts")),
    path("api/v1/communications/", include("communication.urls")),
    path("api/v1/volunteer/", include("core.urls.volunteer")),
    path("api/v1/events/", include("core.urls.events")),
    path("health", include("core.urls.health")),
]

if settings.ADMIN_ENABLED:
    urlpatterns.append(path("admin/", admin.site.urls))
