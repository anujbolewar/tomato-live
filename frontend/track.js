const $ = (id) => document.getElementById(id),
  steps = ["PLACED", "ACCEPTED", "READY", "PICKED_UP", "DELIVERED"];
const buttons = document.querySelectorAll("footer button");
$("docs").href = window.API + "/docs";
let controller;
function render(o) {
  $("badge").textContent =
    steps.at(-1) === o.status || o.status === "CANCELLED" ? "Closed" : "Live";
  $("state").textContent = o.status.replaceAll("_", " ");
  $("info").textContent = "Updated " + new Date().toLocaleTimeString();
  $("eta").textContent =
    o.eta_seconds == null ? "—" : Math.ceil(o.eta_seconds / 60) + " min";
  document.querySelector("ol").replaceChildren(
    ...steps.map((s, i) => {
      const li = document.createElement("li");
      li.textContent = s[0] + s.slice(1).toLowerCase().replace("_", " ");
      if (i <= steps.indexOf(o.status)) li.className = "done";
      return li;
    }),
  );
  const p = o.rider_location,
    d = o.delivery_location;
  $("plot").setAttribute("visibility", p ? "visible" : "hidden");
  $("coords").textContent = p
    ? (p.online ? "Rider" : "Offline · Last seen") +
      " · " +
      p.lat.toFixed(5) +
      ", " +
      p.lng.toFixed(5) +
      " · Relative position, north up"
    : "No active rider position";
  if (!p) return;
  const dx = (p.lng - d.lng) * Math.cos((d.lat * Math.PI) / 180),
    dy = d.lat - p.lat,
    k = Math.max(0.01, Math.abs(dx) / 2, Math.abs(dy));
  const x = 200 + (dx * 70) / k,
    y = 85 + (dy * 70) / k;
  $("pin").setAttribute("cx", x);
  $("pin").setAttribute("cy", y);
  $("line").setAttribute("d", "M200 85L" + x + " " + y);
}
document.querySelector("form").onsubmit = async (e) => {
  e.preventDefault();
  controller?.abort();
  controller = new AbortController();
  const { signal } = controller,
    headers = { Authorization: "Bearer " + $("token").value.trim() },
    order_id = $("oid").value.trim();
  $("answer").textContent = "";
  buttons.forEach((b) => {
    b.disabled = true;
    b.onclick = async () => {
      try {
        const r = await fetch(window.API + "/api/support/ask", {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({ order_id, question: b.textContent }),
          signal,
        });
        const data = await r.json();
        $("answer").textContent = data.answer || data.error.message;
      } catch {
        if (!signal.aborted) $("answer").textContent = "Support unavailable";
      }
    };
  });
  while (!signal.aborted) {
    $("badge").textContent = "Connecting";
    try {
      const r = await fetch(
        window.API + "/api/orders/" + encodeURIComponent(order_id) + "/track",
        { headers, signal },
      );
      if (!r.ok) {
        $("badge").textContent = "Disconnected";
        $("info").textContent = (await r.json()).error.message;
        return;
      }
      let buffer = "";
      for await (const chunk of r.body.pipeThrough(new TextDecoderStream())) {
        buffer += chunk;
        const lines = buffer.split("\n");
        buffer = lines.pop();
        for (const line of lines)
          if (line.startsWith("data: ")) {
            render(JSON.parse(line.slice(6)));
            buttons.forEach((b) => (b.disabled = false));
            if ($("badge").textContent === "Closed") return;
          }
      }
    } catch {
      if (signal.aborted) return;
    }
    $("badge").textContent = "Reconnecting";
    await new Promise((r) => setTimeout(r, 2000));
  }
};

if (location.hash === "#demo") {
  const session = JSON.parse(sessionStorage.getItem("tomato:ride") || "null");
  if (session) {
    $("oid").value = session.id;
    $("token").value = session.token;
    document.querySelector("form").requestSubmit();
  }
}
