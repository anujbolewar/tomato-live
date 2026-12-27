import { checkout } from "../demo-api.mjs";
export default async (request) => {
  if (request.method !== "POST" || request.headers.get("X-Demo") !== "start")
    return new Response(null, { status: 405 });
  if (!process.env.WORKER_KEY || !process.env.WEBHOOK_SECRET)
    return new Response(null, { status: 503 });
  try {
    const { buyer, ...job } = await checkout();
    const r = await fetch(
      process.env.URL + "/.netlify/functions/ride-background",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + process.env.WORKER_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(job),
      },
    );
    if (!r.ok) throw Error("Demo runner unavailable");
    return Response.json(
      { id: job.id, token: buyer.token, near: job.near },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) {
    console.error(e.message);
    return Response.json(
      { error: "Demo could not start. Please retry shortly." },
      { status: 503 },
    );
  }
};
