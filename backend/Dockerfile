FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    DJANGO_SETTINGS_MODULE=drp.settings.production

WORKDIR /app

# psycopg2 needs libpq; WeasyPrint needs Pango to draw receipts
RUN apt-get update && apt-get install -y --no-install-recommends \
    libpq-dev gcc \
    libpango-1.0-0 libpangoft2-1.0-0 libharfbuzz-subset0 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY . .

# Static files for the admin pages. The values here are placeholders that exist only during the build.
RUN DJANGO_SECRET_KEY=build-only-placeholder-build-only-placeholder-build-only \
    ALLOWED_HOSTS=localhost FRONTEND_URL=https://localhost CORS_ALLOWED_ORIGINS=https://localhost \
    CORE_DB_PASSWORD=x DONATION_DB_PASSWORD=x PAYMENT_DB_PASSWORD=x REDIS_URL=redis://localhost:6379/0 \
    python manage.py collectstatic --noinput

# Run as an ordinary user, not root. /data holds private files until SharePoint is connected.
RUN useradd --create-home --uid 10001 drp \
    && mkdir -p /data/proofs /data/receipts \
    && chown -R drp /data
USER drp

EXPOSE 8000

# The worker and scheduler use the same image with a different command
CMD ["sh", "-c", "gunicorn drp.wsgi:application --bind 0.0.0.0:8000 --workers ${GUNICORN_WORKERS:-3} --timeout 60 --access-logfile - --error-logfile -"]
