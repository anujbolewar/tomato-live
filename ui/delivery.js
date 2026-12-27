import { icon } from "./icons";
import { city, routes } from "./map";

const $ = (id) => document.getElementById(id);
const html = (id, v) => ($(id).innerHTML = v);
const escape = (v) =>
  String(v)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
const api = window.API + "/api/";
const storage = "tomato:live:v1";
let session = JSON.parse(sessionStorage.getItem(storage) || "null");
if (session && Date.now() - session.created > 86400000) session = null;
let events = session?.events || [],
  offer = null,
  busy = false,
  streaming = false,
  controller,
  polling = false,
  moving = false;
const save = () => {
  if (session)
    sessionStorage.setItem(storage, JSON.stringify({ ...session, events }));
};
const action = (id, label, disabled = false) =>
  '<button class="primary" data-do="' +
  id +
  '" ' +
  (disabled ? "disabled" : "") +
  ">" +
  label +
  "</button>";
const short = (id) => "#" + id.slice(0, 8).toUpperCase();
const entry = (a, b) =>
  '<div class="entry"><span>' + a + "</span><b>" + b + "</b></div>";
const ordersPath = () => "orders/" + session.id;
const riderPath = () => "riders/" + session.rider.id;
const auth = (a) => ({ Authorization: "Bearer " + a.token });
const closed = (o) => ["DELIVERED", "CANCELLED"].includes(o?.status);
function log(path, detail, result) {
  events.unshift({ time: new Date().toISOString(), path, detail, result });
  events.length = Math.min(150, events.length);
  save();
  renderLog();
}
function renderLog() {
  html(
    "events",
    events
      .map(
        (e) =>
          '<div class="log"><time>' +
          e.time.slice(11, 23) +
          " UTC</time><code>" +
          escape(e.path) +
          "</code><strong>" +
          escape(e.detail) +
          '</strong><em class="' +
          (Number(e.result) >= 400 ? "conflict" : "") +
          '">' +
          escape(e.result) +
          "</em></div>",
      )
      .join(""),
  );
}
$("export").onclick = () => {
  const file = new Blob(
    [
      JSON.stringify(
        {
          order_id: session?.id,
          rider_id: session?.rider.id,
          events: [...events].reverse(),
        },
        null,
        2,
      ),
    ],
    { type: "application/json" },
  );
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file);
  a.download = "tomato-" + (session?.id || "health") + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 500);
};
async function metrics() {
  try {
    const r = await fetch("/.netlify/functions/metrics", { cache: "no-store" });
    if (!r.ok) throw Error();
    const m = await r.json();
    html(
      "counts",
      [
        ["delivered", "Delivered"],
        ["queued", "Queued"],
        ["duplicates", "Double assignments"],
      ]
        .map(
          ([k, l]) =>
            '<a href="fleet.html#analytics" class="count"><b>' +
            Number(m[k]) +
            "</b>" +
            l +
            "</a>",
        )
        .join(""),
    );
  } catch {
    $("counts").textContent = "";
  }
}
function error(message) {
  $("error").hidden = !message;
  $("error").textContent = message || "";
}
async function call(path, actor, body, description) {
  const method = body === undefined ? "GET" : "POST";
  const r = await fetch(api + path, {
    method,
    headers: { ...auth(actor), "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(18000),
  });
  const data = await r.json();
  if (description || !r.ok)
    log(
      method +
        " /" +
        path
          .replace(session.id, ":id")
          .replace(session.rider.id, ":id")
          .replace(offer?.offer_id || "NONE", ":offerId"),
      r.ok ? description : data.error?.message || "Request failed",
      r.status,
    );
  if (!r.ok) throw Error(data.error?.message || "Request failed");
  return data;
}
html("buyerIcon", icon("ShoppingBag"));
html("rideIcon", icon("Motorbike"));
html("shopIcon", icon("Store"));
$("docs").href = window.API + "/docs";
html(
  "city",
  city() +
    '<span id="moving" class="marker active">' +
    icon("Motorbike") +
    '</span><span id="pickup" class="marker pin">' +
    icon("Store") +
    '</span><span id="drop" class="marker pin end">' +
    icon("House") +
    "</span>",
);
for (const id of ["halo", "line", "trail"]) $(id).setAttribute("d", routes[0]);
const path = $("path0");
function position(id, progress) {
  const p = path.getPointAtLength(path.getTotalLength() * progress);
  $(id).style.left = p.x / 8 + "%";
  $(id).style.top = p.y / 4.5 + "%";
}
position("pickup", 0);
position("drop", 1);
const stateNames = {
  PLACED: "Order placed",
  ACCEPTED: "Preparing your food",
  READY: "Ready for pickup",
  PICKED_UP: "On the way",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};
function render() {
  const o = session?.order,
    s = o?.status,
    done = closed(o),
    assigned = !!o?.rider_id && !done,
    loc = o?.rider_location;
  const step = session?.step || 0;
  const eta =
    o?.eta_seconds == null ? "Pending" : Math.ceil(o.eta_seconds / 60) + " min";
  $("order").textContent = session
    ? "Order " + short(session.id) + " · Bengaluru · Test payment and GPS"
    : "Bengaluru · Test payment and GPS · Live API";
  $("order").title = session?.id || "";
  $("buyerID").textContent = session ? short(session.id) : "Checkout";
  $("riderID").textContent = session ? short(session.rider.id) : "Standby";
  $("moving").hidden = !assigned;
  $("moving").dataset.eta = eta === "Pending" ? "Assigned" : eta;
  position(
    "moving",
    Math.min(
      0.97,
      Math.max(0.025, loc ? (loc.lng - session.near.lng) / 0.016 : 0),
    ),
  );
  $("stream").textContent = done
    ? "Stream closed"
    : streaming
      ? "● Live SSE"
      : "Schematic route";
  $("stream").classList.toggle("good", streaming && !done);
  $("help").hidden = !o;
  if (!o) {
    html(
      "custState",
      entry("Subtotal", "₹349") +
        entry("Delivery", "Free") +
        entry("Total", "₹349") +
        action(
          "buy",
          busy ? "Verifying payment…" : "Place order · ₹349",
          busy,
        ) +
        "<p>Signed test payment. No charge.</p>",
    );
  } else {
    html(
      "custState",
      '<div class="pay">' +
        (o.paid ? "✓ Payment verified" : "Payment pending") +
        '</div><div class="big">' +
        (s === "READY" && assigned ? "Rider assigned" : stateNames[s]) +
        "</div>" +
        entry("Arrival", done ? "Closed" : eta) +
        entry("Rider", o.rider_id ? short(o.rider_id) : "Unassigned") +
        (done
          ? action("new", "New order")
          : s === "PLACED"
            ? '<button id="cancel" data-do="cancel">Cancel order</button>'
            : ""),
    );
  }
  $("kitchenState").textContent = !s
    ? "Awaiting order"
    : {
        PLACED: "Paid · awaiting confirmation",
        ACCEPTED: "Preparing pizza",
        READY: "Ready for pickup",
        PICKED_UP: "Handed to rider",
        DELIVERED: "Order complete",
        CANCELLED: "Order cancelled",
      }[s];
  html(
    "kitchenAction",
    s === "PLACED"
      ? action("accept", "Accept order", busy)
      : s === "ACCEPTED"
        ? action("ready", "Mark ready", busy)
        : "",
  );
  let title = "Waiting for an offer",
    desc =
      "When the restaurant marks an order ready, the dispatch worker looks for nearby riders.",
    actions = "";
  if (done) {
    title = s === "DELIVERED" ? "Delivery complete" : "Order cancelled";
    desc = "No active assignment. Both slots are free.";
  } else if (s === "READY" && !assigned) {
    title = offer ? "New delivery offer" : "Finding an offer";
    desc = offer
      ? "Pizza Palace · " +
        short(session.id) +
        '<br>Offer expires in <b id="expiry"></b>'
      : "Checking the rider inbox…";
    if (offer)
      actions =
        action("claim", "Accept offer", busy) +
        "<p>Two concurrent requests test the assignment lock.</p>";
  } else if (assigned) {
    title =
      s === "READY"
        ? "Collect order"
        : step === 8
          ? "At destination"
          : "En route";
    desc =
      "Pizza Palace · " +
      short(session.id) +
      "<br>" +
      (loc
        ? "GPS " + loc.lat.toFixed(5) + ", " + loc.lng.toFixed(5)
        : "Waiting for GPS");
    if (s === "READY") actions = action("pickup", "Confirm pickup", busy);
    else
      actions =
        '<progress id="progressRide" max="8" value="' +
        step +
        '"></progress><p>' +
        step +
        " of 8 GPS updates · Test route</p>" +
        action(
          step === 8 ? "deliver" : "move",
          step === 8
            ? "Confirm delivery"
            : moving
              ? "Sending GPS…"
              : "Start route",
          busy || moving,
        );
  }
  html(
    "riderState",
    '<div class="name"><b class="avatar">AM</b><div><h3>Arjun Mehta</h3><p>' +
      (assigned
        ? "On delivery"
        : s === "READY"
          ? "Available"
          : done
            ? "Available"
            : "Rider account") +
      '</p></div></div><div class="capacity"><i class="' +
      (assigned ? "busy" : "") +
      '"></i><i></i><span>' +
      (assigned ? "1" : "0") +
      ' / 2 slots used</span></div><div class="focus"><h3>' +
      title +
      "</h3><p>" +
      desc +
      "</p></div>",
  );
  html("rideActions", actions);
  countdown();
}
function countdown() {
  if (offer && Date.parse(offer.expires_at) <= Date.now()) {
    offer = null;
    log("Offer window", "Expired · waiting for a new offer", "Timeout");
    render();
    return;
  }
  if ($("expiry") && offer)
    $("expiry").textContent =
      Math.max(
        0,
        Math.ceil((Date.parse(offer.expires_at) - Date.now()) / 1000),
      ) + "s";
}
setInterval(countdown, 300);
function snapshot(o, source = "SSE") {
  if (!session || session.id !== o.id) return;
  const old = session.order;
  if (old && Date.parse(o.changed) < Date.parse(old.changed)) return;
  if (
    old &&
    o.status === old.status &&
    old.rider_location?.seen &&
    o.rider_location?.seen &&
    Date.parse(o.rider_location.seen) < Date.parse(old.rider_location.seen)
  )
    return;
  if (old && old.status !== o.status) $("reply").textContent = "";
  session.order = o;
  if (o.rider_id) offer = null;
  const key = [
    o.status,
    o.paid,
    o.rider_id,
    o.rider_location?.seen,
    o.eta_seconds,
  ].join("/");
  if (session.key === key && $("stream").textContent.includes("Live SSE"))
    return;
  if (session.key !== key) {
    session.key = key;
    log(
      source === "SSE" ? "GET /orders/:id/track" : "GET /orders/:id",
      o.status + (o.rider_location ? " · ETA " + o.eta_seconds + "s" : ""),
      source,
    );
    if (closed(o)) {
      metrics();
      setTimeout(metrics, 11000);
    }
  }
  save();
  render();
}
let lastEvent = 0,
  refreshing = false;
async function refreshOrder() {
  if (refreshing || !session || closed(session.order)) return;
  refreshing = true;
  try {
    snapshot(await call(ordersPath(), session.buyer), 200);
  } catch (e) {
    error(e.message);
  } finally {
    refreshing = false;
  }
}
setInterval(() => {
  if (session && Date.now() - lastEvent > 3500 && !closed(session.order))
    refreshOrder();
}, 4000);
async function watch() {
  controller?.abort();
  controller = new AbortController();
  const signal = controller.signal;
  while (!signal.aborted && session && !closed(session.order)) {
    const connection = new AbortController();
    let timeout;
    const arm = () => {
      clearTimeout(timeout);
      timeout = setTimeout(() => connection.abort(), 4500);
    };
    arm();
    try {
      const r = await fetch(api + ordersPath() + "/track", {
        headers: auth(session.buyer),
        signal: AbortSignal.any([signal, connection.signal]),
      });
      if (!r.ok) throw Error();
      streaming = true;
      let buffer = "";
      for await (const part of r.body.pipeThrough(new TextDecoderStream())) {
        const lines = (buffer + part).split("\n");
        buffer = lines.pop();
        for (const line of lines)
          if (line.startsWith("data: ")) {
            const o = JSON.parse(line.slice(6));
            arm();
            lastEvent = Date.now();
            snapshot(o);
            if (closed(o)) return;
          }
      }
    } catch {
      if (signal.aborted) return;
    } finally {
      clearTimeout(timeout);
    }
    streaming = false;
    render();
    await new Promise((r) => setTimeout(r, 1800));
  }
}
async function ping(i) {
  const { near, rider } = session;
  const point = {
    lat: near.lat + (0.009 * i) / 8,
    lng: near.lng + (0.016 * i) / 8,
  };
  await call(
    riderPath() + "/location",
    rider,
    point,
    "GPS · " + point.lat.toFixed(5) + ", " + point.lng.toFixed(5),
  );
  session.last = Date.now();
  session.step = i;
  save();
}
async function poll() {
  const o = session?.order;
  if (
    !o ||
    polling ||
    busy ||
    closed(o) ||
    !["READY", "PICKED_UP"].includes(o.status)
  )
    return;
  polling = true;
  try {
    if (Date.now() - (session.last || 0) > 5000 && !moving)
      await ping(session.step || 0);
    if (!o.rider_id) {
      const f = (
        await call(riderPath() + "/offers", session.rider)
      ).offers.find((f) => f.order_id === session.id);
      if (f?.offer_id !== offer?.offer_id && !session.order.rider_id) {
        offer = f;
        if (f) error("");
        log(
          "GET /riders/:id/offers",
          offer
            ? "Offer " + short(f.offer_id) + " · 30s window"
            : "Offer expired · waiting for reassignment",
          200,
        );
        render();
      }
    }
  } catch (e) {
    error(e.message);
  } finally {
    polling = false;
  }
}
setInterval(poll, 1500);
async function perform(a) {
  if (a === "buy") {
    const r = await fetch("/.netlify/functions/delivery", {
      method: "POST",
      headers: { "X-Delivery": "checkout" },
    });
    if (!r.ok) throw Error("Checkout failed. Please retry shortly.");
    session = { ...(await r.json()), created: Date.now(), step: 0 };
    log("POST /orders", "Created " + short(session.id) + " · ₹349", "Created");
    log("POST /payments/webhook", "Signed payment verified", "Paid");
    log("POST /payments/webhook", "Repeated payment event", session.replay);
    session.order = await call(
      ordersPath(),
      session.buyer,
      undefined,
      "Customer read · " + short(session.id),
    );
    save();
    watch();
    return;
  }
  if (a === "new") {
    controller?.abort();
    sessionStorage.removeItem(storage);
    session = null;
    events = [];
    streaming = false;
    offer = null;
    $("reply").textContent = "";
    renderLog();
    return;
  }
  const { shop, buyer, rider } = session;
  if (a === "claim") {
    const path = riderPath() + "/offers/" + offer.offer_id + "/accept";
    const results = await Promise.allSettled(
      [1, 2].map(() =>
        call(path, rider, {}, "Offer accepted · " + short(rider.id)),
      ),
    );
    if (!results.some((x) => x.status === "fulfilled")) {
      await refreshOrder();
      if (!session.order.rider_id)
        throw Error("Offer unavailable. Waiting for the next offer.");
    }
  } else if (a === "move") {
    moving = true;
    render();
    try {
      while (session.step < 8) {
        await new Promise((r) => setTimeout(r, 3500));
        await ping(session.step + 1);
        render();
      }
    } finally {
      moving = false;
    }
    return;
  } else {
    const status = {
      cancel: "CANCELLED",
      accept: "ACCEPTED",
      ready: "READY",
      pickup: "PICKED_UP",
      deliver: "DELIVERED",
    }[a];
    if (a === "ready") await ping(0);
    await call(
      ordersPath() + "/status",
      a === "cancel" ? buyer : ["pickup", "deliver"].includes(a) ? rider : shop,
      { status },
      status + " · " + short(session.id),
    );
  }
  // The customer card is driven by the authenticated stream. Recover from a dropped connection.
  await refreshOrder();
}
document.addEventListener("click", async (e) => {
  const a = e.target.closest("[data-do]")?.dataset.do;
  if (!a || busy) return;
  busy = true;
  error("");
  render();
  try {
    await perform(a);
  } catch (e) {
    error(e.message);
    await refreshOrder();
  } finally {
    busy = false;
    render();
    poll();
  }
});
for (const id of ["where", "why"])
  $(id).onclick = async () => {
    const current = session;
    $("reply").textContent = "Reading order…";
    try {
      const data = await call(
        "support/ask",
        session.buyer,
        { order_id: session.id, question: $(id).textContent },
        "Order support · " + short(session.id),
      );
      if (current === session)
        $("reply").textContent = data.answer
          .replace(session.id, short(session.id))
          .replace(/(-?\d{1,3}\.\d{5})\d+/g, "$1")
          .replace(/(\d{2}:\d{2}:\d{2})\.\d+\+00:00/, "$1 UTC");
    } catch {
      $("reply").textContent = "Support unavailable. Please retry.";
    }
  };
async function health() {
  try {
    const r = await fetch(window.API + "/health");
    if (!r.ok) throw Error();
    html("health", '<b class="dot"></b>API online');
    log("GET /health", "Connected to PostgreSQL", r.status);
  } catch {
    $("health").textContent = "API unavailable";
  }
}
health();
metrics();
renderLog();
render();
if (session && !closed(session.order)) watch();
