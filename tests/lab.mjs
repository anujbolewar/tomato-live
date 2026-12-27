import { run, client } from "../netlify/lab.mjs";
import assert from "node:assert/strict";
for (const total of [200, 300]) {
  const db = client();
  await db.connect();
  try {
    const count = async () =>
      (await db.query("SELECT count(*) FROM public.orders")).rows[0].count;
    const before = await count();
    let last;
    await run(
      db,
      total,
      async (r) => {
        last = r;
      },
      0,
    );
    assert.equal(last.delivered, total);
    assert.equal(last.duplicates, 0);
    assert.equal(last.peak, 2);
    assert.equal(last.phase, "Complete");
    assert.ok(last.routes.some((r) => r.decision.plan && r.decision.surge));
    assert.ok(last.routes.some((r) => !r.decision.surge));
    assert.equal(
      new Set(
        last.routes.flatMap((r) => r.stops.filter((s) => s.startsWith("O"))),
      ).size,
      total,
    );
    assert.equal(await count(), before);
    console.log(total, "delivered, peak 2, no duplicate or public writes");
  } finally {
    await db.end();
  }
}
