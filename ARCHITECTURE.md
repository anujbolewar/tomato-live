# Tomato Live architecture

A pickup starts as a durable database job. The order handler commits READY and its job in one transaction, then sends an authenticated wake request. Matching happens in the worker. The API can serve a status read even when the worker is unavailable.

```mermaid
flowchart LR
  C[Customer] -->|order and support| A[FastAPI on Vercel]
  K[Restaurant] -->|accept and mark ready| A
  R[Rider] -->|GPS, offers and delivery| A
  P[Mock payment provider] -->|signed webhook| A
  A -->|transactions| DB[(Neon PostgreSQL)]
  A -.->|wake after commit| W[Netlify background worker]
  T[Scheduled recovery] -.->|jobs pending| W
  W -->|dispatch_one| DB
  DB -->|authorized snapshot| A
  A -->|SSE with position and ETA| C
  A --> S[Support intent classifier]
  S -->|snapshot and classify_delay| DB
```

The [dashboard](frontend/index.html) runs all three synthetic identities in one tab. Netlify Functions bootstrap the test session, sign the mock webhook and read aggregate metrics. The browser calls the API with the relevant identity for each action. The separate fleet simulation is illustrative.

## Data model

See [schema.sql](app/schema.sql) for the constraints and indexes. All times used for eligibility and expiry come from PostgreSQL.

| Table | Ownership and invariant |
| --- | --- |
| actors | One row per identity. A rider has capacity, latest coordinates and last receipt time. Restaurants supply the pickup location. |
| orders | Customer and restaurant references, optional assigned rider, destination, items, integer total, payment flag and state. A unique customer/key pair and payload fingerprint handle retries. |
| payments | One provider event ID per row and a unique order reference. Both event replay and a second payment for one order conflict. |
| jobs | At most one due time per order. The due index covers retries and offer expiry. |
| offers | Offer ID, order, rider, state and deadline. A partial unique index permits one OPEN offer per order. A rider index serves the inbox. |
| worker_signal | A shared timestamp coalesces wake requests during bursts. |
| request_limits | One fixed-window counter per scope, incremented atomically across API instances. |

## What happens under contention?

1. A worker locks a due order with `FOR UPDATE SKIP LOCKED`. It expires any elapsed offer and ranks up to 16 eligible candidates by distance from pickup. Locked riders can be skipped.
2. After ranking, the worker locks the rider and checks freshness. It retries after 100 ms if the load or paired order changed while scoring. It recomputes assigned READY and PICKED_UP orders plus unexpired offers. An OPEN offer reserves a slot. The job becomes due again at the 30-second deadline.
3. [Acceptance](app/dispatch.py) locks the order first and rider second. Under READ COMMITTED it checks active load again, conditionally closes the still-valid offer, sets the single rider reference and removes the job in one transaction. A competing request sees the existing assignment and returns 409. A failed transaction rolls back.
4. Late accepts fail the database deadline check even before the worker notices. On retry, recently attempted riders are excluded for another 30 seconds after expiry. Without a candidate the job retries after one second. Cancellation closes open offers and removes the job. Both cancellation and delivery remove an order from active load.

## Trade-offs and failure modes

- **Queue.** The hosted [worker](netlify/worker.mjs) uses a session advisory lock to avoid redundant loops. Local mode starts two asyncio workers against the same SQL function. If a wake fails or a function stops, another wake or the 20-minute recovery schedule can resume committed jobs. This can exceed a seconds-level dispatch target. For sustained demand use always-on consumers and alert on the age of the oldest due job.
- **GPS.** A ping overwrites one row. A partial GiST index on rider Earth coordinates narrows the 5 km search before the exact distance check. A timestamp predicate excludes silent riders at 60 seconds without a sweep. At 100 riders sending every five seconds the mean is 20 updates per second. Larger fleets increase index churn, WAL and contention on the rider row. Measure these before separating positions from identities or partitioning by city. No route history is stored.
- **Tracking.** Hosted SSE reads snapshots once per second per open stream. Local mode also uses LISTEN/NOTIFY. Reconnects receive current state without historical replay. At high subscriber counts a dedicated fan-out service would reduce database reads. ETA uses straight-line distance at 20 km/h and adds two minutes before pickup. Offline riders lack a current ETA.
- **Support.** A local classifier chooses one of two intents. The authorized snapshot supplies status and location. Delay classification reports the recorded stage. No traffic provider or promised delivery time is available.
- **Evaluation boundary.** Public actor issuance and a shared signing fixture allow scripted tests. Only use synthetic data. A production rollout needs private provider credentials, authenticated enrollment, a price catalog, refunds and sustained load testing. A short burst cannot establish all-day throughput or availability.

## Two-order routing and surge

For each due job, the database compares unreserved READY orders and recently active riders with spare slots within 5 km of pickup. When demand exceeds the number of eligible riders the worker expands the search by 50%. A wait of at least 30 seconds also expands it and permits independent capacity sharing. Older jobs receive a bounded scheduling preference. A rider must still be online, within the current radius and below capacity. No finite wait is guaranteed without available riders.

The worker considers the nearest 16 eligible candidates. For a rider with one READY assignment or reservation, the planner compares both pickup orders and both drop orders. It chooses the shortest of the four paths that collect both meals before either drop. It rejects pickup gaps over 900 m, detours above 1,200 m, extra route length above 1,800 m and savings below 100 m. Savings compare two separate trips from the same rider position. This heuristic cannot guarantee a fleet-wide optimum.

The score starts with pickup distance in metres. A compatible batch adds 20% of the extra route length and subtracts half the savings, capped at 250 m normally or 900 m during surge. Independent capacity sharing after the wait threshold adds 500 m. The lowest score wins. A negative score is a preference, never a physical distance. Offer metadata records the decision at matching time. Actual assignment still goes through the locked acceptance transaction.

The rider endpoint recomputes the route from the latest position and removes completed pickups. Customer ETA uses the distance through their drop plus two minutes per pending pickup. Customers cannot see other customers' destinations. The stop sequence is advisory, with the order state machine enforcing pickup before delivery for each order.

## Dashboard isolation

The load endpoint uses an advisory transaction lock for admission, a single active job and a rolling hourly cap. It wakes a key-protected Netlify background function. The worker opens a direct PostgreSQL connection and creates temporary copies of actors, orders, offers and jobs. Temporary tables take precedence within this session, and workload writes explicitly target pg_temp. The worker calls the production dispatch_one function, simulates accepting valid offers and moves riders through the selected stops. Counts and generated paths are saved in public.lab_runs for polling and replay. A disconnected browser can rejoin. A run with no update for two minutes is reported as failed.

The hosted workload counts duplicate assignments across dispatch waves. The Python simulator independently races acceptance requests through HTTP. CI tests both workloads and checks that temporary sessions leave the public order count unchanged.
