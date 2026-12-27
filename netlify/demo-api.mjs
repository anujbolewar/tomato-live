import { createHmac, randomUUID } from "node:crypto";

export const api = async (path, actor, body, headers = {}) => {
  const res = await fetch(process.env.API_URL + "/api/" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "content-type": "application/json",
      ...(actor ? { authorization: "Bearer " + actor.token } : {}),
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw Error(path.split("/")[0] + " returned " + res.status);
  return res.json();
};

export async function checkout(verifyReplay = false) {
  // Place independent demos in different synthetic service areas so riders do not compete.
  const near = {
    lat: 12.9 + Math.random() * 0.13,
    lng: 77.52 + Math.random() * 0.16,
  };
  const {
    customers: [buyer],
    restaurants: [shop],
    riders: [rider],
  } = await api("eval/actors", null, {
    near,
    restaurants: 1,
    riders: 1,
    customers: 1,
    rider_capacity: 2,
  });
  const order = await api(
    "orders",
    buyer,
    {
      restaurant_id: shop.id,
      items: [{ name: "Margherita pizza", price: 34900, quantity: 1 }],
      delivery_location: { lat: near.lat + 0.009, lng: near.lng + 0.016 },
    },
    { "Idempotency-Key": randomUUID() },
  );
  const event = JSON.stringify({
    id: randomUUID(),
    type: "payment.succeeded",
    data: { order_id: order.id, amount: order.total },
  });
  const t = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", process.env.WEBHOOK_SECRET)
    .update(t + "." + event)
    .digest("hex");
  await api("payments/webhook", null, event, {
    "X-Signature": "t=" + t + ",v1=" + signature,
  });
  if (verifyReplay) {
    const replay = await fetch(process.env.API_URL + "/api/payments/webhook", {
      method: "POST",
      body: event,
      headers: {
        "Content-Type": "application/json",
        "X-Signature": "t=" + t + ",v1=" + signature,
      },
      signal: AbortSignal.timeout(8000),
    });
    return { buyer, shop, rider, near, id: order.id, replay: replay.status };
  }
  return { buyer, shop, rider, near, id: order.id };
}
