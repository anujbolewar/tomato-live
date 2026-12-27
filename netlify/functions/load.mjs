import { randomUUID } from "node:crypto";
import { client } from "../lab.mjs";
const reply = (value, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
export default async (request) => {
  const db = client();
  try {
    await db.connect();
    if (request.method === "GET") {
      const id = new URL(request.url).searchParams.get("id");
      if (id && !/^[\da-f-]{36}$/.test(id))
        return reply({ error: "Invalid run" }, 400);
      const { rows } = await db.query(
        `SELECT id,total,started,report,
        CASE WHEN state IN ('queued','running') AND updated<now()-interval '120 seconds' THEN 'failed' ELSE state END AS state
        FROM lab_runs WHERE ($1::uuid IS NULL OR id=$1) ORDER BY started DESC LIMIT 1`,
        [id],
      );
      return reply(rows[0] || { state: "idle" });
    }
    if (
      request.method !== "POST" ||
      request.headers.get("X-Delivery") !== "load" ||
      !process.env.WORKER_KEY
    )
      return reply({ error: "Invalid request" }, 403);
    const { total } = await request.json().catch(() => ({}));
    if (![200, 300].includes(total))
      return reply({ error: "Choose 200 or 300 orders" }, 422);
    await db.query("BEGIN");
    await db.query("SELECT pg_advisory_xact_lock(72189)");
    const { rows } = await db.query(
      `SELECT id FROM lab_runs WHERE state IN ('queued','running') AND updated>now()-interval '120 seconds' LIMIT 1`,
    );
    if (rows.length) return reply({ id: rows[0].id, shared: true });
    const { rowCount } = await db.query(
      "SELECT FROM lab_runs WHERE started>now()-interval '1 hour' LIMIT 12",
    );
    if (rowCount >= 12)
      return reply(
        { error: "Hourly test limit reached. Replay the most recent run." },
        429,
      );
    const id = randomUUID();
    await db.query(
      "DELETE FROM lab_runs WHERE started<now()-interval '48 hours'",
    );
    await db.query("INSERT INTO lab_runs(id,total) VALUES($1,$2)", [id, total]);
    await db.query("COMMIT");
    try {
      const wake = await fetch(
        process.env.URL + "/.netlify/functions/load-background",
        {
          method: "POST",
          headers: { authorization: "Bearer " + process.env.WORKER_KEY },
          body: JSON.stringify({ id }),
          signal: AbortSignal.timeout(6000),
        },
      );
      if (!wake.ok) throw Error("Worker unavailable");
    } catch {
      await db.query(
        "UPDATE lab_runs SET state='failed' WHERE id=$1 AND state='queued'",
        [id],
      );
      return reply({ error: "Worker unavailable" }, 503);
    }
    return reply({ id }, 202);
  } catch {
    return reply({ error: "Load service unavailable" }, 503);
  } finally {
    await db.end();
  }
};
