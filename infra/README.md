# Deploying to Azure

`main.bicep` describes everything the portal runs on. Two GitHub workflows use it:

- **Deploy infrastructure** (run by hand) creates or updates the Azure resources and their settings.
- **Deploy** (runs on every push to `main`) builds the images, updates the databases and switches the apps to the new version.

Nothing has been deployed yet. The template compiles without errors or warnings, but it has not run against a real subscription.

## What gets created

| Resource | Purpose |
|---|---|
| Container Apps: `api`, `portal`, `worker`, `scheduler` | Django API, Next.js portal, Celery worker, Celery beat (exactly one copy) |
| Container Apps job: `migrate` | Applies database migrations before each release |
| PostgreSQL Flexible Server 16 | `drp_core`, `drp_donation` and `drp_payment` on one server, reachable only from the private network |
| Azure Managed Redis | Task queue and shared request limits (TLS, access key) |
| Storage account (Azure Files) | Offline gift proofs and receipt PDFs until SharePoint is connected |
| Container registry | Images, pulled by the apps with a managed identity |
| Log Analytics + Application Insights | Logs, errors and request timings |
| Availability tests and alerts | Emails `ALERT_EMAIL` when something below happens |

Alerts:

- The portal or the API stops answering from two or more test locations (checked every 5 minutes)
- More than 10 failed API requests in 15 minutes
- More than 20 errors logged in 15 minutes (for example failed webhooks, emails or receipts)
- Any app restarts more than 3 times in 15 minutes
- Database CPU above 85%, storage above 80% or memory above 90% for 30 minutes
- The HTTPS certificate has fewer than 14 days left

## Backups

- The database keeps backups for 35 days, the longest Azure allows. Any moment in that window can be restored, and the backups are copied to the paired region (Canada East).
- Deleted files in the file share can be recovered for 14 days.

To restore the database to a moment in time, create a new server from the backup, check it, then point the apps at it:

```bash
az postgres flexible-server restore -g <group> --name drp-prod-db-restored \
  --source-server <current server name> --restore-time "2027-01-31T13:00:00-05:00"
```

If Canada Central is down, use `az postgres flexible-server geo-restore` instead.

Practise a restore before go-live, and again every few months.

## One-time setup

You need an Azure subscription and permission to create resources and role assignments.

1. **Resource group:** create an empty one in Canada Central, for example `drp-prod`.
2. **Sign-in for GitHub:** create an app registration (Microsoft Entra ID → App registrations).
   - Under *Certificates & secrets → Federated credentials*, add one for GitHub Actions: this repository, entity type *Environment*, name `production`.
   - On the resource group, give it the **Contributor** and **Role Based Access Control Administrator** roles. The second is needed because the template lets the apps pull images.
3. **GitHub environment:** in the repository settings, create an environment named `production`. To approve every release, add required reviewers. Put the variables below under *Secrets and variables → Actions → Variables* for the repository: **Deploy** stays switched off until `AZURE_RESOURCE_GROUP` is set there. Put the secrets in the `production` environment.

   | Variables (repository) | |
   |---|---|
   | `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID` | From step 2 |
   | `AZURE_RESOURCE_GROUP` | From step 1 |
   | `ALERT_EMAIL` | Who receives alerts |
   | `DRP_NAME` | Optional, default `drp-prod` |

   | Secrets (`production` environment) | |
   |---|---|
   | `POSTGRES_ADMIN_PASSWORD` | A long random password |
   | `DJANGO_SECRET_KEY` | At least 50 random characters. Changing it later signs everyone out |
   | `ENTRA_CLIENT_SECRET` | For sign-in, see *Sign-in for donors and staff*. It expires, so note the date |
   | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | When ready |
   | `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID` | When ready |
   | `SHAREPOINT_CLIENT_SECRET`, `ACS_CONNECTION_STRING` | When ready |
   | `SF_USERNAME`, `SF_PASSWORD`, `SF_SECURITY_TOKEN` | When ready |

   To make random values: `python3 -c "import secrets; print(secrets.token_urlsafe(64))"`

4. **Settings that are not secret** (Entra IDs, SharePoint site, email sender, `PAYPAL_LIVE`, `RECEIPTS_LIVE`) go in `main.parameters.json`. It is committed, so never put a secret there.

## First deployment

1. Run **Deploy infrastructure** from the Actions tab. The first run takes about 20 to 30 minutes. Until the first release, every app runs Microsoft's small sample page, and the "down" alerts stay off.
2. Run **Deploy**. It builds both images in Azure, runs the migrations and switches the apps over.
3. Run **Deploy infrastructure** once more. This turns on the health checks and the "down" alerts, now that the real images are running.
4. The output of step 1 lists the two webhook addresses:
   - Stripe: `https://<api>/api/v1/payments/webhook/` with the events `checkout.session.*`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.*`, `refund.*` and `charge.dispute.*`. Save the signing secret as `STRIPE_WEBHOOK_SECRET`.
   - PayPal: `https://<api>/api/v1/payments/webhook/paypal/` with `CHECKOUT.ORDER.APPROVED`, `PAYMENT.CAPTURE.*`, `PAYMENT.REFUND.*` and `CUSTOMER.DISPUTE.*`. Save its ID as `PAYPAL_WEBHOOK_ID`.

   Then run **Deploy infrastructure** again to pass them on.

## Sign-in for donors and staff

People sign in and create accounts on Microsoft Entra External ID pages. In ICNA's *external* tenant:

1. Create an app registration. Under **Authentication**, add the **Web** platform with these redirect URIs:
   - `https://<portal>/auth/callback`
   - `https://<portal>/sign-in` (where people land after signing out)
2. Under **Certificates & secrets**, create a client secret and save it as `ENTRA_CLIENT_SECRET`.
3. Create a **sign-up and sign-in user flow** with *Email one-time passcode* or *Email with password*. Collect the given name and surname, and add the app to the flow.
4. Under **Token configuration**, add the optional ID token claims `email`, `given_name` and `family_name`.
5. Put the tenant and client IDs in `main.parameters.json`, then run **Deploy infrastructure**.

`FRONTEND_URL` must be exactly the portal address used in step 1. If the `issuer` in the tenant's OpenID configuration document is not `https://<tenant-id>.ciamlogin.com/<tenant-id>/v2.0`, set `ENTRA_ISSUER` to it.

## Every release

Merging to `main` runs **Deploy**. If the migrations fail, the apps keep running the old version, and the workflow stops with an error. The release finishes when the API's health check answers.

## Own domain

To serve the portal from ICNA's own address, such as `give.icna.org`:

1. Add the domain to the `portal` container app in Azure, with a free managed certificate.
2. Set `portalUrl` in `main.parameters.json` to `https://give.icna.org`.
3. Run **Deploy infrastructure**.

Do the same for the API with `apiHost` if wanted.

## Before go-live

These are known gaps in this setup:

- All three databases use the server's admin login. Give each service its own database user with access to only its own database.
- Redis is reachable from the internet, protected by TLS and an access key. A private endpoint would close that.
- There is no web application firewall in front of the apps. Azure Front Door can add one.
- The API is public because Stripe and PayPal must reach the webhooks. Every other API call still needs a signed-in user.
