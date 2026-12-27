import pg from "pg";
import { setTimeout as sleep } from "node:timers/promises";

// One session lock per database. Closing the session also releases it on failure.
export async function drain() {
  const client = new pg.Client({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 8000,
  });
  await client.connect();
  try {
    const query = async (sql, args = []) =>
      (await client.query(sql, args)).rows[0].value;
    if (!(await query("SELECT pg_try_advisory_lock(72182) AS value"))) return;
    const end = Date.now() + 800000;
    let empty = 0;
    while (Date.now() < end) {
      if (
        await query("SELECT dispatch_one($1) AS value", [
          Number(process.env.RADIUS_METERS || 5000),
        ])
      ) {
        empty = 0;
        continue;
      }
      if (await query("SELECT EXISTS(SELECT FROM jobs) AS value")) empty = 0;
      else if (++empty >= 4) break;
      await sleep(350);
    }
  } finally {
    await client.end();
  }
}
