# Tomato Live

[![Watch one delivery and the live 300-order dashboard, 2 minutes 22 seconds](frontend/video/preview.gif)](https://tomato-live-anujbolewar.netlify.app/walkthrough)

**[Watch with sound and captions](https://tomato-live-anujbolewar.netlify.app/walkthrough)** · [MP4](frontend/video/Tomato-Live.mp4) · [Subtitles](frontend/video/Tomato-Live.srt) · [Matching API events](frontend/video/Tomato-Live-events.json) · [Try it live](https://tomato-live-anujbolewar.netlify.app/)

**[Run 200 or 300 orders](https://tomato-live-anujbolewar.netlify.app/load)** · [Watch the 300-order run at 1:38](https://tomato-live-anujbolewar.netlify.app/walkthrough#load) · [API documentation](https://tomato-live-api-anuj.vercel.app/docs)

The walkthrough opens with order #452F28E2 on the deployed service. Payment and coordinates are synthetic. The edit condenses waits, including two expired offers before acceptance.

At **1:38**, the video switches to the live [load testing dashboard](https://tomato-live-anujbolewar.netlify.app/load). The previous 200-order result is visible before the new 300-order run starts. Watch the northwest surge, inspect rider R069’s two pickups and two drops, then see all four queues clear. [Run 8fcbf86d](frontend/video/run-300.json) finished in 16.67 seconds with 150 paired routes, a peak load of two and zero duplicates. The recording slows some sections for readability. The dashboard timer and downloadable report give the measured time.

[![Integration](https://github.com/anujbolewar/tomato-live/actions/workflows/test.yml/badge.svg)](https://github.com/anujbolewar/tomato-live/actions/workflows/test.yml)

FastAPI order service, PostgreSQL queue and spatial index, authenticated live tracking and an animated dispatch console. Two local workers or a Netlify background function call the same [transactional dispatcher](app/schema.sql).

[Architecture](ARCHITECTURE.md) · [Deploy](DEPLOY.md) · [API](app/main.py) · [Integration tests](tests/test_api.py) · [Simulator](simulate.py)

## Live evaluation

[Swagger UI](https://tomato-live-api-anuj.vercel.app/docs) · [Dispatch dashboard](https://tomato-live-anujbolewar.netlify.app) · [Customer tracker](https://tomato-live-anujbolewar.netlify.app/track.html) · [Health check](https://tomato-live-api-anuj.vercel.app/health) · [OpenAPI JSON](https://tomato-live-api-anuj.vercel.app/openapi.json)

API origin is `https://tomato-live-api-anuj.vercel.app`. Use synthetic data only. This public sandbox accepts the evaluation payment key. Hosting is on Vercel Hobby, Netlify Free and Neon Free. Cold starts and usage limits apply.

### Run the dispatch workload

1. Open [Load testing](https://tomato-live-anujbolewar.netlify.app/load) and select **Run 200 orders** or **Run 300 orders**. A Netlify background function starts 100 simulated riders at capacity two across four zones. Another visitor during a run joins the same test.
2. Watch waiting orders versus eligible riders. Toggle initial and current pressure. Choose a rider and wave to inspect the two pickups, two deliveries, score, estimated savings and detour. Animated markers illustrate the generated routes. The chart uses observed counts.
3. Use **Replay** or **Download JSON** after completion. Refreshing opens the most recent shared run. The public sandbox allows twelve starts per rolling hour. Older results are pruned on a later run after 48 hours.

| Hosted dispatch workload | Time including movement | Paired routes | Peak load | Duplicate assignments |
| --- | ---: | ---: | ---: | ---: |
| [200 orders](frontend/video/run-200.json) | 11.21 s | 100 | 2 | 0 |
| [300 orders](frontend/video/run-300.json) | 16.67 s | 150 | 2 | 0 |

These scenarios start at READY and deliberately group compatible destinations. The worker uses the deployed SQL matching function with session-local tables, simulated acceptance and accelerated movement. Each session discards its synthetic actors and orders. The separately stored report contains generated IDs and measurements. The results do not predict real delivery times or typical batch rates.

**Full API verification** uses [simulate.py](simulate.py) against a running backend. It includes JWTs, idempotent creation, signed payments, five-second rider updates, concurrent acceptance and final ownership checks. [GitHub CI](https://github.com/anujbolewar/tomato-live/actions/runs/52125424390) completed this 300-order test in 18.50 seconds on its own PostgreSQL instance. The previous public API benchmark below predates route scoring.

### Test logins

No signup or shared password is needed. **Place order** provisions separate customer, restaurant and rider JWTs. For direct API testing, generate your own short-lived credentials with the following request. Use each returned token as a bearer token in Swagger. Never post the output publicly.

```sh
curl -fsS https://tomato-live-api-anuj.vercel.app/api/eval/actors \
  -H 'Content-Type: application/json' \
  -d '{"riders":2,"restaurants":1,"customers":1,"near":{"lat":12.97,"lng":77.67},"rider_capacity":2}'
```

Admin credentials stay private. The API walkthrough below shows how to issue a local admin token. [Environment template](.env.example) includes the public evaluation webhook fixture. Use a fresh signing secret outside evaluation.

### Feature status

| Area | Implemented behavior |
| --- | --- |
| M1–M2 | Four JWT roles, input validation, common errors, ownership checks, cancellation and idempotent order creation |
| M3–M4 | Indexed rider positions, 60-second freshness, async dispatch, 30-second reservations and capacity checks |
| M5–M6 | Authenticated SSE, ETA, signed mock payments and replay rejection |
| M7 | Two support intents, authorized order lookup and operational delay classification |
| G1–G2 | Concurrent acceptance tests and a configurable simulator with 200 orders and 100 riders by default |
| Bonus | Shared rate limits on actor creation and support. Riders can carry two orders at capacity two. The dispatcher optimizes paired pickups and drop-offs, expands the search under pressure and weights compatible batches. |

### AI usage log

| Stage | Use and verification |
| --- | --- |
| Development | Codex assisted with architecture, implementation, tests, documentation and deployment. Verification included PostgreSQL integration tests, hosted API calls and browser walkthroughs. |
| Runtime | A local scikit-learn classifier selects the intent. The tools `snapshot` and `classify_delay` provide authorized facts and a stage label. The API reports both in `tools_called`. No external LLM, AWS credentials or paid inference is required. |
| Walkthrough | AI speech reads a scripted description of captured browser screens. Captions and the exported activity log accompany the recording. The original load-test figure comes from a separate API simulator run. The final chapter captures the rendered dashboard during a fresh hosted run, with synchronized narration and subtitles. The exported run report accompanies the footage. |

### Follow one live delivery

1. Open [Live delivery](https://tomato-live-anujbolewar.netlify.app/) and select **Place order**. The server creates fresh evaluation identities. A signed mock payment runs twice so you can inspect the replay response. No money moves.
2. In the restaurant panel use **Accept order** then **Mark ready**. The dispatch worker creates a timed offer. Choose **Accept offer** in the rider panel before the countdown ends. Two concurrent requests exercise the assignment lock. Inspect the 200 and 409 responses in the activity log.
3. **Confirm pickup**, then **Start route**. The browser submits synthetic coordinates to the deployed location API. The route is schematic. The customer reads the resulting position and ETA via SSE. Ask for an update while the rider moves.
4. After eight pings, **Confirm delivery**. Download the JSON activity log before choosing New order. Logged times reflect browser observations. No tokens are included in the export. [Analytics](https://tomato-live-anujbolewar.netlify.app/fleet.html#analytics) shows database totals including automated tests.

This evaluation workspace deliberately gives the same tab control of three newly created accounts. Each uses its own JWT stored in session storage. No existing customer credentials or admin account are exposed. Keep the page open to drive the route. Closing an unfinished session can leave a test order pending.

[The fleet simulation](https://tomato-live-anujbolewar.netlify.app/fleet.html) is a separate, illustrative view with an accelerated map, directory, trends and activity feed. Its **Auto delivery** button runs an independent live order in a Netlify background function.

For the command-line demo, install the development requirements in a virtual environment, open the customer tracker and run the commands below. Paste the printed order ID and customer token into the tracker. The demo completes automatically in about two minutes.

```sh
export BASE_URL=https://tomato-live-api-anuj.vercel.app
export WEBHOOK_SECRET=whsec_aiopen_r2_test
python demo.py
```

## Quick start

Use Python 3.12, PostgreSQL 16 with contrib extensions and Node 22 for the optional dashboard. Start PostgreSQL and use a role allowed to install cube and earthdistance. Startup initializes the schema.

```sh
createdb tomato
python3.12 -m venv .venv
. .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env
echo "JWT_SECRET=$(openssl rand -hex 32)" >> .env
set -a
. ./.env
set +a
uvicorn app.main:app --port 8123
```

Adjust DATABASE_URL for your PostgreSQL credentials if needed. Open [Swagger](http://localhost:8123/docs) or [OpenAPI JSON](http://localhost:8123/openapi.json). From another terminal in this directory run the following.

```sh
. .venv/bin/activate
set -a
. ./.env
set +a
npm ci
npm run dashboard
python -m http.server 8080 --bind 127.0.0.1 --directory frontend &
python demo.py
```

Paste the printed order ID and customer JWT into [the tracker](http://localhost:8080/track.html). The demo signs a payment, advances the order, accepts an offer and moves a rider every five seconds. Watch ETA fall and ask both support questions before delivery closes the stream.

The static local server supports /fleet.html and the manual tracker. The live three-role dashboard, automated delivery and metrics routes need the deployed Netlify Functions. Run `npm test` to check the demo handlers.

## API walkthrough

Use JSON and `Authorization: Bearer <token>` except for health, docs, actor creation and signed webhooks. Errors look like `{"error":{"code":409,"message":"Illegal transition"}}`. Tokens expire after 24 hours. The evaluation provisioner supplies identities. An operator can issue an admin JWT privately with `python -c 'from app.main import token; print(token("ops","admin"))'`.

1. POST `/api/eval/actors` with `{"riders":2,"restaurants":1,"customers":1,"near":{"lat":18.52,"lng":73.85},"rider_capacity":2}`. Each array contains IDs and tokens. Riders include capacity. Actors start at the supplied coordinates. Riders become available on their first ping.
2. Rider POST `/api/riders/{id}/location` with `{"lat":18.521,"lng":73.85}` every five seconds. The server timestamps receipt.
3. Customer POST `/api/orders` with an `Idempotency-Key` and `{"restaurant_id":"...","items":[{"name":"Pasta","quantity":1,"price":15900}],"delivery_location":{"lat":18.53,"lng":73.86}}`. Integer amounts use minor units. Alternatively send `total` without items. If both are present they must agree. Omitted destination defaults to restaurant coordinates. This mock trusts submitted prices. A real store needs a server-side catalog.
4. Provider POST `/api/payments/webhook` with `{"id":"evt_1","type":"payment.succeeded","data":{"order_id":"...","amount":15900}}`. Sign exact bytes as in [signed()](simulate.py). Header `X-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, timestamp + "." + raw body)>`. A five-minute freshness check and constant-time comparison precede parsing. Unique event and order IDs prevent replay. Duplicates return 409 without repeating effects. Success sets paid.
5. Restaurant POST `/api/orders/{id}/status` with `{"status":"ACCEPTED"}`, then READY. The assigned rider sends PICKED_UP then DELIVERED. Admin can execute legal transitions. Customers can cancel PLACED orders. Restaurant and admin can cancel until pickup. CANCELLED and DELIVERED are terminal. Cancellation closes pending offers and releases capacity. Refunds are outside this mock.
6. Rider GET `/api/riders/{id}/offers` returns an offers array with offer_id, order_id and expires_at. POST `/api/riders/{id}/offers/{offerId}/accept` with no body. Assignment preserves READY until pickup.
   Each offer includes a decision with pickup distance, local demand, eligible riders, radius, score and proposed plan. Rider GET `/api/riders/{id}/route` returns assigned orders and the current two-order plan. The plan is null for a single order or an empty route. After each stop, fetch the route again. Customer snapshots disclose only their own drop sequence and ETA.
7. GET `/api/orders/{id}` returns a snapshot for involved actors and admins. Customer or admin GET `/api/orders/{id}/track` streams full JSON snapshots in SSE data frames. Reconnect for current state. The dashboard uses streaming fetch so credentials stay out of URLs.
8. Customer or admin POST `/api/support/ask` with `{"order_id":"...","question":"Why is it late?"}`. A local character TF-IDF and linear SVM classifier selects location or delay intent. Python tool calls fetch an authorized snapshot and classify operational stage. Templates render recorded facts. The stage is a triage label, never proof of traffic or a confirmed cause. Fixed windows allow 30 support calls per subject and 60 actor provisioning calls globally per minute.

```sh
curl -N -H "Authorization: Bearer $CUSTOMER_TOKEN" "http://localhost:8123/api/orders/$ORDER_ID/track"
```

## Walkthrough talking points

- **Idempotency** uses a unique customer/key pair and canonical request hash. Concurrent inserts converge on one order. Different input under the same key returns 409.
- **Queue safety** comes from committing READY and the job together. No matching runs in the order endpoint. The worker locks a due order with FOR UPDATE SKIP LOCKED, then locks an eligible rider and rechecks active orders plus unexpired reservations. Workers may skip a busy candidate. A partial unique index permits one open offer per order. Accept locks order then rider, checks capacity again and atomically updates offer, assignment and queue. Use READ COMMITTED. Load counts READY and PICKED_UP assignments.
- **Timeout** uses database time even if the worker is down. At 30 seconds a late accept returns 409. The next pass excludes that rider for another 30 seconds. With no candidates it retries every second. Crashes roll back incomplete transactions. The durable job survives.
- **Location** stores one row per rider. A partial GiST index narrows the search with an Earth bounding box before exact distance ranking within 5 km, expanding to 7.5 km under pressure or after 30 seconds. Silence for 60 seconds excludes a rider without a cleanup scan. At 100 riders expect 20 writes/s. Monitor WAL, index churn and autovacuum before scaling. For a larger fleet partition by city and isolate hot coordinates from actor identity.
- **Tracking** uses PostgreSQL LISTEN/NOTIFY locally plus five-second refresh. Hosted SSE reads once a second without session listeners. ETA assumes straight-line travel at 20 km/h via pickup with a two-minute buffer before pickup. Offline or unassigned riders have no ETA. The diagram shows relative position without road routing.
- **Scope** includes capacity sharing and rate limiting. The two-order planner uses spherical distance. Road travel time, traffic and multi-vehicle optimization are outside this evaluation. For sustained city traffic use permanent workers, a dedicated stream gateway, a load-tested database and real identity and payment services.

## Verification

With the server running and the same environment loaded, run these separately on an isolated database. Tests create synthetic records. The offline test backdates its own rider in PostgreSQL.

```sh
python -m pytest -q
node tests/lab.mjs
python simulate.py
ORDERS=300 python simulate.py
```

The suite waits through a real offer expiry. The simulator creates 100 moving riders, submits 200 orders by default, races two accepts per offer, checks for exactly one success, tracks peak active load, completes deliveries and checks ownership. Set BASE_URL to target a different server without a trailing slash. The burst test does not measure a full day of traffic.

### Recorded evaluation run

On 2026-12-27 the public deployment completed the 300-order simulator in **39.78 seconds** with 100 riders, peak observed load of two and zero duplicate acceptance wins. The public lifecycle test also passed in 42.74 seconds, including expiry and reassignment. The queue was empty after the two runs. These are single-run observations. Network conditions, cold starts and free-plan quotas can change subsequent results.
