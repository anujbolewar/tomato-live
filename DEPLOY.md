# Evaluation deployment

Use a dedicated disposable database and synthetic data only. Select free personal plans, leave paid upgrades off and check account quotas before running the simulator. The webhook test secret is public by design. Anyone can provision evaluation actors while the flag is enabled.

## 1. Database

Create a [Neon Free project](https://neon.com/pricing) close to the API and worker regions. Copy the **direct** TLS PostgreSQL URL for Netlify. Session advisory locks require a direct connection. Use the pooled URL for the Vercel API. Run [schema.sql](app/schema.sql) in the SQL editor before deploying. Neon supports [cube and earthdistance](https://neon.com/docs/extensions/pg-extensions). Generate two different random values with `openssl rand -hex 32` for JWT_SECRET and WORKER_KEY. Keep them out of Git.

## 2. Netlify

Import this repository at [Netlify](https://app.netlify.com/start) with the repository root as base. Use the committed netlify.toml. It generates frontend/config.js and publishes frontend/. Only API_URL is copied into browser assets. Set DATABASE_URL to the direct URL and WORKER_KEY to the shared secret in the Functions environment. Set WEBHOOK_SECRET to the evaluation signing secret in the production Functions environment. Set API_URL for both builds and functions to the final Vercel HTTPS origin without a trailing slash after step 3. Redeploy for that change.

The [background function](https://docs.netlify.com/build/functions/background-functions/) acknowledges the wake request with 202 and runs the queue loop for up to 800 seconds. A session advisory lock keeps one loop active. A scheduled function checks for abandoned jobs every 20 minutes to allow idle database suspension. Failed wakes can therefore delay assignment until another READY request or recovery. An exhausted plan or paused project requires operator intervention.

## 3. Vercel

Import the same public repo at [Vercel](https://vercel.com/new). Use the root and the Python function in api/index.py, with no frontend build or output override. Use the [FastAPI runtime](https://vercel.com/docs/frameworks/backend/fastapi) and the committed rewrites. Set production environment variables as follows.

| Name | Value |
| --- | --- |
| DATABASE_URL | Neon pooled PostgreSQL URL with TLS |
| JWT_SECRET | Private signing key, at least 32 characters |
| WORKER_KEY | Same value as Netlify |
| WORKER_URL | https://YOUR-SITE.netlify.app/.netlify/functions/dispatch-background |
| FRONTEND_URL | https://YOUR-SITE.netlify.app |
| EVAL_ENABLED | true |
| WEBHOOK_SECRET | whsec_aiopen_r2_test |

Deploy, then set API_URL and rebuild Netlify. The tracker reconnects after [function timeouts](https://vercel.com/docs/functions/limitations). Public evaluation needs reachable production URLs. Keep previews isolated from production credentials.

## 4. Submission check

Open /health, /docs and /openapi.json on the API domain. Run these from an activated development environment.

```sh
export BASE_URL=https://YOUR-API.vercel.app
export WEBHOOK_SECRET=whsec_aiopen_r2_test
python demo.py
```

Open /track.html and paste the printed values into the Netlify tracker. Alternatively, use Place order on the dashboard and follow the restaurant and rider controls to create a separate delivery without the CLI. Confirm movement, support answers and delivery. Inspect Netlify function logs if no offer appears. Check remaining credits before running `ORDERS=300 python simulate.py` against a clean deployment. Submit the GitHub URL, API origin, docs URL and tracker URL. After evaluation disable EVAL_ENABLED, rotate keys, disable the scheduled check and remove disposable data.

## Load testing dashboard

Apply the latest app/schema.sql first and deploy the updated API. The Netlify worker needs the direct database connection, permission to create temporary tables, the same WORKER_KEY and the built-in URL environment variable. The dashboard calls the same-origin load and load-background functions. Open /load and verify a run. Manual deployment archives may omit the MP4 because the build restores its pinned public copy and verifies its digest. Keep the other files in frontend/video.
