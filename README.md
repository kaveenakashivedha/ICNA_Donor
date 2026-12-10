# Kindred — Donor Management Platform

Monolithic **Next.js** application (TypeScript, App Router, server actions), Prisma and PostgreSQL.
One donor identity is shared by every member nonprofit: a donor signs in once and sees all their
giving, receipts and activity across organizations, while each organization keeps its own records,
campaigns and staff.

- **Public site:** home, campaigns with progress and updates, and a giving form (one-time or recurring,
  designated funds, fee coverage, dedications, anonymous gifts).
- **Donor portal (`/portal`):** passwordless sign-in with an emailed code; dashboard with giving this year,
  last year and monthly; gift history; recurring plans (change amount, card, pause, cancel); tax receipts
  and annual statements (printable); impact by cause and organization; followed organizations; campaigns;
  event RSVPs; volunteer shifts; profile, communication preferences and saved cards; notifications; help.
- **Staff workspace (`/staff`)** with role-based access, scoped to one organization or the whole platform:
  - **Finance administrator:** donations, offline gift entry with two-person review, refunds, receipts and
    annual statements, recurring plans (charge due plans), payout reconciliation, reports with CSV export,
    donor profiles and notes.
  - **Volunteer coordinator:** events and RSVPs, volunteer shifts, rosters and attendance.
  - **Portal administrator:** everything above, plus organizations and designations, campaigns and
    updates, duplicate donor matching and merge, team and roles, message templates, integrations and
    the audit log.

## Demo data

On first start the app seeds four fictional nonprofits (food bank, education fund, health clinic,
shelter relief) with designations and campaigns, about 40 donors and two years of gifts, recurring
plans, receipts, last year's statements, payouts (one with a discrepancy), events, volunteer shifts,
offline gifts waiting for review, duplicate donor records and a few failed integration events.

| Who | Sign in | Credentials |
| --- | --- | --- |
| Donor | `/sign-in` | `amina.yusuf@example.com`, code `246810` (`DEMO_DONOR_CODE`) |
| Portal administrator | `/staff/sign-in` | `admin@kindred.example` / `change-me-demo` (`DEMO_PASSWORD`) |
| Finance administrator | `/staff/sign-in` | `finance@kindred.example` / `change-me-demo` |
| Finance reviewer | `/staff/sign-in` | `reviewer@kindred.example` / `change-me-demo` |
| Volunteer coordinator (Riverbend only) | `/staff/sign-in` | `volunteers@riverbend.example` / `change-me-demo` |

The demo code works only for `@example.com` addresses. Any other email receives a real one-time code
(10 minutes, 5 attempts). Set `SEED_DEMO_DATA=false` to start with an empty database; seeding runs once
and is skipped when an organization already exists. Set a long random `SESSION_SECRET` and
`DEMO_DONOR_CODE=` (empty) before any real deployment.

Payments are simulated: any card number that passes the Luhn check succeeds, and
`4000 0000 0000 0002` is declined. Replace `src/server/payments.ts` with your payment provider.

## Architecture Pattern

Pattern: Next.js monolith (TypeScript + PostgreSQL via Prisma) with a transactional outbox

### Stack

- Frontend: Next.js (React server components)
- Backend: Next.js server actions and route handlers
- Database: PostgreSQL
- Runtime: Docker

### Docker Images

- Node: `node:24.19.0-alpine`
- Postgres: `postgres:16.15-alpine`

## Quick start (Docker)

```bash
docker compose up --build
```

- App: `http://localhost:5179` (override with `PREVIEW_PORT`)
- Secondary host map: `BACKEND_PORT` (default `8900`) → same container port `3000`

Database credentials (Compose, Prisma, and `.env.example`):

- Host: `db` inside Docker, `localhost` when running Postgres locally
- Database / user / password: `app` / `app` / `app`
- `DATABASE_URL=postgresql://app:app@db:5432/app`

## Local development (optional)

1. Start PostgreSQL and set `DATABASE_URL` in `frontend/.env` (see `frontend/.env.example`).
2. From `frontend/`:

```bash
npm install
npx prisma migrate dev
npx prisma db seed
npm run dev
```

## Environment

See `frontend/.env.example`.

| Variable | Purpose |
| --- | --- |
| `SESSION_SECRET` | Signs donor and staff session cookies. |
| `SEED_DEMO_DATA`, `DEMO_PASSWORD`, `DEMO_DONOR_CODE` | Demo data, staff password and donor sign-in code. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Outgoing email. When unset, emails are logged to stdout. |
| `CRM_WEBHOOK_URL`, `DOCUMENTS_WEBHOOK_URL`, `PAYMENTS_WEBHOOK_URL` | Integration endpoints that receive outbox events as JSON. When unset, delivery is simulated. |
| `CRON_SECRET` | Enables `POST /api/cron` (charges due recurring plans and delivers the outbox). |

## Integrations and scheduled work

Gifts, refunds, receipts, statements, RSVPs, merges and staff invites write an event to the
`outbox_event` table in the same database transaction as the change. A worker delivers each event to
email, CRM, document storage or the payment provider and retries with backoff; after five failures the
event is marked failed and can be retried from **Staff → Integrations**.

The worker runs right after each change. Schedule the recurring charge run and a catch-up delivery with:

```bash
curl -X POST -H "Authorization: Bearer $CRON_SECRET" http://localhost:5179/api/cron
```

## Database Migrations

This project uses **Prisma migrations**.

### Development

```bash
npx prisma migrate dev --name schema_update
npx prisma migrate dev
```

### Production

Apply versioned migrations only after the database is reachable. Never generate
new migrations, flush, reset, or drop the database during deploy.

```bash
npx prisma migrate deploy
```

### Creating a migration

```bash
npx prisma migrate dev --name schema_update
```

Inspect existing migration files first. Add a **new** revision for schema
changes. Do not delete, rewrite, squash, or reset existing migrations.

### Applying migrations

```bash
npx prisma migrate dev
```

Destructive operations (drop column/table, null to required, type changes,
renames) can cause data loss. Prefer add + backfill + later remove, and
document any unavoidable data-loss risk in the migration file.

## Project layout

```
docker-compose.yml
frontend/
  Dockerfile
  entrypoint.sh
  prisma/              schema, migrations, demo seed
  src/app/(site)/      public site, giving form, donor sign-in
  src/app/portal/      donor portal
  src/app/staff/       staff workspace (finance, volunteers, administration)
  src/app/actions/     server actions
  src/app/api/cron/    scheduled work endpoint
  src/server/          auth, sessions, giving, payments, outbox, messaging, queries
  src/components/      shared UI
```

## Email

Every email uses an editable template (**Staff → Message templates**) and is recorded in
`message_log`. If `SMTP_*` variables are set, messages are sent via Nodemailer; otherwise content is
logged to the container stdout (preview-friendly).
