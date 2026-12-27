import { writeFileSync } from "node:fs";
writeFileSync(
  "frontend/config.js",
  "window.API=" +
    JSON.stringify(process.env.API_URL || "http://localhost:8123"),
);

import { build } from "esbuild";
import { copyFileSync } from "node:fs";
copyFileSync(
  "node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
  "frontend/inter.woff2",
);
copyFileSync(
  "node_modules/@fontsource-variable/inter/LICENSE",
  "frontend/inter-license.txt",
);
await build({
  entryPoints: ["ui/dashboard.js"],
  bundle: true,
  minify: true,
  outfile: "frontend/dashboard.js",
});
copyFileSync("node_modules/lucide/LICENSE", "frontend/icon-license.txt");
await build({
  entryPoints: ["ui/delivery.js"],
  bundle: true,
  minify: true,
  outfile: "frontend/delivery.js",
});

// Small manual deploy archives can omit the video. Restore the exact recording
// from its public commit during the build. Normal Git checkouts already have it.
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
const video = "frontend/video/Tomato-Live.mp4";
if (!existsSync(video)) {
  const recording = await fetch(
    "https://raw.githubusercontent.com/anujbolewar/tomato-live/83588de01f04fe1f0c1926c8866a479fb199606e/" + video,
    { signal: AbortSignal.timeout(60000) },
  );
  if (!recording.ok) throw new Error("Recording unavailable");
  const data = Buffer.from(await recording.arrayBuffer());
  if (createHash("sha256").update(data).digest("hex") !==
      "a14d0f2338718923b529904f1569abbd84d23698ac867f08de5ac29e6a3dd048")
    throw new Error("Unexpected recording contents");
  writeFileSync(video, data);
}
