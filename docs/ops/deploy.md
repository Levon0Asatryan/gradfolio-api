# Deployment runbook: Cloud Run + Cloud SQL

> **Torn down on 2026-12-07.** None of the resources below exist any more. To recreate them from
> zero, follow [rebuild.md](rebuild.md); this page stays as the reference for operating them.

Design and reasons: [deploy-plan.md](../modules/deploy/plan.md). Evidence: [deploy-verification.md](../modules/deploy/verification.md).
Every command needs the sandboxed gcloud: `eval "$(direnv export bash)"` and check
`gcloud info --format='value(config.paths.global_config_dir)'` prints
`/Users/levon/Dev/university/.sandbox/gcloud`.

## Where

| Item     | Value                                                                                                                                                                                |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Project  | `project-33e407b5-7fd5-485d-8dc` (name `gradfolio`), number 1058577031182                                                                                                            |
| Region   | `us-east1`                                                                                                                                                                           |
| API URL  | `https://gradfolio-api-1058577031182.us-east1.run.app`                                                                                                                               |
| Frontend | `https://gradfolio-navy.vercel.app` (reads `API_BASE_URL` from Vercel)                                                                                                               |
| Reserved | Paths ending in `z` (`/healthz`, `/livez`) are answered by Cloud Run's front end on `*.run.app` (a Google 404). Use `/health/live` (liveness) and `/readyz` (readiness) from outside |

## Health paths (OBS-1)

| Path           | Use                                                                                                  |
| -------------- | ---------------------------------------------------------------------------------------------------- |
| `/health/live` | liveness; touches no dependency; reachable on `*.run.app`                                            |
| `/readyz`      | readiness (`SELECT 1`); the deploy smoke test and the uptime check use it                            |
| `/healthz`     | same answer as `/health/live`; for compose and CI only: Cloud Run answers its own 404 on `*.run.app` |

Older plans and reports below `docs/modules/deploy/` still say `/healthz` for liveness; read `/health/live`.
The Cloud Run service's own probe settings were not changed by OBS-1.

## Resources and monthly cost (us-east1, USD, 2026-10-05; plan §1.2 has the unit prices)

| Resource                                             | Setting                                                                                                                                                                                                              | Monthly                                      |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Cloud SQL `gradfolio-db`                             | MySQL 8.4.11, Enterprise, `db-f1-micro`, zonal, private IP only, deletion protection                                                                                                                                 | about $7.67                                  |
| Cloud SQL storage                                    | 10 GiB SSD, auto-grow capped at 20 GiB                                                                                                                                                                               | $1.70                                        |
| Cloud SQL backups                                    | daily 03:00 UTC, 7 kept, no point-in-time recovery                                                                                                                                                                   | about $0.10                                  |
| Cloud Run service `gradfolio-api`                    | 1 vCPU, 512 MiB, concurrency 40, **min 1**, max 3                                                                                                                                                                    | about $9.86 idle + requests                  |
| Cloud Run job `gradfolio-migrate`                    | same image, seconds per run                                                                                                                                                                                          | about $0                                     |
| Artifact Registry `gradfolio`                        | keeps the 5 newest images                                                                                                                                                                                            | about $0                                     |
| Cloud Storage bucket `gradfolio-files-1058577031182` | `us-east1`, uniform access, public access prevention, `imports/` deleted after 1 day (rule applied 2026-12-06 from `docker/gcs-lifecycle.json`, M7-T8); user uploads (avatars, hero images, project images and PDFs) | about $0 (5 GB free; under $0.50 worst case) |
| Secret Manager (3 secrets), Logging, VPC egress      |                                                                                                                                                                                                                      | about $0                                     |
| **Total (min 1)** / with min 0                       |                                                                                                                                                                                                                      | **about $19.3** / about $9.5                 |

Switch min instances: `gcloud run services update gradfolio-api --region us-east1 --min-instances 0|1`.
The trial credit expires after 90 days; after that the card is billed.

## Environment (no secret values)

| Variable                  | On                                                                                             | Value / source                                                                                                                                |
| ------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                | service, job                                                                                   | `production`                                                                                                                                  |
| `LOG_FORMAT`, `LOG_LEVEL` | service, job                                                                                   | `json`, `info`                                                                                                                                |
| `API_DOCS_ENABLED`        | service                                                                                        | `false`                                                                                                                                       |
| `TRUST_PROXY`             | service                                                                                        | `1` (proved: forged `X-Forwarded-For` ignored)                                                                                                |
| `DATABASE_SOCKET_PATH`    | service, job                                                                                   | `/cloudsql/project-33e407b5-7fd5-485d-8dc:us-east1:gradfolio-db`                                                                              |
| `DATABASE_POOL_MAX`       | service                                                                                        | `5`                                                                                                                                           |
| `DATABASE_URL`            | service: **secret** `gradfolio-database-url`; job: **secret** `gradfolio-migrate-database-url` | `mysql://<user>@localhost/gradfolio`, user `gradfolio_app` (DML only) / `gradfolio_migrator` (DDL)                                            |
| `AUTH0_ISSUER_BASE_URL`   | service                                                                                        | the `dev-…us.auth0.com` tenant, trailing slash (production tenant: M9 9.4)                                                                    |
| `AUTH0_AUDIENCE`          | service                                                                                        | `https://api.gradfolio.app`                                                                                                                   |
| `STORAGE_BUCKET`          | service                                                                                        | `gradfolio-files-1058577031182`. Unset: URL-only, `POST /v1/me/uploads` answers 503                                                           |
| `PROXY_SHARED_SECRETS`    | service: **secret** `gradfolio-proxy-secret` (optional)                                        | The secret the frontend sends as `X-Gradfolio-Proxy-Secret` so the API believes `X-Client-IP`. Unset: ignored. `docs/modules/m6/plan.md` §2.4 |
| `API_PROXY_SECRET`        | Vercel (Production only, **Sensitive**)                                                        | The same secret as `PROXY_SHARED_SECRETS`; the frontend forwards the visitor's address with it                                                |
| `API_BASE_URL`            | Vercel (Production, Preview)                                                                   | the API URL above                                                                                                                             |

`gradfolio-db-root-password` (secret) is for bootstrap and grants only; nothing at runtime reads it.
Service accounts: `gradfolio-api-run`, `gradfolio-migrate-run` (runtime), `gradfolio-deployer` (CI, via Workload Identity Federation: pool `github`, only repo `Levon0Asatryan/gradfolio-api` on `refs/heads/main`). No key files exist.

## Deploy

Automatic: `deploy.yml` runs after CI succeeds on `main`: build, push `api:<sha>`, run the migrate job, deploy a no-traffic
`candidate`, smoke `/readyz`, shift traffic. Migrations are never run by hand.

A migration must work with the previous release's code (the old revision serves while the new schema is in):
add first, remove one release after the code stops using it.

## Migrate

Nothing to do: the pipeline runs it. To see the last run:
`gcloud run jobs executions list --job gradfolio-migrate --region us-east1`.
A second run prints `migrations: nothing to apply`.

## M8: invitation email (SendGrid, disabled until acceptance)

Provider choice and acceptance gates: [email-decision.md](../modules/m8/email-decision.md).
The user confirmed sender verification and privately saved keys on 2026-10-25;
cloud installation and real delivery remain pending. See [the owner handoff](../modules/m8/sendgrid-handoff.md). The application defaults
to `EMAIL_DELIVERY_ENABLED=false`. Deploying the code alone sends no email.

**Cost before creating resources:** SendGrid's trial permits 100 emails/day for
60 days. Sending then stops unless upgraded; no paid plan is authorized.
A Cloud Scheduler job is $0.10/month beyond the billing account's first
three free jobs; Cloud Run executions, network, Secret Manager and logs are
usage-dependent. Confirm the budget with the project owner before creating a
job/schedule. Buying a domain needs a separate agreed registration and renewal
price. The current `gradfolio.app` Auth0 audience does not establish ownership.

On Levon's sandboxed gcloud host, first verify
`gcloud info --format='value(config.paths.global_config_dir)'` is
`/Users/levon/Dev/university/.sandbox/gcloud`. Verify the project mailbox through
Single Sender Verification for the initial trial. Domain authentication remains
SendGrid's production recommendation; no domain purchase is authorized.
Use a monitored reply-to mailbox. Do not paste API keys into commands or chat:
enter them as secret versions through the Cloud Console or `gcloud secrets
versions add ... --data-file=-` from a private terminal. Give the sender job a
Mail Send-only SendGrid key; give the API the signed webhook public verification key.

**State on QA, verified 2026-12-06 (there is no production):** the Cloud Scheduler API is
on; the job `gradfolio-email-worker` exists (image = the API image, `EMAIL_FROM` and
`EMAIL_REPLY_TO` = `gradfolio.app@gmail.com`, the verified Single Sender); the schedule
`gradfolio-email-worker-schedule` runs every five minutes; **delivery is on**
(`EMAIL_DELIVERY_ENABLED=true`, Levon approved 2026-12-06). Sending stops when the SendGrid
trial ends on **2026-12-22**: pause the schedule and set delivery to false then (reminder
below). Mail from this sender lands in spam until a domain is authenticated (see
"Known limit"). The steps below are what was run, in order.

After the secrets exist, the owner can provision the disabled worker. Replace
`<verified-sender>`, `<reply-to>`, `<auth0-issuer>`, `<image-sha>` with values checked
in the current deployment. The worker has its own service identity with DML
database access and only its own sending secrets. The API identity receives only
the webhook and unsubscribe secrets. The exact job definition is:

```sh
gcloud services enable cloudscheduler.googleapis.com
gcloud iam service-accounts create gradfolio-email-run \
  --display-name='Gradfolio invitation email worker'
gcloud projects add-iam-policy-binding project-33e407b5-7fd5-485d-8dc \
  --member='serviceAccount:gradfolio-email-run@project-33e407b5-7fd5-485d-8dc.iam.gserviceaccount.com' \
  --role='roles/cloudsql.client'
gcloud secrets add-iam-policy-binding gradfolio-database-url \
  --member='serviceAccount:gradfolio-email-run@project-33e407b5-7fd5-485d-8dc.iam.gserviceaccount.com' \
  --role='roles/secretmanager.secretAccessor'
gcloud secrets add-iam-policy-binding gradfolio-sendgrid-api-key \
  --member='serviceAccount:gradfolio-email-run@project-33e407b5-7fd5-485d-8dc.iam.gserviceaccount.com' \
  --role='roles/secretmanager.secretAccessor'
gcloud secrets add-iam-policy-binding gradfolio-email-unsubscribe-secret \
  --member='serviceAccount:gradfolio-email-run@project-33e407b5-7fd5-485d-8dc.iam.gserviceaccount.com' \
  --role='roles/secretmanager.secretAccessor'
gcloud secrets add-iam-policy-binding gradfolio-sendgrid-webhook-key \
  --member='serviceAccount:gradfolio-api-run@project-33e407b5-7fd5-485d-8dc.iam.gserviceaccount.com' \
  --role='roles/secretmanager.secretAccessor'
gcloud secrets add-iam-policy-binding gradfolio-email-unsubscribe-secret \
  --member='serviceAccount:gradfolio-api-run@project-33e407b5-7fd5-485d-8dc.iam.gserviceaccount.com' \
  --role='roles/secretmanager.secretAccessor'
# Needed for the deploy workflow's `gcloud run jobs update --image` (missing from the
# first version of these steps; the deploy step failed without it):
gcloud iam service-accounts add-iam-policy-binding \
  gradfolio-email-run@project-33e407b5-7fd5-485d-8dc.iam.gserviceaccount.com \
  --member='serviceAccount:gradfolio-deployer@project-33e407b5-7fd5-485d-8dc.iam.gserviceaccount.com' \
  --role='roles/iam.serviceAccountUser'
gcloud run services update gradfolio-api --region us-east1 \
  --update-secrets SENDGRID_WEBHOOK_PUBLIC_KEY=gradfolio-sendgrid-webhook-key:latest,EMAIL_UNSUBSCRIBE_SECRET=gradfolio-email-unsubscribe-secret:latest
gcloud run jobs create gradfolio-email-worker --region us-east1 \
  --image us-east1-docker.pkg.dev/project-33e407b5-7fd5-485d-8dc/gradfolio/api:<image-sha> \
  --service-account gradfolio-email-run@project-33e407b5-7fd5-485d-8dc.iam.gserviceaccount.com \
  --network default --subnet default --vpc-egress private-ranges-only \
  --set-cloudsql-instances project-33e407b5-7fd5-485d-8dc:us-east1:gradfolio-db \
  --task-timeout 300s --max-retries 0 --tasks 1 --parallelism 1 \
  --command node --args dist/core/email/cli.js \
  --set-env-vars NODE_ENV=production,DATABASE_SOCKET_PATH=/cloudsql/project-33e407b5-7fd5-485d-8dc:us-east1:gradfolio-db,DATABASE_POOL_MAX=2,AUTH0_ISSUER_BASE_URL=<auth0-issuer>,AUTH0_AUDIENCE=https://api.gradfolio.app,EMAIL_PROVIDER=sendgrid,EMAIL_DELIVERY_ENABLED=false,EMAIL_PUBLIC_URL=https://gradfolio-navy.vercel.app,EMAIL_FROM=<verified-sender>,EMAIL_REPLY_TO=<reply-to> \
  --set-secrets DATABASE_URL=gradfolio-database-url:latest,SENDGRID_API_KEY=gradfolio-sendgrid-api-key:latest,EMAIL_UNSUBSCRIBE_SECRET=gradfolio-email-unsubscribe-secret:latest
```

If you script the job inline and `--args` or `--set-env-vars` values contain commas, use
gcloud's alternate delimiter (`--args=^#^a,b#c`); the commands above have no such value.

Create a SendGrid webhook for
`https://gradfolio-api-1058577031182.us-east1.run.app/v1/email/webhooks/sendgrid`,
enable Signed Event Webhook, subscribe to Bounce and Spam Reports, and store its base64 ECDSA public key
in `gradfolio-sendgrid-webhook-key`. Confirm the API returns 400 on unsigned
requests and 200 for a signed test event. QA: unsigned POST gave 400 (2026-12-06). The webhook
"Gradfolio email feedback" (created 2026-10-25) was found **Disabled**; Levon enabled it on
2026-12-06 (Bounced and Spam Reports, signed), and "Test your integration" answered 200 at
18:19:33 UTC, so the key and the signature check match. Check that it is enabled after any
SendGrid change (see [M8 verification](../modules/m8/verification.md)). The API and job must share the same
unsubscribe secret; rotating it invalidates earlier links.

One controlled invitation was tested before the schedule existed (2026-12-06, result in
[verification](../modules/m8/verification.md)). Method: set
`EMAIL_DELIVERY_ENABLED=true` **on the job only** with
`gcloud run jobs update gradfolio-email-worker --region us-east1 --update-env-vars EMAIL_DELIVERY_ENABLED=true`,
then run `gcloud run jobs execute gradfolio-email-worker --region us-east1 --wait`
once and inspect
the test mailbox. Check SPF/DKIM, sender, three scripts, `/teams`, unsubscribe,
signed bounce/complaint, and that a second execution sends no duplicate. Query
failed/uncertain rows using [email.md](../modules/m8/email.md) without logging
addresses. If any check fails, set the job back to false with the same command
and reconcile the row.
The schedule was enabled on 2026-12-06 on Levon's approval, before every check in the full
[M8 verification](../modules/m8/verification.md) was recorded (the signed webhook test passed later the same day; domain
authentication and the other-language mails are open).

The schedule is one Cloud Scheduler HTTP job that calls the Cloud Run Jobs
`run` API every five minutes, using an OAuth token from a dedicated invoker
identity scoped to this one job:

```sh
gcloud iam service-accounts create gradfolio-email-scheduler \
  --display-name='Invoke Gradfolio email job'
gcloud run jobs add-iam-policy-binding gradfolio-email-worker --region us-east1 \
  --member='serviceAccount:gradfolio-email-scheduler@project-33e407b5-7fd5-485d-8dc.iam.gserviceaccount.com' \
  --role='roles/run.invoker'
gcloud scheduler jobs create http gradfolio-email-worker-schedule \
  --location us-east1 --schedule='*/5 * * * *' --time-zone=Etc/UTC \
  --uri='https://run.googleapis.com/v2/projects/project-33e407b5-7fd5-485d-8dc/locations/us-east1/jobs/gradfolio-email-worker:run' \
  --http-method=POST \
  --oauth-service-account-email=gradfolio-email-scheduler@project-33e407b5-7fd5-485d-8dc.iam.gserviceaccount.com
```

**Not done yet:** a log-based alert for job failures and nonzero failed/uncertain outbox
counts (tracker follow-up). GitHub Actions variable `GCP_EMAIL_JOB=gradfolio-email-worker`
is set, so deploys update the worker image (this needs the `serviceAccountUser` binding
above). The first scheduled run fired at 17:53 UTC on 2026-12-06. Cost: Cloud Scheduler's
first three jobs per billing account are free, then $0.10 a month per job (price re-checked
2026-12-06); the executions are short.

**Known limit:** the sender is a Gmail address under Single Sender Verification, with no
SPF/DKIM of our own domain, so Gmail put the first invite in **spam**. The fix is to
authenticate a domain in SendGrid; no domain is bought (waiting on Levon's decision,
tracker follow-up).

**Trial end, 2026-12-22:** SendGrid sending stops. Before then pause the schedule
(`gcloud scheduler jobs pause gradfolio-email-worker-schedule --location us-east1`) and set
`EMAIL_DELIVERY_ENABLED=false` on the job, unless a permanent provider is chosen (M8-T22).

Pause the schedule and set delivery false before rotating credentials, changing
sender or rolling back. The API's old revision is compatible with the additive
email schema; leave it in place on rollback.

## Roll back

```sh
gcloud run services update-traffic gradfolio-api --region us-east1 --to-revisions <previous-revision>=100
```

List revisions: `gcloud run revisions list --service gradfolio-api --region us-east1`. Return to the newest:
`gcloud run services update-traffic gradfolio-api --region us-east1 --to-latest`. A rollback does not undo a migration.

## Rotate a database password

Per user (`gradfolio_app` with `gradfolio-database-url`; `gradfolio_migrator` with `gradfolio-migrate-database-url`). The value never
leaves the pipe:

```sh
pw=$(openssl rand -hex 24)
gcloud sql users set-password gradfolio_app --instance gradfolio-db --host=% --password="$pw"
printf 'mysql://gradfolio_app:%s@localhost/gradfolio' "$pw" | gcloud secrets versions add gradfolio-database-url --data-file=-
unset pw
gcloud run services update gradfolio-api --region us-east1 --revision-suffix rotated-$(date +%s)   # new revision reads :latest
gcloud secrets versions list gradfolio-database-url   # then: versions disable <old>
```

Do it in a quiet moment: from `set-password` until the new revision is serving (about a minute), the old revision can still
use its open connections, but a connection it opens in that window fails with the old password. Cloud SQL's API cannot keep both
passwords (MySQL's `RETAIN CURRENT PASSWORD` is not exposed), so a brief error blip on new connections is accepted.

The migrator needs no restart: each job run reads `:latest`. Check `/readyz` afterwards.

## Budget alert

Billing account `014600-F5EF22-FD7F35`: budget `Cost-Alert`, 10 USD, notifies at 90% and 100%. With min instances 1 the monthly
total (about $19.3) exceeds it: raise it or set min 0. `gcloud billing budgets list --billing-account=014600-F5EF22-FD7F35`.

## Uptime checks and alerts (NEW-5)

Created 2026-12-06 on QA (no production). Two Cloud Monitoring uptime checks, each an HTTPS GET every 5 minutes with a 10 s
timeout from `usa-oregon`, `usa-virginia` and `europe`:

- `gradfolio-api-readyz`: `/readyz` on the Cloud Run API host;
- `gradfolio-frontend-home`: `/` on `gradfolio-navy.vercel.app`.

Two alert policies, "Uptime failing: api-readyz" and "Uptime failing: frontend-home", fire when the check fails in 2 or more
regions for at least one evaluation. They notify the email channel "Gradfolio uptime alerts" (Levon's GCP account address; not
written here) and auto-close after 30 minutes. **Not yet tested by an induced failure.**

Cost: about 52,000 executions a month, under the 1,000,000 a month free tier, so $0. Alert policies on uptime metrics are not
charged. Cost page re-checked 2026-12-06; Google plans to charge for alerting no sooner than 2027-09-01, so re-check then.

Commands (generic; `<host>` is the API's Cloud Run host, `<channel-id>` the notification channel):

```sh
gcloud monitoring uptime create gradfolio-api-readyz \
  --resource-type=uptime-url --resource-labels=host=<host>,project_id=project-33e407b5-7fd5-485d-8dc \
  --protocol=https --path=/readyz --period=5 --timeout=10 \
  --regions=usa-oregon,usa-virginia,europe
gcloud monitoring uptime create gradfolio-frontend-home \
  --resource-type=uptime-url --resource-labels=host=gradfolio-navy.vercel.app,project_id=project-33e407b5-7fd5-485d-8dc \
  --protocol=https --path=/ --period=5 --timeout=10 \
  --regions=usa-oregon,usa-virginia,europe
```

The channel and the policies went through the Monitoring REST API (`projects.notificationChannels.create`, type `email`; then
`projects.alertPolicies.create`) on the `uptime_check/check_passed` metric, with the thresholds above.

## Break-glass database access

There is no public IP. Run a one-off Cloud Run job from the same image on the same network and socket
(`--network default --subnet default --vpc-egress private-ranges-only --set-cloudsql-instances ...`), delete it afterwards. Results
print to the job log (JSON lines appear under `jsonPayload`).

## File storage (M4)

Bucket `gradfolio-files-1058577031182` (plan: [m4-plan.md](../modules/m4/plan.md) §3). Private; the API signs every upload and every read.
CORS (`PUT` from the production frontend and `http://localhost:3010`) is on the bucket and lives in `docker/gcs-cors.json`; the rule must name every header a signed upload carries (`cors-config.test.ts` fails when `uploadHeaders()` and the file drift). Apply a change with `gcloud storage buckets update gs://gradfolio-files-1058577031182 --cors-file=docker/gcs-cors.json` and re-check with a preflight (`curl -X OPTIONS -H 'Origin: …' -H 'Access-Control-Request-Method: PUT' -H 'Access-Control-Request-Headers: content-type,x-goog-content-length-range,x-goog-if-generation-match' https://<bucket>.storage.googleapis.com/x`: the origin must be echoed, a foreign one must get no `access-control-allow-*`); Vercel preview origins are not listed
(no wildcard exists), so previews cannot upload. IAM, all on `gradfolio-api-run`: `roles/storage.objectUser` on the bucket, and
`roles/iam.serviceAccountTokenCreator` on **itself** (it signs through IAM `signBlob`; project Owner is not enough). No key file.

Turn it on (once; a plain env var, not a secret; the deploy workflow keeps it, because `gcloud run deploy` leaves env alone):

```sh
gcloud run services update gradfolio-api --region us-east1 \
  --update-env-vars STORAGE_BUCKET=gradfolio-files-1058577031182
```

Orphans (uploads never registered, a failed delete): `npm run storage:sweep` lists them (dry run); `-- --apply` deletes those older
than 24 h (`--hours N`). It needs `STORAGE_BUCKET`, the database and credentials that may list and delete in the bucket.
