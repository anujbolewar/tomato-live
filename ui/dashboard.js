import { icon } from "./icons";
import { city, routes } from "./map";
import { setupDemo } from "./demo";
const $ = (id) => document.getElementById(id);
const html = (id, s) => {
  $(id).innerHTML = s;
};
const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
const names = [
  "Arjun Mehta",
  "Priya Rao",
  "Kabir Shah",
  "Nisha Roy",
  "Ravi Kumar",
  "Dev Nair",
  "Sara Khan",
  "Ishan Das",
];
const shops = [
  "Pizza Palace",
  "Burger House",
  "Sushi Station",
  "Biryani Co.",
  "Taco Town",
  "Green Bowl",
  "Dosa Corner",
  "Bean Street",
  "Noodle Bar",
  "Cake Club",
];
const destinations = [
  "Indiranagar",
  "Shivaji Nagar",
  "Koramangala",
  "Domlur",
  "Ulsoor",
  "Austin Town",
  "Richmond Town",
  "Indiranagar",
];
const food = ["🍕", "🍔", "🍣", "🍛", "🌮", "🥗", "🥞", "☕", "🍜", "🧁"];
const palette = [
  ["#df402b", "#fff0eb"],
  ["#206ad9", "#eaf2ff"],
  ["#8550d4", "#f3ecff"],
  ["#098559", "#e5f8ef"],
  ["#ad6700", "#fff4db"],
];
const tone = (i) =>
  'style="--tone:' + palette[i][0] + ";--tint:" + palette[i][1] + '"';
const graph = [
  [9, 12, 11, 17, 14, 21, 17, 19, 29, 23, 26, 24, 32],
  [9, 13, 11, 18, 20, 15, 22, 18, 23, 29, 26, 30, 32],
  [24, 26, 19, 23, 17, 20, 12, 19, 11, 16, 14, 8, 11],
  [7, 12, 8, 10, 17, 13, 19, 18, 27, 21, 27, 26, 32],
];
function spark(i) {
  const d = graph[i]
    .map((v, j) => (j ? "L" : "M") + (j * 8 + 2) + " " + (36 - v))
    .join(" ");
  return (
    '<svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="g' +
    i +
    '" x2="0" y2="1"><stop stop-color="var(--tone)" stop-opacity=".23"/><stop offset="1" stop-color="var(--tone)" stop-opacity="0"/></linearGradient></defs><path d="' +
    d +
    ' L98 40H2Z" fill="url(#g' +
    i +
    ')"/><path d="' +
    d +
    '" fill="none" stroke="var(--tone)" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  );
}
const initial = [0.52, 0.13, 0.29, 0.51, 0.78, 0.1, 0.27, 0.18];
const orders = shops.map((shop, i) => ({
  id: 4829 - i,
  shop,
  i,
  duration: 65 + i * 7,
  seconds: initial[i] ? (65 + i * 7) * initial[i] : -30,
  route: i < 8 ? i : null,
}));
orders.splice(2, 0, orders.splice(8, 1)[0]);
orders.splice(5, 0, orders.pop());
orders[3].seconds = -13;
let delivered = 126,
  selected = orders[0],
  running = !matchMedia("(prefers-reduced-motion: reduce)").matches,
  filter = "All",
  zoom = 1,
  view = "overview",
  query = "",
  serial = 4830,
  elapsed = 0;
const history = [];
const feed = [
  ["Motorbike", "Arjun Mehta picked up #4829 at Pizza Palace", 0],
  ["ChefHat", "Cake Club started preparing #4820", -14],
  ["CircleCheck", "Order #4819 was delivered", -32],
];
const progress = (o) => Math.min(1, Math.max(0, o.seconds / o.duration));
const status = (o) =>
  o.done
    ? "Delivered"
    : o.route === null
      ? "Preparing"
      : o.seconds < 0
        ? "Ready"
        : "On the way";
const chip = (o) =>
  '<span class="chip" ' +
  tone(o.done ? 3 : o.route === null ? 4 : o.seconds < 0 ? 1 : 3) +
  ">" +
  status(o) +
  "</span>";
const eta = (o) => Math.max(1, Math.ceil((o.duration - o.seconds) / 6));
const rider = (o) => (o.route === null ? "Awaiting rider" : names[o.route]);
const avatar = (o) =>
  '<span class="avatar">' +
  rider(o)
    .split(" ")
    .map((s) => s[0])
    .join("") +
  "</span>";
const item = (o, full = false) =>
  '<button class="item ' +
  (selected === o ? "selected" : "") +
  '" data-order="' +
  o.id +
  '"><span class="food" ' +
  tone([0, 4, 1, 2, 4, 3, 0, 4, 1, 2][o.i]) +
  ">" +
  food[o.i] +
  "</span><span><b>" +
  o.shop +
  "</b><p>#" +
  o.id +
  "</p></span><span>" +
  chip(o) +
  "<p>" +
  (o.done ? "Completed" : eta(o) + " min") +
  "</p></span>" +
  (full
    ? "<span>" +
      rider(o) +
      "<p>" +
      (destinations[o.route] || "Kitchen") +
      "</p></span>"
    : "") +
  "</button>";
function cards() {
  let avg = Math.round(orders.reduce((s, o) => s + eta(o), 0) / orders.length);
  const data = [
    ["ShoppingBag", "Active orders", orders.length, "<b>2</b> preparing"],
    ["Motorbike", "Riders online", 8, "<b>8</b> assigned"],
    [
      "Timer",
      "Average ETA",
      avg + "<small> min</small>",
      "Across active orders",
    ],
    ["PackageCheck", "Delivered", delivered, "Today in simulation"],
  ];
  if (!$("cards").children.length)
    html(
      "cards",
      data
        .map(
          ([ic, label, v, caption], i) =>
            '<article class="stat" ' +
            tone(i) +
            '><div class="label"><span class="tile">' +
            icon(ic) +
            "</span>" +
            label +
            '</div><div class="metric"><span id="metric' +
            i +
            '">' +
            v +
            "</span>" +
            spark(i) +
            "</div><p>" +
            caption +
            "</p></article>",
        )
        .join(""),
    );
  else data.forEach((a, i) => html("metric" + i, a[2]));
  $("badge").textContent = orders.length;
}
function event(iconName, desc) {
  feed.unshift([iconName, desc, elapsed]);
  feed.length = Math.min(8, feed.length);
}
function update() {
  cards();
  html(
    "feed",
    feed
      .slice(0, 4)
      .map(
        ([ic, msg, t]) =>
          '<div class="row"><span class="tile" ' +
          tone(ic === "CircleCheck" ? 3 : 1) +
          ">" +
          icon(ic) +
          "</span><div>" +
          msg +
          "</div><p>" +
          Math.floor(elapsed - t) +
          "s ago</p></div>",
      )
      .join(""),
  );
  const list = orders.filter((o) => filter === "All" || status(o) === filter);
  if (list.indexOf(selected) >= 6)
    list.unshift(...list.splice(list.indexOf(selected), 1));
  html(
    "queue",
    list
      .slice(0, 6)
      .map((o) => item(o))
      .join("") || '<div class="empty">No matching orders</div>',
  );
  html(
    "selection",
    avatar(selected) +
      "<div><b>" +
      rider(selected) +
      "</b><p>#" +
      selected.id +
      " · " +
      selected.shop +
      "</p></div><div><b>" +
      eta(selected) +
      ' min</b><p>Est. arrival</p></div><button aria-label="Selected order details" data-detail="' +
      selected.id +
      '">' +
      icon("ChevronRight") +
      "</button>",
  );
  if (view === "orders" || view === "riders") directory();
}
function pin(x, y) {
  return "left:" + x / 8 + "%;top:" + y / 4.5 + "%";
}
const paths = [];
function map() {
  html(
    "city",
    city() +
      routes
        .map(
          (_, i) =>
            '<button id="r' +
            i +
            '" class="marker" aria-label="' +
            names[i] +
            '" data-rider="' +
            i +
            '">' +
            icon("Motorbike") +
            "</button>",
        )
        .join("") +
      '<span id="start" class="marker pin">' +
      icon("Store") +
      '</span><span id="end" class="marker pin end">' +
      icon("House") +
      "</span>",
  );
  routes.forEach((_, i) => {
    const p = $("path" + i);
    paths.push([p, p.getTotalLength()]);
  });
  select(selected);
}
function select(o) {
  selected = o;
  const i = o.route;
  for (const id of ["halo", "line", "trail"])
    $(id).setAttribute("d", routes[i] || "");
  for (const id of ["start", "end"]) {
    $(id).hidden = i === null;
    if (i === null) {
      $(id).style.display = "none";
      continue;
    }
    const [path, len] = paths[i],
      p = path.getPointAtLength(id === "start" ? 0 : len);
    $(id).style.cssText = pin(p.x, p.y);
  }
  routes.forEach((_, j) => $("r" + j).classList.toggle("active", j === i));
  applyZoom();
  draw();
  update();
}
function applyZoom() {
  const i = selected.route;
  let pos = { x: 400, y: 225 };
  if (i !== null) {
    let [p, len] = paths[i];
    pos = p.getPointAtLength(progress(selected) * len);
  }
  $("city").style.transformOrigin = pos.x / 8 + "% " + pos.y / 4.5 + "%";
  $("city").style.transform = "scale(" + zoom + ")";
}
function finish(o) {
  const r = o.route;
  delivered++;
  history.unshift({ ...o, done: true });
  history.splice(30);
  event(
    "CircleCheck",
    rider(o) + " delivered #" + o.id + " in " + destinations[r],
  );
  orders.splice(orders.indexOf(o), 1);
  const next = orders.find((a) => a.route === null);
  next.route = r;
  next.seconds = -5;
  orders.push({
    id: serial++,
    i: o.i,
    shop: o.shop,
    seconds: -30,
    duration: o.duration,
    route: null,
  });
  if (o === selected || selected === next) select(next);
}
function draw() {
  orders.forEach((o) => {
    if (o.route === null) return;
    const [p, len] = paths[o.route],
      pt = p.getPointAtLength(len * progress(o));
    const marker = $("r" + o.route);
    if (o === selected && o.seconds < 0) pt.x += 55;
    marker.style.cssText = pin(pt.x, pt.y);
    marker.dataset.eta = "#" + o.id + " · " + eta(o) + " min";
  });
}
let last = performance.now(),
  tick = 0;
function animate(now) {
  const delta = Math.max(0, Math.min(0.2, (now - last) / 1000));
  last = now;
  if (running) {
    elapsed += delta;
    for (const o of [...orders]) {
      if (o.route === null) continue;
      const old = o.seconds;
      o.seconds += delta;
      if (old < 0 && o.seconds >= 0)
        event("Motorbike", rider(o) + " picked up #" + o.id + " at " + o.shop);
      if (o.seconds >= o.duration) finish(o);
    }
    if (view === "overview") draw();
    if (elapsed >= tick) {
      update();
      tick = Math.floor(elapsed) + 1;
    }
  }
  requestAnimationFrame(animate);
}
function pause() {
  html(
    "pause",
    icon(running ? "Pause" : "Play") + (running ? "Pause" : "Resume"),
  );
  $("stage").classList.toggle("paused", !running);
  document.querySelector(".sim").innerHTML =
    '<b class="dot"></b>' + (running ? "Simulation" : "Paused");
}
function tabs() {
  html(
    "tabs",
    ["All", "On the way", "Preparing", "Ready"]
      .map(
        (t) =>
          '<button class="' +
          (t === filter ? "on" : "") +
          '" data-filter="' +
          t +
          '">' +
          t +
          "</button>",
      )
      .join(""),
  );
}
function directory() {
  let riders = view === "riders";
  const list = (
    riders
      ? orders.filter((o) => o.route !== null).sort((a, b) => a.route - b.route)
      : orders.concat(history)
  ).filter((o) =>
    (rider(o) + o.shop + "#" + o.id).toLowerCase().includes(query),
  );
  html(
    "results",
    list
      .map((o) =>
        riders
          ? '<button class="item" data-detail="' +
            o.id +
            '">' +
            avatar(o) +
            "<span><b>" +
            rider(o) +
            "</b><p>1 of 2 slots used</p></span><span>" +
            chip(o) +
            "</span><span>#" +
            o.id +
            " · " +
            o.shop +
            "</span></button>"
          : item(o, true),
      )
      .join("") || '<p class="empty">No matches in this simulation</p>',
  );
}
async function analytics() {
  html(
    "page",
    '<div class="row"><div><h3>Public API · Evaluation database</h3><p>All-time test data, including automated runs. Counts refresh on request.</p></div><button data-action="refresh">' +
      icon("RefreshCw") +
      ' Refresh</button></div><div class="grid" id="totals"></div><section class="panel"><div class="bar"><h2>Hosted load test</h2><span class="muted">27 Dec 2026</span></div><div class="row">300 orders · 100 riders <b>39.78 s</b></div><div class="row">Peak orders per rider<b>2 / 2</b></div><div class="row">Duplicate acceptance wins<b>0</b></div><div class="row"><a class="link" href="https://github.com/anujbolewar/tomato-live/blob/main/simulate.py" target="_blank" rel="noopener">Review simulator ↗</a></div></section>',
  );
  const el = $("totals");
  el.textContent = "Reading totals…";
  try {
    const res = await fetch("/.netlify/functions/metrics", {
      cache: "no-store",
    });
    if (!res.ok) throw Error();
    const data = await res.json();
    el.innerHTML = Object.entries({
      orders: "Total orders",
      delivered: "Delivered",
      active: "Active orders",
      online: "Online riders",
      queued: "Dispatch jobs",
      expired: "Expired offers",
      duplicates: "Double assignments",
    })
      .map(
        ([k, label]) =>
          '<div class="stat"><p>' +
          label +
          '</p><div class="big">' +
          Number(data[k]) +
          "</div></div>",
      )
      .join("");
  } catch {
    el.textContent = "Service totals unavailable. Retry shortly.";
  }
}
function navigate() {
  const pages = {
    overview: "Dispatch overview",
    orders: "Orders",
    riders: "Riders",
    analytics: "Analytics",
  };
  view = Object.hasOwn(pages, location.hash.slice(1))
    ? location.hash.slice(1)
    : "overview";
  $("title").textContent = pages[view];
  $("overview").hidden = view !== "overview";
  $("page").hidden = view === "overview";
  document
    .querySelectorAll("nav a")
    .forEach((a) => a.classList.toggle("active", a.hash === "#" + view));
  $("pause").hidden = view === "analytics";
  if (view === "analytics") analytics();
  else if (view !== "overview") {
    query = "";
    html(
      "page",
      '<p style="margin-bottom:14px">Fleet simulation · ' +
        (view === "orders"
          ? "Active orders and recent deliveries"
          : "Online riders and current assignments") +
        '</p><input id="search" placeholder="Search by order, rider or restaurant" aria-label="Search"><div id="results" class="panel"></div>',
    );
    $("search").oninput = (e) => {
      query = e.target.value.trim().toLowerCase();
      directory();
    };
    directory();
  } else {
    draw();
    update();
  }
  window.scrollTo(0, 0);
}
const dialog = document.querySelector("dialog");
function open(title, body) {
  $("heading").textContent = title;
  html("body", body);
  if (!dialog.open) dialog.showModal();
}
function details(o) {
  open(
    "Order #" + o.id,
    '<p>Simulation snapshot</p><div class="row"><h3>' +
      food[o.i] +
      " " +
      o.shop +
      "</h3>" +
      chip(o) +
      '</div><div class="row">Rider<b>' +
      rider(o) +
      '</b></div><div class="row">Destination<b>' +
      (destinations[o.route] || "Pending assignment") +
      "</b></div>" +
      (o.done
        ? ""
        : '<div class="row">Estimated arrival<b>' +
          eta(o) +
          ' min</b></div><button class="secondary" data-show="' +
          o.id +
          '">' +
          icon("MapPin") +
          " Show on map</button>"),
  );
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const a = b.dataset;
  if (a.view) location.hash = a.view;
  if (a.filter) {
    filter = a.filter;
    tabs();
    update();
  }
  if (a.rider) {
    select(orders.find((o) => o.route === Number(a.rider)));
    filter = "All";
    tabs();
    update();
    draw();
  }
  if (a.order || a.detail || a.show) {
    const o = orders
      .concat(history)
      .find((o) => o.id === Number(a.order || a.detail || a.show));
    if (!o) return;
    if (a.show) {
      dialog.close();
      location.hash = "overview";
      if (!o.done) select(o);
    } else if (a.detail || view !== "overview" || o === selected) details(o);
    else select(o);
  }
  if (a.action === "refresh") analytics();
  if (a.action === "full") {
    const full = document.querySelector(".map").classList.toggle("full");
    b.innerHTML = icon(full ? "Minimize2" : "Maximize2");
    b.setAttribute("aria-label", full ? "Shrink map" : "Expand map");
  }
  if (["in", "out", "center"].includes(a.action)) {
    zoom =
      a.action === "center"
        ? 1
        : Math.min(2.5, Math.max(1, zoom + (a.action === "in" ? 0.3 : -0.3)));
    applyZoom();
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !dialog.open && document.querySelector(".map.full"))
    document.querySelector('[data-action="full"]').click();
});
$("close").onclick = () => dialog.close();
dialog.onclick = (e) => {
  if (e.target === dialog) dialog.close();
};
$("pause").onclick = () => {
  running = !running;
  pause();
};
$("docs").href = window.API + "/docs";
document
  .querySelectorAll("[data-i]")
  .forEach((el) => (el.outerHTML = icon(el.dataset.i)));
function clock() {
  document.querySelector("time").textContent =
    new Date().toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      timeZone: "Asia/Kolkata",
    }) + " IST";
}
clock();
setInterval(clock, 1000);
async function health() {
  let ok = false;
  try {
    ok = (
      await fetch(window.API + "/health", {
        signal: AbortSignal.timeout(15000),
      })
    ).ok;
  } catch {}
  $("health").textContent = ok ? "API online" : "API unavailable";
  document.querySelector(".health .dot").style.background = ok
    ? "#14ae78"
    : "#d78213";
}
health();
map();
tabs();
pause();
navigate();
requestAnimationFrame(animate);
window.onhashchange = navigate;
setupDemo(open, icon, esc);
