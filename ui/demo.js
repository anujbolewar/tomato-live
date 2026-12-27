const $ = (id) => document.getElementById(id);
const storage = "tomato:ride";
export function setupDemo(open, icon, esc) {
  let session = JSON.parse(sessionStorage.getItem(storage) || "null"),
    controller;
  const dialog = document.querySelector("dialog");
  dialog.addEventListener("close", () => controller?.abort());
  async function start(fresh = false) {
    controller?.abort();
    controller = new AbortController();
    const { signal } = controller;
    open(
      "Live API demo",
      '<div id="progress"><h3>Connecting to Tomato Live…</h3><p>Creating a test delivery with a signed mock payment.</p><progress></progress></div>',
    );
    try {
      if (fresh || !session || Date.now() - session.started > 3600000) {
        const response = await fetch("/.netlify/functions/start-demo", {
          method: "POST",
          headers: { "X-Demo": "start" },
        });
        if (!response.ok)
          throw Error("Could not start delivery. Please retry shortly.");
        session = { ...(await response.json()), started: Date.now() };
        sessionStorage.setItem(storage, JSON.stringify(session));
      }
      if (signal.aborted) return;
      const { id, token, near } = session;
      const headers = { Authorization: "Bearer " + token };
      open(
        "Live API demo",
        '<div id="progress"><p>Loading order…</p></div><p>Test order · #' +
          esc(id.slice(0, 8)) +
          ' · ₹349</p><h3>Margherita pizza</h3><div class="row"><span id="connection">Connecting…</span><button id="copy">' +
          icon("Copy") +
          ' Copy ID</button></div><div id="timeline"></div><div class="row"><b>Order assistant</b><p>Live order data</p></div><button class="secondary" id="where">Where is my order?</button> <button class="secondary" id="why">Why is it late?</button><div id="reply" class="answer" aria-live="polite" hidden></div><div class="row"><a class="link" href="/track.html#demo" id="track">Customer view ↗</a><button class="primary" id="again" hidden>Run again</button></div>',
      );
      $("copy").onclick = async () => {
        try {
          await navigator.clipboard.writeText(id);
          $("copy").textContent = "Copied";
        } catch {
          $("copy").textContent = id;
        }
      };
      $("again").onclick = () => start(true);
      for (const key of ["where", "why"])
        $(key).onclick = async () => {
          const reply = $("reply");
          reply.hidden = false;
          reply.textContent = "Checking order…";
          try {
            const r = await fetch(window.API + "/api/support/ask", {
              method: "POST",
              signal,
              headers: { ...headers, "Content-Type": "application/json" },
              body: JSON.stringify({
                order_id: id,
                question: $(key).textContent,
              }),
            });
            if (!r.ok) throw Error();
            reply.textContent = (await r.json()).answer.replace(
              id,
              "#" + id.slice(0, 8),
            );
          } catch {
            reply.textContent = "Support unavailable. Try again later.";
          }
        };
      const stages = ["PLACED", "ACCEPTED", "READY", "PICKED_UP", "DELIVERED"];
      function render(o) {
        const done = ["DELIVERED", "CANCELLED"].includes(o.status);
        const rider = o.rider_location;
        const progress = done
          ? 1
          : rider
            ? Math.min(1, Math.max(0, (rider.lng - near.lng) / 0.016))
            : 0;
        const label =
          o.status === "CANCELLED"
            ? "Cancelled"
            : o.status === "READY" && o.rider_id
              ? "Rider assigned"
              : [
                  "Payment received",
                  "Preparing",
                  "Finding rider",
                  "On the way",
                  "Delivered",
                ][stages.indexOf(o.status)];
        $("progress").innerHTML =
          '<div style="display:flex;justify-content:space-between"><h3>' +
          label +
          "</h3><b>" +
          (done
            ? ""
            : o.eta_seconds == null
              ? "ETA pending"
              : Math.ceil(o.eta_seconds / 60) + " min") +
          '</b></div><div class="ride">' +
          icon("Store") +
          '<span style="left:' +
          progress * 90 +
          '%">' +
          icon("Motorbike") +
          "</span>" +
          icon("House") +
          "</div><p>" +
          (rider
            ? "GPS · " + rider.lat.toFixed(5) + ", " + rider.lng.toFixed(5)
            : done
              ? "Tracking closed"
              : "Waiting for location") +
          "</p>";
        $("timeline").innerHTML = [
          ["Payment verified", o.paid],
          ["Restaurant accepted", stages.indexOf(o.status) > 0],
          ["Rider assigned", o.rider_id],
          ["Picked up", stages.indexOf(o.status) > 2],
          ["Delivered", o.status === "DELIVERED"],
        ]
          .map(
            ([name, ok]) =>
              '<p class="milestone ' +
              (ok ? "yes" : "") +
              '">' +
              icon(ok ? "CircleCheck" : "Clock3") +
              " " +
              name +
              "</p>",
          )
          .join("");
        $("again").hidden = !done;
        $("connection").textContent = done ? "Stream complete" : "● Live SSE";
        return done;
      }
      const url =
        window.API + "/api/orders/" + encodeURIComponent(id) + "/track";
      for (let attempt = 0; attempt < 4 && !signal.aborted; attempt++) {
        try {
          const r = await fetch(url, { headers, signal });
          if (!r.ok) throw Error();
          let buffer = "";
          for await (const part of r.body.pipeThrough(
            new TextDecoderStream(),
          )) {
            const lines = (buffer + part).split("\n");
            buffer = lines.pop();
            for (const line of lines)
              if (
                line.startsWith("data: ") &&
                render(JSON.parse(line.slice(6)))
              )
                return;
          }
        } catch {
          if (signal.aborted) return;
        }
        $("connection").textContent = "Reconnecting…";
        await new Promise((resolve) => setTimeout(resolve, 1600));
      }
      if (!signal.aborted)
        throw Error("Tracking unavailable. Reopen the demo to reconnect.");
    } catch (e) {
      if (signal.aborted) return;
      open(
        "Live API demo",
        "<p>" +
          esc(e.message) +
          '</p><button class="secondary" id="again">New delivery</button>',
      );
      $("again").onclick = () => start(true);
    }
  }
  $("demo").onclick = () => start();
}
