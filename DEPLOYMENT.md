# Deploying ShikkhaDesk to the cloud

```
 Browser ──HTTPS──▶  Vercel (apps/web, Next.js BFF)  ──HTTPS + Bearer──▶  Railway: shikkhadesk-api  (NestJS)
                         httpOnly cookies only                             Railway: shikkhadesk-worker (BullMQ)
                                                                              │        │           │
                                                       Neon Postgres ◀────────┘   Upstash Redis   Cloudflare R2
                                                       (owner / app / control)    (queues, TLS)   (private bucket)
```

The browser only ever talks to Vercel. The API is called server-to-server by the web BFF, so there
is no `NEXT_PUBLIC_API_URL` and tokens never reach browser JavaScript.

Everything here was rehearsed locally with the production image:
- a fresh Postgres whose owner is **not** a superuser (like Neon's `neondb_owner`);
- separate API and worker containers;
- the demo seed, logins, PDFs, a background export and per-visitor rate limits;
- the production web build against that API.

**Time:** about 45 minutes. **Cost:** free tiers work for a demo. On Railway, the Hobby plan keeps the services always on.

| What | Where | File in this repo |
| --- | --- | --- |
| API + worker image | `apps/api/Dockerfile` (build context: repo root) | `apps/api/docker-entrypoint.sh` (`api` · `worker` · `release`) |
| Release step | `apps/api/scripts/release.mjs` (`pnpm db:deploy`) | creates roles → `prisma migrate deploy` → verifies grants → optional demo seed |
| Railway config | `deploy/railway/api.json`, `deploy/railway/worker.json` | |
| Render alternative | `render.yaml` (Blueprint) | |
| Vercel config | `apps/web/vercel.json` | |
| Every variable | `.env.production.example` | |

---

## 0. Before you start

1. Commit and push this repo to GitHub (`main`). Railway and Vercel deploy from the repo.
2. Generate your secrets once and keep them in a password manager:

   ```bash
   for n in JWT_ACCESS_SECRET RECEIPT_SIGNING_SECRET GATEWAY_SANDBOX_SECRET BFF_SHARED_SECRET; do
     echo "$n=$(openssl rand -base64 48 | tr -d '\n')"; done
   echo "APP_DB_PASSWORD=$(openssl rand -hex 32)"
   echo "CONTROL_DB_PASSWORD=$(openssl rand -hex 32)"
   echo "SEED_DEMO_PASSWORD=Demo-$(openssl rand -hex 6)"
   ```

3. Optional: test the image locally first.

   ```bash
   docker build -f apps/api/Dockerfile -t shikkhadesk-api .
   ```

---

## 1. Database: Neon

1. Go to <https://console.neon.tech>, choose **New project**, and set:
   - **Name:** `shikkhadesk`
   - **Postgres:** **17**
   - **Region:** the one closest to your Railway region. Singapore `aws-ap-southeast-1` is closest for Bangladesh.
2. On the project dashboard, click **Connect**. Make sure **Role** is `neondb_owner` and **Database** is `neondb`.
   - Turn **Connection pooling** **off** and copy the string. This is your `DATABASE_URL`: the owner role over a direct connection, used for migrations.
   - Turn **Connection pooling** **on** and copy it again. You only need its host, the part with `-pooler`.
3. Build the two runtime URLs yourself, using the **pooled** host and the passwords from step 0. The release step creates these roles with exactly these passwords.

   ```
   APP_DATABASE_URL=postgresql://shikkhadesk_app:<APP_DB_PASSWORD>@<pooled-host>/neondb?sslmode=require
   CONTROL_DATABASE_URL=postgresql://shikkhadesk_control:<CONTROL_DB_PASSWORD>@<pooled-host>/neondb?sslmode=require
   ```

   If Neon's string ends with `&channel_binding=require`, remove that part. Keep `sslmode=require`.

> **Supabase instead of Neon**
> - **Owner:** use the `postgres` role over the **session** pooler (port 5432) as `DATABASE_URL`.
> - **Runtime roles:** use the **transaction** pooler (port 6543) with users `shikkhadesk_app.<project-ref>` and `shikkhadesk_control.<project-ref>`.
> - **Pooler usernames:** the release step strips the `.<project-ref>` suffix automatically.
> - **Rest of the guide:** no changes.

---

## 2. Redis: Upstash

1. Go to <https://console.upstash.com>, choose **Redis → Create database**, and set:
   - **Name:** `shikkhadesk`
   - **Type:** Regional
   - **Region:** the same as Railway
   - **TLS:** on
   - **Eviction:** **off** (BullMQ must never lose keys)
2. Open the database, go to **Connect → ioredis**, and copy the URL. It looks like `rediss://default:<password>@<name>.upstash.io:6379`. This is your `REDIS_URL`; it must start with `rediss://`.

Idle workers long-poll every 30 seconds, so the command count stays low. For heavy use, consider Upstash's fixed plan or Railway's Redis instead, since the free tier caps monthly commands.

---

## 3. File storage: Cloudflare R2

1. In the Cloudflare dashboard, go to **R2 Object Storage → Create bucket**. Name it `shikkhadesk-files` and use the default location. Keep the bucket **private**; don't enable public access.
2. In the bucket, go to **Settings → CORS policy → Add CORS policy** and paste the policy below. This lets browsers upload photos and documents with presigned URLs. Use your Vercel URL; you can edit it after step 5.

   ```json
   [
     {
       "AllowedOrigins": ["https://<your-app>.vercel.app"],
       "AllowedMethods": ["GET", "PUT"],
       "AllowedHeaders": ["*"],
       "MaxAgeSeconds": 600
     }
   ]
   ```

3. Go to **R2 → Manage R2 API Tokens → Create API token** and set:
   - **Permissions:** **Object Read & Write**
   - **Specify bucket:** `shikkhadesk-files`

   Create it, then copy the **Access Key ID** and **Secret Access Key**.
4. Copy your **Account ID** from the R2 overview page. Your endpoint is `https://<account-id>.r2.cloudflarestorage.com`.

---

## 4. API and worker: Railway

### 4a. API service

1. Go to <https://railway.com/new> and choose **Deploy from GitHub repo**. Pick the `ShikkhaDesk` repo.
2. Open the new service, then go to **Settings**:
   - **Service name:** `shikkhadesk-api`
   - **Source → Root Directory:** leave **empty**. The Dockerfile builds from the repo root.
   - **Config-as-code → Railway Config File:** `deploy/railway/api.json`. This sets the Dockerfile, pre-deploy release, start command and health check.
   - **Networking → Generate Domain**. Railway detects the port; if it asks, enter the port printed in the deploy log (`ShikkhaDesk API on http://localhost:<PORT>`). Copy the domain, for example `shikkhadesk-api-production.up.railway.app`.
3. Open **Variables → Raw Editor** and paste section **A** of `.env.production.example` with your real values. Set:
   - `JOBS_WORKER_ENABLED=false`
   - `PUBLIC_API_URL=https://<api-domain>`
   - `JWT_ISSUER=https://<api-domain>`
   - `CORS_ORIGINS` and `PUBLIC_APP_URL`: a placeholder `https://example.vercel.app` for now. You'll update them in step 6.
4. Click **Deploy**.
   - **Build:** about 4–6 minutes the first time. Chromium is installed for PDFs.
   - **Pre-deploy log:** should end with:

     ```
     [release] connected as neondb_owner (superuser=false, bypassrls=true, createrole=true)
     [release] created role shikkhadesk_app
     [release] created role shikkhadesk_control
     All migrations have been successfully applied.
     [release] runtime role grants verified
     [release] seeding demo data (only what is missing)…
     [release] ✓ release complete
     ```

   - **Deploy log:** should end with `ShikkhaDesk API on http://localhost:<PORT>/api/v1`.

### 4b. Worker service

1. In the same project, click **+ New → GitHub Repo** and pick the same repo again.
2. In **Settings**:
   - **Service name:** `shikkhadesk-worker`
   - **Railway Config File:** `deploy/railway/worker.json`
   - **Networking:** no domain.
3. Open **Variables → Raw Editor** and paste the same section **A**. Railway's **Shared Variables** let you define the variables once for both services. Deploy.
4. The log should show `ShikkhaDesk worker started (queues: notifications, exports)`.

> **One service only (cheapest):** skip 4b and set `JOBS_WORKER_ENABLED=true` on the API. The workers then run inside the API process.

### 4c. With the Railway CLI instead

```bash
npm i -g @railway/cli && railway login
railway init            # or: railway link (existing project)
railway service         # pick shikkhadesk-api
railway variables --set "NODE_ENV=production" --set "JOBS_WORKER_ENABLED=false"   # … one --set per variable
railway up --detach     # builds apps/api/Dockerfile per deploy/railway/api.json
railway logs
```

**Render instead of Railway:** go to **Dashboard → New → Blueprint**, pick the repo, and Render reads `render.yaml`, which creates the API and worker. Fill in the `sync: false` values when prompted. Free instances have no pre-deploy hook; on those, set `RUN_RELEASE_ON_START=true` on the API.

---

## 5. Frontend: Vercel

1. Go to <https://vercel.com/new> and import the `ShikkhaDesk` repo.
2. On the **Configure Project** screen:
   - **Root Directory:** `apps/web`. Click **Edit**, select it, then **Continue**.
   - **Framework preset:** Next.js (auto-detected).
   - **Build and output settings:** leave the defaults. `apps/web/vercel.json` supplies:
     - install: `pnpm install --frozen-lockfile`
     - build: `cd ../.. && pnpm turbo run build --filter=@shikkhadesk/web`
   - **Environment variables** (section **B**):
     - `API_URL=https://<api-domain>/api/v1`
     - `BFF_SHARED_SECRET=<same value as on Railway>`
     - `ENABLE_EXPERIMENTAL_COREPACK=1` (makes Vercel use pnpm 12 from `package.json`)
3. Click **Deploy**. The build takes about 2–3 minutes.
4. Go to **Settings → General → Node.js Version** and pick **24.x**, then redeploy if it was different.
5. Copy the production URL, for example `https://shikkhadesk.vercel.app`. You can also add a custom domain under **Settings → Domains**.

**With the Vercel CLI instead:**

```bash
npm i -g vercel && cd apps/web
vercel link                       # choose/create the project; root directory = apps/web
vercel env add API_URL production
vercel env add BFF_SHARED_SECRET production
vercel env add ENABLE_EXPERIMENTAL_COREPACK production   # value: 1
vercel --prod
```

---

## 6. Connect the pieces

1. On Railway, set these on **both** services, then redeploy:
   - `CORS_ORIGINS=https://<your-app>.vercel.app`
   - `PUBLIC_APP_URL=https://<your-app>.vercel.app`
2. On R2, make sure the bucket's CORS `AllowedOrigins` contains the same URL.

Later deploys are automatic on every push to `main`. The release step reruns each time. It only applies new migrations and adds missing demo data; it never wipes anything.

You can also run it from your laptop against Neon:

```bash
DATABASE_URL=… APP_DATABASE_URL=… CONTROL_DATABASE_URL=… NODE_ENV=production \
SEED_DEMO=true SEED_DEMO_PASSWORD=… pnpm db:deploy
```

---

## 7. Verify the live deployment

```bash
API=https://<api-domain>/api/v1
WEB=https://<your-app>.vercel.app

curl -s $API/health                                   # → {"status":"ok"}  (also checks the database)

curl -s $API/auth/login -H 'content-type: application/json' \
  -d '{"identifier":"principal@dhaka-ideal.test","password":"<SEED_DEMO_PASSWORD>"}' | head -c 120; echo
                                                      # → {"accessToken":"eyJ…

curl -s -o /dev/null -w '%{http_code}\n' $WEB/en/login # → 200
```

Then check these in a browser:

| Check | Expected |
| --- | --- |
| `$WEB/en/login` → `principal@dhaka-ideal.test` + your demo password | Dashboard with KPIs |
| Reports → Outstanding dues → Run → **PDF** | PDF downloads, rendered with Bangla fonts |
| Reports → **Export in background → Large CSV** | "Your exports" shows **Ready**, then Download works. This confirms Upstash, the worker and R2. |
| Sign in as `01731003014` (guardian) | Portal with two children; Results → **Download mark sheet (PDF)** |
| `$WEB/en/apply/dhaka-ideal` | Public admission form works without logging in |
| Railway → worker logs | `report-export` jobs complete with no errors |

### Demo logins

Every account uses your `SEED_DEMO_PASSWORD`.

| Login | Role |
| --- | --- |
| `superadmin@shikkhadesk.test`, or your `SEED_SUPERADMIN_EMAIL` | SaaS super admin |
| `principal@dhaka-ideal.test` | Tenant owner, Dhaka Ideal College |
| `admin@dhaka-ideal.test` | Institution admin |
| `accounts@dhaka-ideal.test` | Accountant |
| `rahima.akter@example.test` | Teacher in both tenants |
| `01711000101` | Student portal |
| `01731003014` | Guardian portal (two children) |
| `headmaster@ctg-model.test` | Owner, Chattogram Model School |

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Release: `needs BYPASSRLS` | The owner URL isn't Neon's `neondb_owner`, or Supabase's `postgres`. Use that role. |
| Release: `must connect as "shikkhadesk_app"` | The user in `APP_DATABASE_URL` / `CONTROL_DATABASE_URL` is wrong. Use the fixed role names. |
| Release: `lacks SELECT on students` | Migrations ran before the roles existed, for example via a manual `prisma migrate deploy`. Easiest fix: deploy into a fresh Neon branch or database. |
| API crashes: `Invalid environment configuration` | The log lists each missing or short variable. Secrets need 32+ characters. |
| `Too Many Requests` on login for everyone | `BFF_SHARED_SECRET` is missing or different on Vercel and Railway. |
| Web shows 500 / `API_URL is not configured` | Set `API_URL` on Vercel, including `/api/v1`, then redeploy. |
| Exports stay **Queued** | The worker isn't running, or `REDIS_URL` isn't `rediss://`. Check the worker logs. |
| Photo upload fails in the browser | The R2 bucket CORS doesn't list the exact Vercel origin. |
| Vercel install fails on pnpm | Add `ENABLE_EXPERIMENTAL_COREPACK=1` and use Node 24.x. |

**Security notes:**
- Rotate every secret that was ever pasted anywhere public.
- Keep `SMS_PROVIDER=mock` until a real gateway adapter exists.
- The demo seed only runs when `SEED_DEMO=true`. For a real customer, set it to `false` before the first deploy and create tenants from the platform console.
