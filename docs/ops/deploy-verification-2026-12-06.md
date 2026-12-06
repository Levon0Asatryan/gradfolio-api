# Deployment verification, QA stack, 2026-12-06

Read-only check (plan §5 of the fix round). Taken 2026-12-06 about 17:30 UTC. Only
`describe`, `list` and `logging read` ran; nothing was deployed, rolled back or changed.
No production exists; this is the QA stack. No addresses, tokens or personal data below.

## Verdict

The deployed API and frontend match `main`. Backups are on. Four things drift from the
docs or deserve a decision (see "Drift and findings").

## Cloud Run service `gradfolio-api` (project `project-33e407b5-7fd5-485d-8dc`, `us-east1`)

| Check                    | Result                                                                                        |
| ------------------------ | --------------------------------------------------------------------------------------------- |
| Serving revision         | `gradfolio-api-00245-ped`, 100% of traffic, `latestRevision: true`, no tags left over         |
| Image                    | `api:ab80403a57f0e84f60fba2a835073727be0c65b1`                                                |
| `origin/main` (API repo) | `ab80403a57f0e84f60fba2a835073727be0c65b1`: **identical**                                     |
| Deploy workflow          | last two `deploy.yml` runs on `main` succeeded (13:21 and 13:32 UTC); previous one 2026-11-10 |
| Resources                | 1 vCPU, 512 MiB, min 1, max 3, Cloud SQL socket, VPC egress private-ranges-only               |
| Readiness                | `GET /readyz` answered 200                                                                    |
| Previous revisions kept  | `00242-qel` (13:23 today), `00239-tef` (2026-11-10), `00236-jaw`, ...; all `Ready`            |
| Artifact Registry        | 5 images kept, as documented                                                                  |

The migrate job `gradfolio-migrate` runs the same image (`ab80403...`) as the service.

## Vercel `gradfolio` (team project, production)

| Check                         | Result                                                                                        |
| ----------------------------- | --------------------------------------------------------------------------------------------- |
| Newest production deployment  | `dpl_56YH54g9pTwREUnUZLZdpqgqqoVJ`, `READY`, target production                                |
| Commit                        | `ef14a17cee0aaf4e634f790386e8a3d3e10ee4fb` (PR #164, GF-QA-002..016 fixes)                    |
| `origin/main` (frontend repo) | `ef14a17cee0aaf4e634f790386e8a3d3e10ee4fb`: **identical**                                     |
| Domain                        | `gradfolio-navy.vercel.app` (alias of the project); `/` answers a redirect (307), as expected |
| Rollback candidates           | the two newest production deployments                                                         |

Vercel's project record also lists a later `READY` deployment with no production target
(a preview); it does not serve the production alias.

## Migrations

- Executions listed newest first: 2026-12-06 13:33:49 UTC (`gradfolio-migrate-bc7nt`) and
  13:22:43 (`-9b7xj`), both run by `gradfolio-deployer`, both `1/1` complete, exit 0.
- Both printed `migrations: nothing to apply`: the database is already at the newest migration
  file in the repo, `0012_email` (added by PR #119, 2026-10-22). Every run since 2026-11-09
  printed the same line.
- Not shown: which execution first applied `0012`. Cloud Logging retention (30 days) has
  dropped the 2026-10 run output. The "nothing to apply" line is the evidence of the level;
  the migrator's own table was not read (that needs database access, out of scope).

## Logs, last 24 hours

### API (`gradfolio-api`)

About 5,000 entries: 2,351 INFO, the rest request logs. **No `ERROR` severity and no 5xx.**
HTTP statuses of requests in the window (request log, capped at 5,000 entries so the
counts are a floor): 4,804 x 200, 2 x 201, 10 x 204.

Client errors, grouped by route (ids replaced), over the window:

| Status | Route                                              | Count    | Reading                                                                                             |
| ------ | -------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------- |
| 429    | `GET /v1/me/suggestions`                           | 513      | per-user rate limit; all 590 of the 429s fell in one hour (14:00 UTC), during the full test         |
| 429    | `GET /v1/projects/<id>`, `GET /v1/me/integrations` | 77       | same hour                                                                                           |
| 404    | `GET /v1/projects/<id>`                            | 215      | missing project; also the test's malformed-id probes (`not-a-uuid`, `%00`, an SQL-injection string) |
| 404    | `GET /v1/tags`                                     | 17       | see "Drift and findings"                                                                            |
| 404    | health-style probes (`/health`, `/livez`, ...)     | 10       | probes of routes that do not exist; `/readyz` is the real one                                       |
| 401    | `/v1/me`, `/v1/me/*`, `/v1/search`, `/v1/projects` | about 60 | unauthenticated probes                                                                              |
| 409    | `/v1/projects/<id>/team`                           | 16       | team conflict (duplicate invite etc.), intended answer                                              |
| 413    | `POST /v1/projects`                                | 4        | body-size limit, intended                                                                           |
| 400    | `/v1/search`, `/v1/projects`, `/v1/tags`           | 18       | validation                                                                                          |

### Worker

**There is no worker.** `gradfolio-email-worker` does not exist: `gcloud run jobs list` shows
only `gradfolio-migrate`, and no Cloud Scheduler job exists (`scheduler jobs list` is empty).
There are no worker logs to read. Invitation emails are written to the outbox and not sent
(plan §1, QA REL-03).

## Cloud SQL `gradfolio-db`

| Check                  | Result                                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| State                  | `RUNNABLE`, MySQL 8.4, `db-f1-micro`                                                                          |
| Automated backups      | **on**, daily at 03:00 UTC, **7 kept** (count-based retention)                                                |
| Backups present        | 7, all `SUCCESSFUL`: 2026-11-30 through 2026-12-06 (one per day, no gap)                                      |
| Point-in-time recovery | **off** (`pointInTimeRecoveryEnabled` not set). Recovery is to the last daily backup: up to 24 h of data lost |

PITR is a known, accepted choice (deploy.md cost table). Note for the team: a restore point
is only the 03:00 UTC snapshot. A restore was not tried.

## Rollback procedure in `deploy.md`, checked against the real stack

Checked with `describe`, `list` and `--help` only.

| Step in deploy.md                                                               | Check                                                                                                                                                                             |
| ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gcloud run revisions list --service gradfolio-api --region us-east1`           | works; previous revisions exist and are `Ready` (target: `gradfolio-api-00242-qel`)                                                                                               |
| `gcloud run services update-traffic ... --to-revisions <previous-revision>=100` | flag exists in this gcloud (591.0.0); form matches `--help`. Not executed                                                                                                         |
| `... update-traffic --to-latest`                                                | flag exists. `deploy.yml` runs the same command after every smoke test, so the next deploy also un-pins a rollback                                                                |
| "A rollback does not undo a migration"                                          | true; the database is at `0012`. Every listed revision (2026-11-01 onward) was built after `0012` merged (2026-10-22), so each knows the schema. Older revisions were not checked |
| Candidate tag                                                                   | none left (`spec.traffic` has only `latestRevision`)                                                                                                                              |

Gap: a rollback pins traffic to one revision, so the next merged deploy silently moves
traffic back to latest via `--to-latest`. That is intended, but deploy.md does not say it.

## Drift and findings

1. **The 429s are per-user limits, not proved to be a defect.** Rate limits key on the
   verified `sub` (CLAUDE.md, "Rate limits"), so one busy test user can exhaust a budget
   while others are fine. 590 in one hour fits the full-platform test. The routes hit
   (`/v1/me/suggestions` 513) are polled by the frontend: check whether the UI polls them
   fast enough to trip the limit in normal use. Separately, `PROXY_SHARED_SECRETS` is not
   set and the secret `gradfolio-proxy-secret` does not exist (deploy.md calls it
   optional): anonymous visitors are therefore keyed by the frontend host's address and
   share one bucket. Decision for Levon; not done (a mutation).
2. **`GET /v1/tags` answers 404 in 17 requests.** Does the frontend call it with a route
   that was renamed or removed? Needs a code check against `openapi.yaml`; not done here.
3. **Cloud Scheduler is now enabled** (`cloudscheduler.googleapis.com`), though plan §1
   (2026-12-06 earlier) found it disabled; someone has run step 1 of the email worker. No
   job, service account or worker exists yet. If this was not intended, say so.
4. **`deploy.md` is stale in places.**
   - "Secret Manager (3 secrets)" in the cost table: there are 8
     (`gradfolio-auth0-m2m-secret`, `-database-url`, `-db-root-password`,
     `-email-unsubscribe-secret`, `-github-client-secret`, `-migrate-database-url`,
     `-sendgrid-api-key`, `-sendgrid-webhook-key`). Cost stays about $0.
   - The environment table omits the variables now on the service: `AUTH0_CLIENT_ID`,
     `AUTH0_M2M_CLIENT_ID`, `AUTH0_M2M_CLIENT_SECRET` (secret),
     `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` (secret), `UNIVERSITY_DOMAINS`,
     `UNIVERSITY_NAME`, `AUTH0_DELETE_USERS`, `SENDGRID_WEBHOOK_PUBLIC_KEY` and
     `EMAIL_UNSUBSCRIBE_SECRET` (secrets).
   - Min instances is 1, so the budget alert ($10) is exceeded by the documented $19.3;
     unchanged since the doc was written, still open.
   - The M8 section says the SendGrid key exists but no worker; correct today.
5. Everything else matched: image equals `main`, traffic 100% on the latest revision,
   migrate job on the same image, backups 7 of 7 successful.

## Not verified

- Which execution applied `0012` (logs expired); the migrator table itself.
- A real rollback, a restore from backup, PITR behaviour.
- Anything inside the database (rows, outbox).
- The cause of the 429s and the `/v1/tags` 404s (read from logs only).
