from .base import *

DEBUG = True

DEV_LOGIN_ENABLED = config("DEV_LOGIN_ENABLED", default=True, cast=bool)

ALLOWED_HOSTS = ["*"]

CORS_ALLOW_ALL_ORIGINS = True

# Detailed logging in dev
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "handlers": {
        "console": {"class": "logging.StreamHandler"},
    },
    "root": {
        "handlers": ["console"],
        "level": "DEBUG",
    },
    "loggers": {
        "django": {"handlers": ["console"], "level": "INFO", "propagate": False},
        "stripe": {"handlers": ["console"], "level": "INFO", "propagate": False},
        "fontTools": {"handlers": ["console"], "level": "WARNING", "propagate": False},  # Very chatty when making PDFs
        "weasyprint": {"handlers": ["console"], "level": "WARNING", "propagate": False},
    },
}
