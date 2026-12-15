import os
from django.core.wsgi import get_wsgi_application

from drp import telemetry

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "drp.settings.production")
telemetry.start("api")
application = get_wsgi_application()
