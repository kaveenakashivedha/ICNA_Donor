#!/bin/sh
# Brings all three databases up to date. Run once per deployment, before the new version starts.
# Migrations only add; they never drop or reset data.
set -e
python manage.py migrate --database=default --noinput
python manage.py migrate --database=donation --noinput
python manage.py migrate --database=payment --noinput
