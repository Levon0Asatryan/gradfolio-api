# Rebuild runbook: bringing Gradfolio back after the 2026-12-07 teardown

On **2026-12-07** the project ended and every deployment was taken down (Levon's decision). The code
and docs in the three GitHub repos are what remains. This page lists what existed and how to
recreate it from zero. Commands are written for a **new** GCP project; the snapshot values are
the ones the old QA stack used (captured on 2026-12-07, before deletion; no secret values).

Day-to-day operations (deploy, roll back, rotate, email, uptime) stay in [deploy.md](deploy.md);
Auth0 in [auth0-setup.md](auth0-setup.md). Read both alongside this page.

## 1. What was taken down

| Where    | What                                                                                                                                                                                                                                                                                            | How                                                          |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| GCP      | Project `gradfolio` (`project-33e407b5-7fd5-485d-8dc`, number 1058577031182): Cloud Run service + 2 jobs, Scheduler, Cloud SQL `gradfolio-db` (and its data and backups), bucket, Artifact Registry, 8 secrets, 5 service accounts, WIF pool, uptime checks, alert policies, private-IP peering | `gcloud projects delete` (restorable for 30 days, then gone) |
| Vercel   | Project `gradfolio` (`gradfolio-navy.vercel.app`), its env vars                                                                                                                                                                                                                                 | deleted in the dashboard                                     |
| Auth0    | Tenant `dev-wkthnyn8b8mjn5ae.us.auth0.com`: apps, API, connections, Action, users                                                                                                                                                                                                               | deleted in the dashboard                                     |
| SendGrid | API key, signed event webhook, single sender `gradfolio.app@gmail.com`                                                                                                                                                                                                                          | deleted in the dashboard                                     |
| GitHub   | `gradfolio-api` Actions variables (`GCP_*`), `deploy.yml` disabled, Dependabot PRs closed and Dependabot version updates disabled                                                                                                                                                               | `gh`                                                         |
| Kept     | All three repos, history, docs, CI workflow                                                                                                                                                                                                                                                     |                                                              |

The QA database is **not** kept: everything a user created on QA is gone. A rebuild starts from an
empty database; `npm run db:seed` gives demo data.

**URLs change on a rebuild.** A new project gets a new number, so the API URL becomes
`https://gradfolio-api-<new number>.<region>.run.app`; a new Vercel project gets a new
`*.vercel.app` alias; a new Auth0 tenant gets a new domain. Every place below that takes one of
these is marked `<...>`.

## 2. Order

1. Auth0 tenant (§3), because the API and frontend both need its values.
2. GCP project and resources (§4).
3. GitHub Actions variables, re-enable `deploy.yml` (§5); push or re-run CI on `main` to deploy.
4. Vercel project (§6).
5. Optional: email (§7), uptime (§8), budget.
6. Smoke test (§9).

Cost at the old settings: about **$19/month** (Cloud SQL `db-f1-micro` about $9.5, Cloud Run with
min 1 instance about $9.9). Min 0 instances brings it to about $9.5. Re-check prices before
creating anything billed.

## 3. Auth0

Follow [auth0-setup.md](auth0-setup.md) §1–§6 and §11 on a new tenant. What the old tenant had:

| Item                                 | Setting                                                                                                                                                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API                                  | Identifier `https://api.gradfolio.app` (just an identifier; no domain is needed), RS256                                                                                                           |
| Regular Web App "Gradfolio"          | Next.js frontend. Callback `https://<frontend>/auth/callback`, `http://localhost:3000/auth/callback`; logout and web origin `https://<frontend>`, `http://localhost:3000`                         |
| M2M app "Gradfolio API (IdP tokens)" | Authorized on the **Auth0 Management API** with `read:users`, `read:user_idp_tokens`, `update:users`, `delete:users` (the API reads the GitHub token, links identities, deletes accounts)         |
| Connections                          | Username-Password (password strength Good, min 8; brute-force protection on), `github` social connection (its own GitHub OAuth App, callback `https://<tenant>/login/callback`), Google, LinkedIn |
| Action                               | Post-login Action that puts the profile claims into the access token (auth0-setup.md §6)                                                                                                          |
| Email verification                   | On; unverified email/password users get `403 EMAIL_NOT_VERIFIED` from the API (VER-API)                                                                                                           |

Keep: the tenant domain, the web app's client id and secret, the M2M client id and secret, the
GitHub OAuth App's client id and secret (the API calls GitHub with it for repo import).

**Exact old configuration:** [auth0-export/](auth0-export/) is the tenant's Management API
export from 2026-12-07 (Auth0 CLI, `auth0 api get`), with every secret field removed and no
users. Use it to copy settings one by one; it is not an import file. What it holds:

| File                                                                | Highlights                                                                                                                                                                                                                           |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tenant-settings.json`                                              | Friendly name "Gradfolio", locales `en`, `hy`; new Universal Login; logo `…/brand/auth0-logo-512.png`; colors primary `#2B47C4`, background `#FAFAFA`; impersonation off                                                             |
| `clients.json`                                                      | "Gradfolio" (regular web; `authorization_code`, `refresh_token`); callbacks also include `/integrations/github/callback` on the frontend and localhost. "Gradfolio API (IdP tokens)" (M2M, `client_credentials`)                     |
| `client-grants.json`                                                | M2M on the Management API: `read:users`, `update:users`, `delete:users`, `read:user_idp_tokens`, `delete:users_app_metadata`                                                                                                         |
| `apis.json`                                                         | "Gradfolio API", `https://api.gradfolio.app`, RS256, token lifetime 3600 s                                                                                                                                                           |
| `connections.json`                                                  | `Username-Password-Authentication` (password policy `good`, brute-force on); `GitHub` (own OAuth App, scopes `user:email`, `read:user`, `public_repo`); `google-oauth2` and `linkedin` (Auth0 dev keys; scopes email/profile/openid) |
| `actions.json`, `post-login-bindings.json`                          | Action "Gradfolio access-token claims" (post-login, Node 22), the only binding: its full code is in the file                                                                                                                         |
| `brute-force.json`, `suspicious-ip.json`, `breached-passwords.json` | Brute force on (block + notify user, 10 attempts); suspicious-IP throttling on; breached-password detection on (standard, no shields)                                                                                                |
| `branding.json`, `prompts.json`                                     | Logo, favicon, colors; identifier-first off                                                                                                                                                                                          |

Email templates were never customized (Auth0 defaults); no rules, roles or custom domain.
The GitHub OAuth App (client id `Ov23lil2WfRmoKCAVk5g`, under Levon's GitHub → Settings →
Developer settings → OAuth Apps) served both the Auth0 GitHub connection and the API's
repo import; it was deleted with the rest. A rebuild creates a new one with callback
`https://<tenant>/login/callback`.

## 4. GCP

Use the sandboxed gcloud (`eval "$(direnv export bash)"`; check
`gcloud info --format='value(config.paths.global_config_dir)'`). Set:

```sh
P=<new-project-id>; R=us-east1; SQL=$P:$R:gradfolio-db
sa() { echo "$1@$P.iam.gserviceaccount.com"; }
```

### 4.1 Project, billing, APIs

```sh
gcloud projects create $P --name gradfolio
gcloud billing projects link $P --billing-account <billing-account>
gcloud config set project $P
gcloud services enable run.googleapis.com sqladmin.googleapis.com artifactregistry.googleapis.com \
  secretmanager.googleapis.com iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com \
  compute.googleapis.com servicenetworking.googleapis.com storage.googleapis.com \
  cloudscheduler.googleapis.com monitoring.googleapis.com logging.googleapis.com
```

Optional budget alert (the old one: `Cost-Alert`, 10 USD, 90% and 100%):
`gcloud billing budgets create --billing-account <billing-account> --display-name Cost-Alert --budget-amount 10USD --threshold-rule percent=0.9 --threshold-rule percent=1.0`.

### 4.2 Private network for Cloud SQL (no public IP)

```sh
gcloud compute addresses create google-managed-services-default --global \
  --purpose VPC_PEERING --prefix-length 20 --network default
gcloud services vpc-peerings connect --service servicenetworking.googleapis.com \
  --ranges google-managed-services-default --network default
```

### 4.3 Cloud SQL

```sh
gcloud sql instances create gradfolio-db --region $R --database-version MYSQL_8_4 \
  --edition ENTERPRISE --tier db-f1-micro --availability-type zonal \
  --storage-type SSD --storage-size 10 --storage-auto-increase --storage-auto-increase-limit 20 \
  --no-assign-ip --network default \
  --backup-start-time 03:00 --retained-backups-count 7 \
  --database-flags character_set_server=utf8mb4,collation_server=utf8mb4_unicode_ci \
  --deletion-protection
gcloud sql databases create gradfolio --instance gradfolio-db --charset utf8mb4 --collation utf8mb4_unicode_ci
```

Passwords never leave a pipe (pattern from deploy.md "Rotate a database password"):

```sh
for u in root gradfolio_app gradfolio_migrator; do
  pw=$(openssl rand -hex 24)
  if [ $u = root ]; then gcloud sql users set-password root --host=% --instance gradfolio-db --password="$pw"
    printf %s "$pw" | gcloud secrets create gradfolio-db-root-password --data-file=-
  else gcloud sql users create $u --host=% --instance gradfolio-db --password="$pw"; fi
  [ $u = gradfolio_app ] && printf 'mysql://gradfolio_app:%s@localhost/gradfolio' "$pw" | gcloud secrets create gradfolio-database-url --data-file=-
  [ $u = gradfolio_migrator ] && printf 'mysql://gradfolio_migrator:%s@localhost/gradfolio' "$pw" | gcloud secrets create gradfolio-migrate-database-url --data-file=-
  unset pw
done
```

Grants (plan: `docs/modules/deploy/plan.md` "DB users"). Cloud SQL users are created with broad
rights; narrow them as root through a one-off job (deploy.md "Break-glass database access"):

```sql
REVOKE ALL PRIVILEGES, GRANT OPTION FROM 'gradfolio_app'@'%', 'gradfolio_migrator'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON gradfolio.* TO 'gradfolio_app'@'%';
GRANT ALL PRIVILEGES ON gradfolio.* TO 'gradfolio_migrator'@'%';
```

### 4.4 Secrets (values entered privately, never in chat or a file)

```sh
printf %s '<value>' | gcloud secrets create <name> --data-file=-   # from a private terminal
```

| Secret                               | Value                                                      | Read by                 |
| ------------------------------------ | ---------------------------------------------------------- | ----------------------- |
| `gradfolio-database-url`             | §4.3                                                       | api-run, email-run      |
| `gradfolio-migrate-database-url`     | §4.3                                                       | migrate-run             |
| `gradfolio-db-root-password`         | §4.3                                                       | migrate-run (bootstrap) |
| `gradfolio-auth0-m2m-secret`         | M2M app client secret (§3)                                 | api-run                 |
| `gradfolio-github-client-secret`     | GitHub OAuth App client secret (§3)                        | api-run                 |
| `gradfolio-email-unsubscribe-secret` | `openssl rand -hex 32` (§7 only)                           | api-run, email-run      |
| `gradfolio-sendgrid-api-key`         | SendGrid Mail Send key (§7 only)                           | email-run               |
| `gradfolio-sendgrid-webhook-key`     | SendGrid signed-webhook public key (§7 only)               | api-run                 |
| `gradfolio-proxy-secret` (optional)  | shared with Vercel `API_PROXY_SECRET`; was never set on QA | api-run                 |

### 4.5 Service accounts and IAM

```sh
for a in gradfolio-api-run gradfolio-migrate-run gradfolio-deployer; do gcloud iam service-accounts create $a; done
for a in gradfolio-api-run gradfolio-migrate-run; do
  gcloud projects add-iam-policy-binding $P --member serviceAccount:$(sa $a) --role roles/cloudsql.client; done
gcloud projects add-iam-policy-binding $P --member serviceAccount:$(sa gradfolio-deployer) --role roles/run.developer
for a in gradfolio-api-run gradfolio-migrate-run; do
  gcloud iam service-accounts add-iam-policy-binding $(sa $a) \
    --member serviceAccount:$(sa gradfolio-deployer) --role roles/iam.serviceAccountUser; done
# api-run signs upload URLs through IAM signBlob: it needs TokenCreator on itself
gcloud iam service-accounts add-iam-policy-binding $(sa gradfolio-api-run) \
  --member serviceAccount:$(sa gradfolio-api-run) --role roles/iam.serviceAccountTokenCreator
# secret access, per the table in §4.4
acc() { gcloud secrets add-iam-policy-binding $1 --member serviceAccount:$(sa $2) --role roles/secretmanager.secretAccessor; }
acc gradfolio-database-url gradfolio-api-run; acc gradfolio-auth0-m2m-secret gradfolio-api-run
acc gradfolio-github-client-secret gradfolio-api-run
acc gradfolio-migrate-database-url gradfolio-migrate-run; acc gradfolio-db-root-password gradfolio-migrate-run
```

### 4.6 Artifact Registry and bucket

```sh
gcloud artifacts repositories create gradfolio --location $R --repository-format docker
cat > /tmp/ar-policy.json <<'EOF'
[{"name":"keep-5","action":{"type":"Keep"},"mostRecentVersions":{"keepCount":5}},
 {"name":"delete-rest","action":{"type":"Delete"},"condition":{"tagState":"any"}}]
EOF
gcloud artifacts repositories set-cleanup-policies gradfolio --location $R --policy /tmp/ar-policy.json --no-dry-run
gcloud artifacts repositories add-iam-policy-binding gradfolio --location $R \
  --member serviceAccount:$(sa gradfolio-deployer) --role roles/artifactregistry.writer

B=gradfolio-files-<new number>
gcloud storage buckets create gs://$B --location $R --uniform-bucket-level-access --public-access-prevention
gcloud storage buckets update gs://$B --cors-file=docker/gcs-cors.json --lifecycle-file=docker/gcs-lifecycle.json
gcloud storage buckets add-iam-policy-binding gs://$B --member serviceAccount:$(sa gradfolio-api-run) --role roles/storage.objectUser
```

`docker/gcs-cors.json` lists `https://gradfolio-navy.vercel.app`: change it to the new frontend URL
first (`cors-config.test.ts` checks the headers, not the origin).

### 4.7 Workload Identity Federation (GitHub Actions deploys without a key)

```sh
gcloud iam workload-identity-pools create github --location global
gcloud iam workload-identity-pools providers create-oidc github-actions --location global \
  --workload-identity-pool github --issuer-uri https://token.actions.githubusercontent.com \
  --attribute-mapping google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref \
  --attribute-condition "assertion.repository=='Levon0Asatryan/gradfolio-api' && assertion.ref=='refs/heads/main'"
gcloud iam service-accounts add-iam-policy-binding $(sa gradfolio-deployer) --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/<new number>/locations/global/workloadIdentityPools/github/attribute.repository/Levon0Asatryan/gradfolio-api"
```

### 4.8 First image, migrate job, service

`deploy.yml` updates an existing job and service; it does not create them. Create both once from a
locally built image:

```sh
IMG=$R-docker.pkg.dev/$P/gradfolio/api:bootstrap
gcloud auth configure-docker $R-docker.pkg.dev
docker build --platform linux/amd64 -t $IMG . && docker push $IMG
NET="--network default --subnet default --vpc-egress private-ranges-only --set-cloudsql-instances $SQL"

gcloud run jobs create gradfolio-migrate --region $R --image $IMG $NET \
  --service-account $(sa gradfolio-migrate-run) --cpu 1 --memory 512Mi --task-timeout 300s --max-retries 0 \
  --command node --args dist/core/db/migrator/cli.js \
  --set-env-vars NODE_ENV=production,LOG_FORMAT=json,DATABASE_SOCKET_PATH=/cloudsql/$SQL \
  --set-secrets DATABASE_URL=gradfolio-migrate-database-url:latest
gcloud run jobs execute gradfolio-migrate --region $R --wait

gcloud run deploy gradfolio-api --region $R --image $IMG $NET --allow-unauthenticated \
  --service-account $(sa gradfolio-api-run) --port 3000 --cpu 1 --memory 512Mi --concurrency 40 \
  --min-instances 1 --max-instances 3 --timeout 30 --cpu-boost \
  --set-env-vars "NODE_ENV=production,LOG_FORMAT=json,LOG_LEVEL=info,API_DOCS_ENABLED=false,TRUST_PROXY=1,DATABASE_POOL_MAX=5,DATABASE_SOCKET_PATH=/cloudsql/$SQL,AUTH0_ISSUER_BASE_URL=https://<tenant>/,AUTH0_AUDIENCE=https://api.gradfolio.app,AUTH0_CLIENT_ID=<web app client id>,AUTH0_M2M_CLIENT_ID=<m2m client id>,AUTH0_DELETE_USERS=true,GITHUB_CLIENT_ID=<github oauth client id>,STORAGE_BUCKET=$B,UNIVERSITY_DOMAINS=polytechnic.am,UNIVERSITY_NAME=National Polytechnic University of Armenia" \
  --set-secrets DATABASE_URL=gradfolio-database-url:latest,AUTH0_M2M_CLIENT_SECRET=gradfolio-auth0-m2m-secret:latest,GITHUB_CLIENT_SECRET=gradfolio-github-client-secret:latest
```

The old service also had a startup probe on `/readyz` and a liveness probe on `/healthz` (3 s
timeout); set them in the console or with `gcloud run services replace` if wanted. `UNIVERSITY_NAME`
contains spaces but no comma, so the default delimiter works.

## 5. GitHub

```sh
cd gradfolio-api
gh variable set GCP_PROJECT_ID --body <new-project-id>
gh variable set GCP_DEPLOYER_SA --body gradfolio-deployer@<new-project-id>.iam.gserviceaccount.com
gh variable set GCP_WIF_PROVIDER --body projects/<new number>/locations/global/workloadIdentityPools/github/providers/github-actions
gh variable set GCP_EMAIL_JOB --body gradfolio-email-worker   # only after §7
gh workflow enable deploy.yml
```

Re-enable Dependabot version updates if wanted (both app repos: Settings → Code security). The
next CI run on `main` deploys: build, migrate, candidate revision, `/readyz` smoke, traffic.

## 6. Vercel (frontend, `gradfolio` repo)

Import `Levon0Asatryan/gradfolio` as a new Vercel project. The old project (`gradfolio`, team
`levons-projects-4fb86c2e`) had: framework preset Next.js; default build (`next build --turbopack`
from `package.json`); Node setting `22.x` while `package.json` `engines` asks for 24 (set 24.x);
Git deploys from `main` (production) and every branch (previews); Deployment Protection =
Vercel Authentication on all deployments except custom domains, so previews needed a Vercel
login; no `vercel.json`; no custom domain (production alias `gradfolio-navy.vercel.app`). Env
vars (names from `gradfolio/.env.example`):

| Name                      | Environments                     | Value                                                 |
| ------------------------- | -------------------------------- | ----------------------------------------------------- |
| `AUTH0_DOMAIN`            | all                              | `<tenant>` (no `https://`)                            |
| `AUTH0_CLIENT_ID`         | all                              | web app client id                                     |
| `AUTH0_CLIENT_SECRET`     | Production, Preview: Sensitive   | web app client secret                                 |
| `AUTH0_SECRET`            | Production, Preview: Sensitive   | `openssl rand -hex 32`                                |
| `APP_BASE_URL`            | all                              | `https://<frontend>`                                  |
| `AUTH0_AUDIENCE`          | all                              | `https://api.gradfolio.app`                           |
| `API_BASE_URL`            | Production, Preview              | the new Cloud Run URL                                 |
| `AUTH0_GITHUB_CONNECTION` | Production                       | the Auth0 GitHub connection's name (default `github`) |
| `API_PROXY_SECRET`        | Production, Sensitive (optional) | same as `gradfolio-proxy-secret`                      |

Then put `https://<frontend>` into the Auth0 web app's callback/logout/origin lists (§3), the
bucket CORS (§4.6) and, with email, `EMAIL_PUBLIC_URL` (§7).

## 7. Email (optional)

Invitations by email need SendGrid (the trial allows 100/day for 60 days). Follow deploy.md "M8:
invitation email" from the start: single-sender verification, the three email secrets (§4.4),
`gradfolio-email-run` and `gradfolio-email-scheduler`, the `gradfolio-email-worker` job
(`EMAIL_FROM`/`EMAIL_REPLY_TO` = the verified sender, `EMAIL_DELIVERY_ENABLED=true` once tested),
the five-minute schedule, the signed webhook to `https://<api>/v1/email/webhooks/sendgrid`
(Bounce + Spam Reports). Without a verified domain the mail lands in spam.

## 8. Uptime checks (optional)

deploy.md "Uptime checks and alerts": two checks (`/readyz` on the API, `/` on the frontend) and
two alert policies to an email channel. Free tier covers them.

## 9. Smoke test

```sh
curl -s https://<api>/health/live     # {"status":"ok"}
curl -s https://<api>/readyz          # database reachable
```

Then on the frontend: sign up with email and password, confirm the email, sign in, edit the
profile, create a project with an image upload, connect GitHub, open the public profile signed
out. The QA plan in `docs/qa/test-cases.md` has the full list.
