import { setTimeout as sleep } from "node:timers/promises";
import { api } from "../demo-api.mjs";
export default async (req) => {
  if (
    !process.env.WORKER_KEY ||
    req.headers.get("authorization") !== "Bearer " + process.env.WORKER_KEY
  )
    return;
  const { id, shop, rider, near } = await req.json();
  const path = "riders/" + rider.id;
  const status = (actor, status) =>
    api("orders/" + id + "/status", actor, { status });
  const move = (i) =>
    api(path + "/location", rider, {
      lat: near.lat + (0.009 * i) / 8,
      lng: near.lng + (0.016 * i) / 8,
    });
  let o = await api("orders/" + id, shop);
  if (["CANCELLED", "DELIVERED"].includes(o.status)) return;
  if (o.status === "PLACED") {
    await sleep(2200);
    o = await status(shop, "ACCEPTED");
  }
  if (o.status === "ACCEPTED") {
    await sleep(3500);
    await move(0);
    o = await status(shop, "READY");
  }
  if (o.status === "READY") {
    if (!o.rider_id) {
      for (let j = 0; j < 24; j++) {
        const f = (await api(path + "/offers", rider)).offers.find(
          (f) => f.order_id === id,
        );
        if (f) {
          o = await api(path + "/offers/" + f.offer_id + "/accept", rider, {});
          break;
        }
        await sleep(900);
      }
    }
    if (o.rider_id !== rider.id) {
      await status(shop, "CANCELLED");
      return;
    }
    await sleep(3200);
    await status(rider, "PICKED_UP");
  }
  for (let i = 1; i <= 8; i++) {
    await sleep(4000);
    await move(i);
  }
  await sleep(1500);
  await status(rider, "DELIVERED");
};
