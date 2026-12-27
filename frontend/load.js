const $ = (id) => document.getElementById(id),
  url = "/.netlify/functions/load";
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
let run,
  frame,
  initial = false,
  selected = 0,
  timer,
  blob,
  playing = false,
  manual = false;
const km = (m) => (m / 1000).toFixed(2) + " km";
const colors = ["#11cdad", "#ffc446", "#ff5846"];
const busy = (flag) => {
  for (const id of ["small", "large"]) $(id).disabled = flag;
};
const summary = (r, f, routes) => {
  const stats = {
    Delivered: f ? f.delivered + " / " + r.total : "—",
    Assigned: f?.assigned ?? "—",
    "Shared routes": f ? routes.filter((a) => a.decision.plan).length : "—",
    "Peak load": f
      ? (routes.length
          ? Math.max(...routes.map((a) => a.stops.length / 2))
          : 0) + " / 2"
      : "—",
    Duplicates: r?.duplicates ?? "—",
    "Orders / sec": f ? (f.delivered / (f.elapsed || 1)).toFixed(1) : "—",
  };
  $("stats").innerHTML = Object.entries(stats)
    .map(([name, v]) => "<div><span>" + name + "</span><b>" + v + "</b></div>")
    .join("");
  $("progress").style.width = (f ? (100 * f.delivered) / r.total : 0) + "%";
};
const motion = (path, duration, color) =>
  reduce
    ? ""
    : `<circle r="5" fill="${color}" stroke="white" stroke-width="2"><animateMotion dur="${duration}s" path="${path}" repeatCount="indefinite"/></circle>`;
function heat(r, f, routes) {
  const zones = r?.zones || [
    ["Northwest"],
    ["Northeast"],
    ["Southwest"],
    ["Southeast"],
  ];
  $("map").innerHTML = zones
    .map(([label, x, y], i) => {
      const pressure = (initial ? r.initial : f?.zones)?.[i];
      const level = pressure
        ? pressure.demand > pressure.supply
          ? 2
          : pressure.demand >= pressure.supply * 0.7 && pressure.demand
            ? 1
            : 0
        : 0;
      const local = routes.filter(
        (a) => a.stops[0][1] == i && a.wave === (initial ? 1 : f?.wave),
      );
      const project = ([lat, lng]) => [
        82 + (lng - y) * 12100,
        108 - (lat - x) * 6500,
      ];
      return `<div class="zone" style="--hue:${pressure ? colors[level] : "#4278ab"}"><b>${label}</b><strong>${pressure ? pressure.demand + " / " + pressure.supply : "—"}</strong>
 <svg viewBox="0 0 280 138" aria-hidden="true">${local
   .map(({ path }, j) => {
     const d = "M" + path.map(project).join(" L");
     return `<path d="${d}" stroke="#fff" opacity=".24" stroke-width="1.2" fill="none"/>${j < 7 ? motion(d, 2.5 + j * 0.43, "#fff") : ""}`;
   })
   .join(
     "",
   )}<circle cx="82" cy="108" r="5" stroke="white" stroke-width="2" fill="#293e52"/></svg></div>`;
    })
    .join("");
  $("toggle").textContent = initial
    ? "Initial demand · show current"
    : "Current demand · show initial";
}
function detail() {
  const item = run?.report?.routes?.[selected];
  if (!item || !frame || item.wave > frame.wave) {
    $("detail").innerHTML =
      '<div class="routeMap"></div><p style="margin-top:20px">Start a run to inspect rider selection, pickup sequence and delivery distances.</p>';
    return;
  }
  const { rider, path, stops, decision: d } = item,
    p = d.plan;
  const xs = path.map((pt) => pt[1]),
    ys = path.map((pt) => pt[0]);
  function fit(arr, v) {
    return (v - Math.min(...arr)) / (Math.max(...arr) - Math.min(...arr) || 1);
  }
  const dots = path.map(([lat, lng], j) => [
    36 + 360 * fit(xs, lng),
    110 - 81 * fit(ys, lat),
  ]);
  const line = "M" + dots.join(" L");
  $("detail").innerHTML =
    `<div class="routeMap"><svg viewBox="0 0 432 134" aria-label="Optimized stop sequence">
 <path d="${line}" fill="none" stroke="white" stroke-width="9" stroke-linejoin="round"/>
 <path d="${line}" fill="none" stroke="#2965d6" stroke-width="4" stroke-linejoin="round"/>
 ${dots.map(([x, y], j) => `<circle cx="${x}" cy="${y}" r="9" fill="${!j ? "#182b43" : j <= stops.length / 2 ? "#2658ad" : "#098260"}" stroke="#fff" stroke-width="2"/><text x="${x}" y="${y + 3}" text-anchor="middle" fill="white" font-size="9">${j || "R"}</text>`).join("")}${motion(line, 5, "#fa532c")}</svg></div>
 <div id="stops">${stops.map((s, i) => `<span class="${s[0] === "K" ? "" : "drop"}">${i + 1} · ${s[0] === "K" ? "Pick" : "Drop"} ${s}</span>`).join(" → ")}</div>
 <div class="figures"><span>Route<b>${km(p?.total_m ?? item.distance)}</b></span><span>Distance saved<b>${km(p?.saved_m || 0)}</b></span><span>Search radius<b>${d.radius_m / 1000} km</b></span><span>Score<b>${d.score_m} m</b></span></div>
 <p><b>${d.surge ? "Surge" : "Standard"}</b> · ${d.demand} waiting / ${d.supply} eligible at offer time. ${rider} was ${d.distance_m} m from pickup. ${p ? "Shared route with " + p.detour_m + " m maximum detour." : "Closest eligible solo rider."} Lower scores win.</p>`;
}
function draw(index) {
  const r = run?.report?.history ? run.report : null;
  const f = r?.history[index];
  frame = f;
  const routes = r?.routes.filter((a) => a.wave <= f.wave) || [];
  summary(r, f, routes);
  heat(r, f, routes);
  $("toggle").disabled = !f;
  if (!manual || selected >= routes.length)
    selected = Math.max(
      0,
      routes.findIndex((a) => a.wave === f.wave && a.decision.plan),
    );
  $("route").innerHTML = routes.length
    ? routes
        .map(
          (a, i) =>
            `<option value="${i}">${a.rider} · Wave ${a.wave} · ${a.stops.length / 2} orders</option>`,
        )
        .join("")
    : "<option>No routes yet</option>";
  $("route").value = String(selected);
  detail();
  if (!f) {
    $("trend").innerHTML =
      "<p>Delivery counts will appear when the worker starts.</p>";
    $("elapsed").textContent = "";
    $("rate").textContent = "";
    return;
  }
  $("state").textContent =
    (playing ? "Replay · " : "") + f.phase + " · " + r.total + " orders";
  $("elapsed").textContent =
    f.elapsed.toFixed(1) +
    " s  ·  Wave " +
    f.wave +
    "  ·  Run " +
    run.id.slice(0, 8);
  const data = r.history.slice(0, index + 1);
  const line = data.map(({ elapsed, delivered }) => [
    (elapsed / (f.elapsed || 1)) * 998,
    78 - (delivered / r.total) * 74,
  ]);
  $("trend").innerHTML =
    `<svg viewBox="0 0 1000 82" preserveAspectRatio="none"><path d="M0 4H1000 M0 41H1000 M0 78H1000" stroke="#dbe2e8" stroke-dasharray="5 3"/><polygon points="0,78 ${line.join(" ")} 998,78" fill="#0baf8521"/><polyline points="${line.join(" ")}" stroke="#0b956d" fill="none" stroke-width="3" vector-effect="non-scaling-stroke"/></svg><div><span>0 s</span><span>${f.elapsed.toFixed(1)} s</span></div>`;
  $("rate").textContent =
    f.delivered + " delivered · " + (f.assigned - f.delivered) + " in flight";
}
function update(value) {
  run = value;
  const done = value.state === "complete",
    pending = ["queued", "running"].includes(value.state);
  busy(pending);
  $("replay").disabled = !done;
  $("download").hidden = !done;
  if (done) {
    if (blob) URL.revokeObjectURL(blob);
    blob = URL.createObjectURL(
      new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
    );
    $("download").href = blob;
    $("download").download = "tomato-" + value.id + ".json";
    initial = true;
  }
  draw((run.report?.history?.length || 0) - 1);
  if (!frame || value.state === "failed")
    $("state").textContent =
      value.state === "failed"
        ? "Run interrupted · try again"
        : pending
          ? "Starting worker…"
          : "Ready to run";
  if (pending) timer = setTimeout(() => refresh(value.id), 1250);
}
async function request(path, options) {
  const res = await fetch(path, {
    ...options,
    cache: "no-store",
    signal: AbortSignal.timeout(18000),
  });
  const json = await res.json();
  if (!res.ok) throw Error(json.error || "Run unavailable");
  return json;
}
async function refresh(id = "", retry = 0) {
  try {
    update(await request(url + (id ? "?id=" + encodeURIComponent(id) : "")));
  } catch {
    if (retry < 2) {
      timer = setTimeout(() => refresh(id, retry + 1), 2000);
      return;
    }
    $("state").textContent = "Connection lost · refresh to reconnect";
    busy(false);
  }
}
async function start(total) {
  clearTimeout(timer);
  manual = false;
  initial = false;
  playing = false;
  $("replay").textContent = "↻ Replay";
  busy(true);
  $("replay").disabled = true;
  $("download").hidden = true;
  $("toggle").disabled = true;
  $("state").textContent = "Starting " + total + " orders…";
  try {
    const value = await request(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Delivery": "load" },
      body: JSON.stringify({ total }),
    });
    await refresh(value.id);
  } catch (e) {
    $("download").hidden = run?.state !== "complete";
    $("toggle").disabled = !frame;
    $("state").textContent = e.message;
    busy(false);
    $("replay").disabled = run?.state !== "complete";
  }
}
$("small").onclick = () => start(200);
$("large").onclick = () => start(300);
$("route").onchange = (e) => {
  manual = true;
  selected = Number(e.target.value);
  detail();
};
$("toggle").onclick = () => {
  initial = !initial;
  draw(run.report.history.indexOf(frame));
};
$("replay").onclick = () => {
  clearTimeout(timer);
  playing = !playing;
  manual = false;
  initial = false;
  let i = playing ? 0 : run.report.history.length - 1;
  function tick() {
    if (i === run.report.history.length - 1) {
      playing = false;
      initial = true;
    }
    $("replay").textContent = playing ? "Stop replay" : "↻ Replay";
    draw(i++);
    if (playing) timer = setTimeout(tick, 1550);
  }
  tick();
};
busy(true);
draw(-1);
refresh();
