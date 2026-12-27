import pg from "pg";
// Public demo metrics expose aggregate counts only.
export default async () => {
  const db = new pg.Client({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 8000,
  });
  try {
    await db.connect();
    const {
      rows: [totals],
    } = await db.query(`SELECT count(*)::int AS orders,
 count(*) FILTER(WHERE status='DELIVERED')::int AS delivered,
 count(*) FILTER(WHERE status NOT IN ('CANCELLED','DELIVERED'))::int AS active,
 (SELECT count(*)::int FROM actors WHERE role='rider' AND seen>now()-interval '60 seconds') AS online,
 (SELECT count(*)::int FROM jobs) AS queued,
 (SELECT count(*)::int FROM offers WHERE state='EXPIRED') AS expired,
 (SELECT count(*)::int FROM (SELECT order_id FROM offers WHERE state='ACCEPTED' GROUP BY order_id HAVING count(*)>1) x) AS duplicates FROM orders`);
    return Response.json(totals, {
      headers: { "Cache-Control": "public,max-age=10" },
    });
  } finally {
    await db.end();
  }
};
