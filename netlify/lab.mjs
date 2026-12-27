import pg from "pg";
import { setTimeout as sleep } from "node:timers/promises";
export const client = () =>
  new pg.Client({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 8000,
  });
const zones = [
  ["Northwest", 13.06, 77.48],
  ["Northeast", 13.06, 77.66],
  ["Southwest", 12.9, 77.48],
  ["Southeast", 12.9, 77.66],
];
const point = (z, i) => [
  zones[z][1] + 0.003 * Math.sin(i),
  zones[z][2] + 0.003 * Math.cos(i),
];
const metres = (a, b) =>
  Math.hypot((a[0] - b[0]) * 111200, (a[1] - b[1]) * 108300);

// The direct session owns all temporary tables. Never fall through to public
// writes if setup fails. Only the generated report leaves this session.
export async function run(db, total, save, delay = 1100) {
  if (![200, 300].includes(total)) throw Error("Unsupported workload");
  const q = async (sql, args = []) => (await db.query(sql, args)).rows;
  for (const t of ["actors", "orders", "jobs", "offers"])
    await q(
      "CREATE TEMP TABLE " + t + " (LIKE public." + t + " INCLUDING ALL)",
    );
  await q("SET search_path TO pg_temp,public");
  await q("SET statement_timeout='15s'");
  const start = Date.now(),
    routes = [],
    history = [],
    winners = new Set(),
    positions = {},
    coords = {};
  const orderRows = [],
    actors = [];
  for (let i = 0; i < 100; i++) {
    const z = i % 4,
      id = "R" + String(i + 1).padStart(3, "0");
    positions[id] = point(z, i * 31);
    actors.push([id, "rider", 2, ...positions[id]]);
  }
  for (let z = 0; z < 4; z++)
    for (let j = 0; j < 2; j++) {
      const id = "K" + z + j;
      coords[id] = [zones[z][1] + j * 0.001, zones[z][2] + j * 0.001];
      actors.push([id, "restaurant", 0, ...coords[id]]);
    }
  for (let i = 0; i < total; i++) {
    const z = i % 10 < 4 ? 0 : i % 10 < 7 ? 1 : i % 10 < 9 ? 2 : 3,
      id = "O" + String(i + 1).padStart(3, "0");
    const shop = "K" + z + (i % 2);
    coords[id] = [
      zones[z][1] + 0.008 + 0.0004 * (i % 7),
      zones[z][2] + 0.009 + 0.00035 * (i % 9),
    ];
    orderRows.push([id, shop, ...coords[id]]);
  }
  await q(
    `INSERT INTO pg_temp.actors SELECT a->>0,a->>1,(a->>2)::int,(a->>3)::float8,(a->>4)::float8,now()
    FROM jsonb_array_elements($1::jsonb) a`,
    [JSON.stringify(actors)],
  );
  await q(
    `INSERT INTO pg_temp.orders(id,restaurant_id,status,paid,total,lat,lng,items,idem,fingerprint)
    SELECT a->>0,a->>1,'READY',true,34900,(a->>2)::float8,(a->>3)::float8,'[]',a->>0,'lab'
    FROM jsonb_array_elements($1::jsonb) a`,
    [JSON.stringify(orderRows)],
  );
  await q("INSERT INTO pg_temp.jobs SELECT id,now() FROM pg_temp.orders");
  await q(
    "ANALYZE pg_temp.actors; ANALYZE pg_temp.orders; ANALYZE pg_temp.jobs",
  );
  let peak = 0,
    duplicates = 0,
    delivered = 0,
    wave = 0,
    dispatchMs = 0;
  const pressure = async () =>
    q(`SELECT left(id,2) zone,p.* FROM pg_temp.actors a
    CROSS JOIN LATERAL zone_pressure(a.lat,a.lng,5000) p WHERE role='restaurant' AND right(id,1)='0' ORDER BY id`);
  const initial = await pressure();
  const frame = async (phase, active = []) => {
    const elapsed = (Date.now() - start) / 1000;
    const current = await pressure();
    history.push({
      elapsed,
      delivered,
      assigned: winners.size,
      phase,
      wave,
      zones: current,
    });
    await save({
      total,
      phase,
      elapsed,
      wave,
      peak,
      duplicates,
      delivered,
      assigned: winners.size,
      dispatchMs,
      zones,
      initial,
      current,
      positions,
      active,
      routes,
      history,
    });
  };
  await frame("Ready");
  while (delivered < total) {
    if (++wave > 12) throw Error("Dispatch stalled");
    await q(
      "UPDATE pg_temp.actors SET seen=clock_timestamp() WHERE role='rider'",
    );
    await q("UPDATE pg_temp.jobs SET due=now()");
    const t = Date.now();
    // One transaction per wave. NOW is fixed, so a deferred job is skipped.
    await q(
      "DO $$ BEGIN WHILE public.dispatch_one(5000) LOOP END LOOP; END $$",
    );
    dispatchMs += Date.now() - t;
    const matched = await q(`UPDATE pg_temp.offers SET state='ACCEPTED'
      WHERE state='OPEN' AND expires_at>clock_timestamp() RETURNING rider_id,order_id,decision`);
    if (!matched.length) throw Error("No eligible rider");
    const groups = {};
    for (const row of matched) {
      if (winners.has(row.order_id)) duplicates++;
      winners.add(row.order_id);
      (groups[row.rider_id] ??= []).push(row);
    }
    await q(`UPDATE pg_temp.orders o SET rider_id=f.rider_id FROM pg_temp.offers f
      WHERE f.order_id=o.id AND f.state='ACCEPTED' AND o.rider_id IS NULL`);
    await q(
      "DELETE FROM pg_temp.jobs j USING pg_temp.orders o WHERE o.id=j.order_id AND o.rider_id IS NOT NULL",
    );
    const active = [];
    for (const [rider, rows] of Object.entries(groups)) {
      peak = Math.max(peak, rows.length);
      if (duplicates || peak > 2) throw Error("Assignment invariant failed");
      const chosen = rows.find((r) => r.decision.plan) || rows[0],
        d = chosen.decision;
      const ids = rows.map((r) => r.order_id);
      const pickups = d.plan?.pickups || ids,
        drops = d.plan?.drops || ids;
      const stops = [
        ...pickups.map((id) => orderRows[Number(id.slice(1)) - 1][1]),
        ...drops,
      ];
      const path = [positions[rider], ...stops.map((s) => coords[s])];
      const route = {
        rider,
        wave,
        stops,
        path,
        decision: d,
        distance: Math.round(
          path.slice(1).reduce((s, p, i) => s + metres(path[i], p), 0),
        ),
      };
      routes.push(route);
      active.push(routes.length - 1);
    }
    await frame("Assigned", active);
    for (let step = 1; step <= 4; step++) {
      await sleep(delay);
      const picked = [],
        finished = [];
      for (const index of active) {
        const { rider, stops, path, decision } = routes[index];
        if (step >= path.length) continue;
        positions[rider] = path[step];
        if (step <= stops.length / 2)
          picked.push(decision.plan?.pickups[step - 1] || stops.at(-1));
        else finished.push(stops[step - 1]);
      }
      await q(
        `UPDATE pg_temp.actors SET seen=clock_timestamp(),lat=(p.value->>0)::float8,lng=(p.value->>1)::float8
        FROM jsonb_each($1::jsonb) p WHERE id=p.key`,
        [JSON.stringify(positions)],
      );
      await q(
        "UPDATE pg_temp.orders SET status='PICKED_UP' WHERE id=ANY($1) AND status='READY'",
        [picked],
      );
      delivered += (
        await q(
          "UPDATE pg_temp.orders SET status='DELIVERED' WHERE id=ANY($1) AND status='PICKED_UP' RETURNING id",
          [finished],
        )
      ).length;
      await frame(step < 3 ? "Collecting" : "Delivering", active);
    }
  }
  await frame("Complete");
}
