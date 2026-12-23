from pathlib import Path
from decouple import config

BASE_DIR = Path(__file__).resolve().parent.parent.parent

SECRET_KEY = config("DJANGO_SECRET_KEY")

DEBUG = False

ALLOWED_HOSTS = config("ALLOWED_HOSTS", default="").split(",")

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    # Third party
    "rest_framework",
    "rest_framework_simplejwt",
    "rest_framework_simplejwt.token_blacklist",
    "corsheaders",
    "django_celery_beat",
    "django_celery_results",
    # DRP services
    "core",
    "payment",
    "donation",
    "communication",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "drp.urls"

# Django's own admin pages. Production turns them off unless ADMIN_ENABLED is set.
ADMIN_ENABLED = True

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [BASE_DIR / "templates"],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.debug",
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "drp.wsgi.application"

# --- Databases ---
# 3 logical databases following DRP data ownership boundaries.
# Each service only reads/writes its own database via the router.
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": config("CORE_DB_NAME", default="drp_core"),
        "USER": config("CORE_DB_USER", default="drp"),
        "PASSWORD": config("CORE_DB_PASSWORD"),
        "HOST": config("CORE_DB_HOST", default="localhost"),
        "PORT": config("CORE_DB_PORT", default="5432"),
        "OPTIONS": {"connect_timeout": 10},
    },
    "donation": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": config("DONATION_DB_NAME", default="drp_donation"),
        "USER": config("DONATION_DB_USER", default="drp"),
        "PASSWORD": config("DONATION_DB_PASSWORD"),
        "HOST": config("DONATION_DB_HOST", default="localhost"),
        "PORT": config("DONATION_DB_PORT", default="5433"),
        "OPTIONS": {"connect_timeout": 10},
    },
    "payment": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": config("PAYMENT_DB_NAME", default="drp_payment"),
        "USER": config("PAYMENT_DB_USER", default="drp"),
        "PASSWORD": config("PAYMENT_DB_PASSWORD"),
        "HOST": config("PAYMENT_DB_HOST", default="localhost"),
        "PORT": config("PAYMENT_DB_PORT", default="5434"),
        "OPTIONS": {"connect_timeout": 10},
    },
}

DATABASE_ROUTERS = ["drp.routers.ServiceDatabaseRouter"]

# --- DRF ---
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticated",
    ],
    "DEFAULT_RENDERER_CLASSES": [
        "rest_framework.renderers.JSONRenderer",
    ],
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    "PAGE_SIZE": 50,
    "EXCEPTION_HANDLER": "core.exceptions.drp_exception_handler",
    # Limits count per signed-in person. See drp/throttling.py
    "DEFAULT_THROTTLE_CLASSES": ["drp.throttling.SignedInRateThrottle"],
    "DEFAULT_THROTTLE_RATES": {"user": config("API_RATE_LIMIT", default="600/min")},
}

# --- JWT ---
from datetime import timedelta

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=15),
    "REFRESH_TOKEN_LIFETIME": timedelta(hours=12),  # People sign in again after this
    "ALGORITHM": "HS256",
    "SIGNING_KEY": config("DJANGO_SECRET_KEY"),
}

# --- Microsoft Entra External ID ---
ENTRA_TENANT_ID = config("ENTRA_TENANT_ID", default="")
ENTRA_CLIENT_ID = config("ENTRA_CLIENT_ID", default="")
ENTRA_CLIENT_SECRET = config("ENTRA_CLIENT_SECRET", default="")
# External ID tenants use ciamlogin.com. Override these if ICNA uses a custom domain.
ENTRA_AUTHORITY = config(
    "ENTRA_AUTHORITY", default=f"https://{ENTRA_TENANT_ID}.ciamlogin.com/{ENTRA_TENANT_ID}"
)
ENTRA_ISSUER = config("ENTRA_ISSUER", default=f"{ENTRA_AUTHORITY}/v2.0")
ENTRA_JWKS_URL = config("ENTRA_JWKS_URL", default=f"{ENTRA_AUTHORITY}/discovery/v2.0/keys")

# Passwordless test accounts. Only development settings can turn this on.
DEV_LOGIN_ENABLED = False

# --- Azure Monitor (Application Insights). Blank: nothing is sent. ---
APPLICATIONINSIGHTS_CONNECTION_STRING = config("APPLICATIONINSIGHTS_CONNECTION_STRING", default="")

# --- Stripe ---
STRIPE_SECRET_KEY = config("STRIPE_SECRET_KEY", default="")
STRIPE_WEBHOOK_SECRET = config("STRIPE_WEBHOOK_SECRET", default="")
STRIPE_PUBLISHABLE_KEY = config("STRIPE_PUBLISHABLE_KEY", default="")

# --- PayPal ---
PAYPAL_CLIENT_ID = config("PAYPAL_CLIENT_ID", default="")
PAYPAL_CLIENT_SECRET = config("PAYPAL_CLIENT_SECRET", default="")
PAYPAL_WEBHOOK_ID = config("PAYPAL_WEBHOOK_ID", default="")
PAYPAL_LIVE = config("PAYPAL_LIVE", default=False, cast=bool)  # False: PayPal's sandbox, with no real money

# --- Salesforce ---
SF_USERNAME = config("SF_USERNAME", default="")
SF_PASSWORD = config("SF_PASSWORD", default="")
SF_SECURITY_TOKEN = config("SF_SECURITY_TOKEN", default="")
SF_DOMAIN = config("SF_DOMAIN", default="login")  # 'test' for sandbox

# --- SharePoint / MS Graph ---
SHAREPOINT_TENANT_ID = config("SHAREPOINT_TENANT_ID", default="")
SHAREPOINT_CLIENT_ID = config("SHAREPOINT_CLIENT_ID", default="")
SHAREPOINT_CLIENT_SECRET = config("SHAREPOINT_CLIENT_SECRET", default="")
SHAREPOINT_SITE_URL = config("SHAREPOINT_SITE_URL", default="")
SHAREPOINT_RECEIPT_LIBRARY = config("SHAREPOINT_RECEIPT_LIBRARY", default="Tax Receipts")
SHAREPOINT_PROOF_LIBRARY = config("SHAREPOINT_PROOF_LIBRARY", default="Offline Giving Proof")

# --- Tax receipts ---
# Until this is on, every receipt is marked as a sample. Turn it on only when ICNA Finance
# has approved the template, the issuer details and the numbering.
RECEIPTS_LIVE = config("RECEIPTS_LIVE", default=False, cast=bool)

# --- Azure Communication Services ---
ACS_CONNECTION_STRING = config("ACS_CONNECTION_STRING", default="")
ACS_SENDER_ADDRESS = config("ACS_SENDER_ADDRESS", default="")
EMAIL_BRAND = config("EMAIL_BRAND", default="ICNA Donor Portal")  # Shown at the top of every email

# --- Celery ---
CELERY_BROKER_URL = config("REDIS_URL", default="redis://localhost:6379/0")
CELERY_RESULT_BACKEND = "django-db"
CELERY_ACCEPT_CONTENT = ["json"]
CELERY_TASK_SERIALIZER = "json"
CELERY_RESULT_SERIALIZER = "json"
CELERY_TIMEZONE = "UTC"
CELERY_BEAT_SCHEDULE = {
    # Safety nets: normally events are delivered as soon as they happen
    "deliver-payment-events": {"task": "tasks.payment_tasks.deliver_payment_events", "schedule": 60.0},
    "check-pending-payments": {"task": "tasks.payment_tasks.check_pending_payments", "schedule": 600.0},
    "check-pending-refunds": {"task": "tasks.payment_tasks.check_pending_refunds", "schedule": 600.0},
    "check-recurring-giving": {"task": "tasks.payment_tasks.check_recurring_giving", "schedule": 3600.0},
    "deliver-donation-events": {"task": "tasks.donation_tasks.deliver_donation_events", "schedule": 60.0},
    "finish-receipts": {"task": "tasks.donation_tasks.finish_receipts", "schedule": 600.0},
    "deliver-core-events": {"task": "tasks.core_tasks.deliver_core_events", "schedule": 60.0},
    "remind-volunteers": {"task": "tasks.core_tasks.remind_volunteers", "schedule": 600.0},
    "send-waiting-emails": {"task": "tasks.communication_tasks.send_waiting_emails", "schedule": 60.0},
    "compare-with-gateway": {"task": "tasks.payment_tasks.compare_with_gateway", "schedule": 6 * 3600.0},
}
CELERY_BEAT_SCHEDULER = "django_celery_beat.schedulers:DatabaseScheduler"

# --- CORS ---
CORS_ALLOWED_ORIGINS = config("CORS_ALLOWED_ORIGINS", default="http://localhost:3000").split(",")
CORS_ALLOW_CREDENTIALS = True

# --- Frontend URL (for receipt links in emails) ---
FRONTEND_URL = config("FRONTEND_URL", default="http://localhost:3000")

# --- Static ---
STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

# --- Files ---
# Private: only the API hands these out, after checking who asks.
LOCAL_FILES = {
    name: {"BACKEND": "django.core.files.storage.FileSystemStorage", "OPTIONS": {"location": location}}
    for name, location in {
        "proofs": config("PROOF_STORAGE_DIR", default=str(BASE_DIR / "private")),
        "receipts": config("RECEIPT_STORAGE_DIR", default=str(BASE_DIR / "private")),
    }.items()
}
SHAREPOINT_FILES = {
    name: {"BACKEND": "drp.sharepoint.SharePointStorage", "OPTIONS": {"library": library}}
    for name, library in {"proofs": SHAREPOINT_PROOF_LIBRARY, "receipts": SHAREPOINT_RECEIPT_LIBRARY}.items()
}
STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
    **(SHAREPOINT_FILES if SHAREPOINT_CLIENT_SECRET else LOCAL_FILES),
}

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

AUTH_USER_MODEL = "core.PortalUser"

LANGUAGE_CODE = "en-us"
# Stored in UTC. Local time decides which calendar (and tax) year a gift belongs to.
TIME_ZONE = "America/Toronto"
USE_I18N = True
USE_TZ = True
