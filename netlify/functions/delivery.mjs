import { checkout } from "../demo-api.mjs";
// Only returns fresh, isolated evaluation identities, never an existing user or admin.
export default async (request) => {
  if (
    request.method !== "POST" ||
    request.headers.get("X-Delivery") !== "checkout"
  )
    return new Response(null, { status: 405 });
  if (!process.env.WEBHOOK_SECRET) return new Response(null, { status: 503 });
  try {
    const session = await checkout(true);
    return Response.json(session, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    console.error(e.message);
    return Response.json(
      { error: "Checkout unavailable. Try again shortly." },
      { status: 503 },
    );
  }
};
