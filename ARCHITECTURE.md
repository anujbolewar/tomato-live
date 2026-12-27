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
2. Under a rider row lock, the worker checks freshness and recomputes assigned READY and PICKED_UP orders plus unexpired offers. An OPEN offer reserves a slot. The job becomes due again at the 30-second deadline.
3. [Acceptance](app/dispatch.py) locks the order first and rider second. Under READ COMMITTED it checks active load again, conditionally closes the still-valid offer, sets the single rider reference and removes the job in one transaction. A competing request sees the existing assignment and returns 409. A failed transaction rolls back.
4. Late accepts fail the database deadline check even before the worker notices. On retry, recently attempted riders are excluded for another 30 seconds after expiry. Without a candidate the job retries after one second. Cancellation closes open offers and removes the job. Both cancellation and delivery remove an order from active load.

## Trade-offs and failure modes

- **Queue.** The hosted [worker](netlify/worker.mjs) uses a session advisory lock to avoid redundant loops. Local mode starts two asyncio workers against the same SQL function. If a wake fails or a function stops, another wake or the 20-minute recovery schedule can resume committed jobs. This can exceed a seconds-level dispatch target. For sustained demand use always-on consumers and alert on the age of the oldest due job.
- **GPS.** A ping overwrites one row. A partial GiST index on rider Earth coordinates narrows the 5 km search before the exact distance check. A timestamp predicate excludes silent riders at 60 seconds without a sweep. At 100 riders sending every five seconds the mean is 20 updates per second. Larger fleets increase index churn, WAL and contention on the rider row. Measure these before separating positions from identities or partitioning by city. No route history is stored.
- **Tracking.** Hosted SSE reads snapshots once per second per open stream. Local mode also uses LISTEN/NOTIFY. Reconnects receive current state without historical replay. At high subscriber counts a dedicated fan-out service would reduce database reads. ETA uses straight-line distance at 20 km/h and adds two minutes before pickup. Offline riders lack a current ETA.
- **Support.** A local classifier chooses one of two intents. The authorized snapshot supplies status and location. Delay classification reports the recorded stage. No traffic provider or promised delivery time is available.
- **Evaluation boundary.** Public actor issuance and a shared signing fixture allow scripted tests. Only use synthetic data. A production rollout needs private provider credentials, authenticated enrollment, a price catalog, refunds and sustained load testing. A short burst cannot establish all-day throughput or availability.
