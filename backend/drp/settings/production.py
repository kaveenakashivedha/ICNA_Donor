from django.core.exceptions import ImproperlyConfigured

from .base import *

DEBUG = False
DEV_LOGIN_ENABLED = False

# Refuse to start with settings that are only safe on a laptop
if len(SECRET_KEY) < 50 or "replace" in SECRET_KEY:
    raise ImproperlyConfigured("DJANGO_SECRET_KEY must be a random string of at least 50 characters.")
if not [host for host in ALLOWED_HOSTS if host] or "*" in ALLOWED_HOSTS:
    raise ImproperlyConfigured("ALLOWED_HOSTS must list the API's host names.")
if not FRONTEND_URL.startswith("https://"):
    raise ImproperlyConfigured("FRONTEND_URL must be the portal's https:// address.")
if "*" in CORS_ALLOWED_ORIGINS:
    raise ImproperlyConfigured("CORS_ALLOWED_ORIGINS must list exact addresses.")

# --- HTTPS ---
# Azure Container Apps ends HTTPS and passes the request on, saying how it arrived in this header
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SECURE_SSL_REDIRECT = True
SECURE_REDIRECT_EXEMPT = [r"^health$"]  # Azure's health probes call over plain HTTP inside the network
SECURE_HSTS_SECONDS = 31536000
SECURE_HSTS_INCLUDE_SUBDOMAINS = True
SECURE_HSTS_PRELOAD = True
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "same-origin"
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
X_FRAME_OPTIONS = "DENY"

# Django's own admin pages are for developers. Staff use the portal.
ADMIN_ENABLED = config("ADMIN_ENABLED", default=False, cast=bool)

# --- Static files, served by the API itself ---
MIDDLEWARE.insert(MIDDLEWARE.index("django.middleware.security.SecurityMiddleware") + 1,
                  "whitenoise.middleware.WhiteNoiseMiddleware")
STORAGES["staticfiles"] = {"BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage"}

# --- Cache: shared by every API copy, so request limits add up across them ---
CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.redis.RedisCache",
        "LOCATION": config("REDIS_URL"),
        "KEY_PREFIX": "drp",
    }
}

# --- Database connections: reuse them between requests ---
for database in DATABASES.values():
    database["CONN_MAX_AGE"] = 60
    database["CONN_HEALTH_CHECKS"] = True
    database["OPTIONS"]["sslmode"] = config("DB_SSLMODE", default="require")

# --- Logging: one JSON line per message, which Azure Monitor can search ---
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "json": {
            "()": "pythonjsonlogger.json.JsonFormatter",
            "format": "%(asctime)s %(levelname)s %(name)s %(message)s",
        }
    },
    "handlers": {
        "console": {"class": "logging.StreamHandler", "formatter": "json"},
    },
    "root": {"handlers": ["console"], "level": "INFO"},
    "loggers": {
        "fontTools": {"level": "WARNING"},  # Very chatty when making PDFs
        "weasyprint": {"level": "WARNING"},
        "azure": {"level": "WARNING"},  # Logs every call to Azure otherwise
    },
}
