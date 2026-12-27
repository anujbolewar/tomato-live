import assert from "node:assert/strict";
import test from "node:test";
import { createHmac } from "node:crypto";
import start from "../netlify/functions/start-demo.mjs";
import ride from "../netlify/functions/ride-background.mjs";

process.env.API_URL = "https://api.example.test";
process.env.URL = "https://dashboard.example.test";
process.env.WORKER_KEY = "test-runner";
process.env.WEBHOOK_SECRET = "mock-only";

test("rejects accidental starts and ignores unauthorized worker calls", async (t) => {
  const spy = t.mock.method(globalThis, "fetch", () => {
    throw Error("Unexpected request");
  });
  assert.equal((await start(new Request(process.env.URL))).status, 405);
  await ride(new Request(process.env.URL));
  assert.equal(spy.mock.callCount(), 0);
});

test("demo signs the exact transaction and shares only the fresh customer credential", async (t) => {
  let job;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    const data = JSON.parse(opts.body);
    switch (new URL(url).pathname) {
      case "/api/eval/actors":
        return Response.json({
          riders: [{ id: "r", token: "rider" }],
          restaurants: [{ id: "s", token: "restaurant" }],
          customers: [{ id: "c", token: "customer" }],
        });
      case "/api/orders":
        assert.equal(opts.headers.authorization, "Bearer customer");
        assert.equal(data.restaurant_id, "s");
        return Response.json({ id: "new-order", total: 34900 });
      case "/api/payments/webhook": {
        const [time, sig] = opts.headers["X-Signature"].split(",");
        assert.equal(
          sig,
          "v1=" +
            createHmac("sha256", "mock-only")
              .update(time.slice(2) + "." + opts.body)
              .digest("hex"),
        );
        assert.deepEqual(data.data, { order_id: "new-order", amount: 34900 });
        return Response.json({ paid: true });
      }
      case "/.netlify/functions/ride-background":
        assert.equal(opts.headers.Authorization, "Bearer test-runner");
        job = data;
        return new Response(null, { status: 202 });
      default:
        throw Error("Unexpected target");
    }
  });
  const r = await start(
    new Request(process.env.URL, {
      method: "POST",
      headers: { "X-Demo": "start" },
    }),
  );
  assert.equal(r.status, 200);
  assert.equal(job.id, "new-order");
  assert.equal(job.buyer, undefined);
  assert.deepEqual(await r.json(), {
    token: "customer",
    id: "new-order",
    near: job.near,
  });
});

test("a repeated background event leaves completed orders untouched", async (t) => {
  const spy = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ status: "DELIVERED" }),
  );
  await ride(
    new Request(process.env.URL, {
      method: "POST",
      headers: { authorization: "Bearer test-runner" },
      body: JSON.stringify({
        id: "done",
        shop: { token: "shop" },
        rider: { id: "r" },
      }),
    }),
  );
  assert.equal(spy.mock.callCount(), 1);
  assert.equal(spy.mock.calls[0].arguments[1].method, "GET");
});
