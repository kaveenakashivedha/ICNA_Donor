# ICNA Donor Relationship Portal

One portal where donors give, see their giving history and tax receipts, join events and volunteer. ICNA staff use it to manage offline gifts, refunds, receipts, reconciliation, events and volunteer shifts.

## How it is built

| Part | Technology | Folder |
|---|---|---|
| Portal (what people see) | Next.js 15, React server components and server actions | `frontend/` |
| API | Django 5.2 LTS and Django REST Framework | `backend/` |
| Background work | Celery worker and scheduler, with Redis | `backend/tasks/` |
| Databases | PostgreSQL 16: one database each for core, donations and payments | |
| Hosting | Azure Container Apps | `infra/` |

The browser only talks to the portal. The portal's server calls the API, and keeps sign-in tokens in httpOnly cookies.

Each service reads and writes only its own database, through a database router. Changes that other services need are written to an outbox in the same transaction, and the worker delivers them. That way a Salesforce, SharePoint or email failure never blocks or reverses a donation.

Each API service is a Django app in `backend/`:

- `core`: people, roles, sign-in, events and volunteering
- `donation`: donations, offline gifts, pledges and tax receipts
- `payment`: gateways (Stripe, PayPal), refunds, disputes, recurring gifts and reconciliation
- `communication`: emails and their delivery log

## Run it locally

You need Docker.

```bash
cp backend/.env.example backend/.env   # then set DJANGO_SECRET_KEY
docker compose up -d --build
```

- Portal: http://localhost:3000
- API health: http://localhost:8000/health

The first start applies the migrations. After changing backend code, run `docker compose restart api worker beat`. After changing frontend code, run `docker compose up -d --build frontend`.

### Test accounts

Locally, the sign-in pages list test accounts that need no password. They exist only with the development settings, and production turns them off.

| Account | Sign in at | Roles |
|---|---|---|
| `donor@drp.test` | `/sign-in` | Donor |
| `finance@drp.test` | `/staff/sign-in` | Finance |
| `volunteer@drp.test` | `/staff/sign-in` | Volunteer coordinator |
| `admin@drp.test` | `/staff/sign-in` | Portal administrator |

Real sign-in uses Microsoft Entra External ID, once ICNA provides the tenant ID, client ID and client secret. The setup is in `infra/README.md`.

### Payments locally

Stripe works with test keys in `backend/.env`. PayPal is shown as "Not available yet" until `PAYPAL_CLIENT_ID` and `PAYPAL_CLIENT_SECRET` are set; use a PayPal sandbox app. Every option is explained in `backend/.env.example`.

## Tests

```bash
docker exec drp-api python -m pytest -q                              # backend tests
docker exec drp-api python manage.py makemigrations --check          # models match migrations
cd frontend && npx tsc --noEmit                                      # portal types
```

GitHub Actions runs these on every push, together with the production settings check, a portal build and an Azure template check.

## Database migrations

Every change to a model needs a new migration: `docker exec drp-api python manage.py makemigrations`. Never edit or delete existing migrations. Prefer adding a column over renaming or dropping one, because a release must never lose data.

In production, each release runs `backend/scripts/migrate.sh` before the new version starts.

## Deployment

See [infra/README.md](infra/README.md): the Azure resources, alerts, backups, first deployment and every later release.

Production refuses to start with unsafe settings, such as a short secret key, a `*` host or a portal address without `https://`.

## Not finished yet

- **Waiting for ICNA:** Microsoft sign-in, Salesforce sync, SharePoint storage, sending email, Moneris and Zeffy, and real tax receipt details. Until `RECEIPTS_LIVE` is on, every receipt is marked as a sample.
- **Pages without data yet:** the home page, a staff donation's detail page, reports, donors, campaigns, organizations, matching, integrations, audit, impact and help.
