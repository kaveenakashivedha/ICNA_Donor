# DRP Project Plan

Plan for building the ICNA Donor Relationship Portal (DRP).

- **Stack:** Next.js frontend, Django API, PostgreSQL, Celery and Redis
- **Last updated:** 14 December 2026

The DRP architecture documents (October 2026) define the features, roles and data rules. Their .NET and Azure SQL details do not apply: this project uses Django and PostgreSQL.

## Current status

**Working**

- The API starts, and `http://localhost:8000/health` reports all three databases as `ok`.
- The data models for phase 1 are in place, with migrations and tests. Run the tests with `docker compose exec api pytest`.
- Sign-in works with development test accounts, and each role can open only its own pages.
- The donor landing page, staff overview, and Users & roles pages work.

**Not working yet**

- Most other frontend pages, including the home page, show "This page couldn't load". They still use the removed Prisma backend and are connected in later phases.
- Microsoft Entra sign-in: the API can verify Entra tokens, but the "Sign in with Microsoft" step needs ICNA's tenant and client IDs.
- The donation, receipt and communication routes are commented out in `backend/drp/urls.py` until their APIs exist.
- Salesforce, SharePoint and email are not connected.

## Phases

Matching frontend pages are connected to the API in each phase.

### 1. Data models

- [x] Add donation status, donation type (such as Zakat or Fitrana), project and source system
- [x] Let donors submit offline giving, and add e-transfer and cancelled status
- [x] Add recurring pledges
- [x] Add receipt issuers
- [x] Add an outbox to Donation and Payment

**Done when:** migrations apply and model tests pass.

### 2. Sign-in and roles

- [x] Add a temporary login for development only
- [x] Verify Microsoft Entra tokens in the API
- [ ] Add "Sign in with Microsoft" to the sign-in page (needs the Entra tenant and client IDs)
- [x] Protect the portal and staff pages
- [x] Build user and role management

**Done when:** each role can open only its own workspace.

To create the first administrator, have them sign in once, then run `docker compose exec api python manage.py grant_role <email> portal_admin`.

### 3. Online donations

- [ ] Save a payment record when checkout starts
- [ ] Record the donation when Stripe confirms payment
- [ ] Build the donations API and enable its route
- [ ] Connect Give Now, My Donations and the Dashboard

**Done when:** a Stripe test payment appears in the donor's history exactly once.

**Milestone: first demo for ICNA.** A donor can sign in, donate and see the donation.

### 4. Offline donations

- [ ] Build the donor form for offline donations and pledges
- [ ] Add proof upload (PDF, JPEG or PNG, up to 10 MB)
- [ ] Build the finance review page
- [ ] Let Finance add offline giving for a donor

**Done when:** Finance can approve, edit or cancel a submission.

### 5. Finance tools and recurring giving

- [ ] Complete refunds and disputes
- [ ] Add recurring giving through Stripe subscriptions
- [ ] Add reconciliation

**Done when:** a refund updates both the payment and the donation.

### 6. Receipts and email

- [ ] Create, number, issue and void tax receipt PDFs
- [ ] Store receipts in SharePoint
- [ ] Add batch receipts by tax year
- [ ] Build email templates, sending and retries
- [ ] Enable the receipt and communication routes

**Done when:** an approved gift produces a receipt and an email to the donor.

### 7. Salesforce

- [ ] Match donors to Salesforce Contacts, with a page for resolving exceptions
- [ ] Sync donations and receipts using DRP external IDs
- [ ] Read campaigns and existing giving history
- [ ] Add a scheduled job to find and retry missed records

**Done when:** retrying a sync never creates duplicates.

### 8. Volunteers and events

- [ ] Build jobs, shifts and signup
- [ ] Build the roster, attendance and coverage report
- [ ] Add the events calendar
- [ ] Send signup confirmations and reminders

**Done when:** a donor can join a shift and a coordinator can record attendance.

### 9. Go-live

- [ ] Set up Azure hosting and automatic deployment
- [ ] Add monitoring, alerts and database backups
- [ ] Replace the "Kindred" branding and update the README
- [ ] Complete a security review
- [ ] Test every role's workflow with ICNA

**Done when:** ICNA signs off each role's workflow.

## Needed from ICNA

| Item | Needed for | Received |
|---|---|---|
| Entra tenant ID, client ID and app roles | Phase 2 | No |
| Stripe test account keys | Phase 3 | No |
| SharePoint site and app access | Phases 4 and 6 | No |
| Receipt template, issuer details and numbering rules, approved by Finance | Phase 6 | No |
| Azure email connection and sender address | Phase 6 | No |
| Salesforce sandbox login and field list | Phase 7 | No |
| Azure subscription for hosting | Phase 9 | No |

Share keys and passwords securely. Never put them in this file or commit them to git.

## Rules to follow

- Each service uses only its own database. It gets other data through APIs or events.
- A Salesforce, SharePoint or email failure must never block or reverse a donation.
- Payments, refunds and syncs must be safe to retry without creating duplicates.
- Never store card details.
- Offline gifts are not tax eligible until Finance approves them.
- Each role gets only the access it needs.
