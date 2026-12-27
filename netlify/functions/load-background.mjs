import { client, run } from "../lab.mjs";
export default async (request) => {
  if (
    !process.env.WORKER_KEY ||
    request.headers.get("authorization") !== "Bearer " + process.env.WORKER_KEY
  )
    return;
  const { id } = await request.json();
  const db = client();
  try {
    await db.connect();
    const { rows } = await db.query(
      "UPDATE lab_runs SET updated=now(),state='running' WHERE id=$1 AND state='queued' RETURNING total",
      [id],
    );
    if (!rows.length) return;
    await run(db, rows[0].total, async (report) => {
      await db.query(
        "UPDATE public.lab_runs SET updated=now(),state=$1,report=$2 WHERE id=$3",
        [report.phase === "Complete" ? "complete" : "running", report, id],
      );
    });
  } catch (e) {
    console.error("Load run failed", e.code || e.name);
    await db.query(
      "UPDATE public.lab_runs SET state='failed',updated=now() WHERE id=$1",
      [id],
    );
  } finally {
    await db.end();
  }
};
