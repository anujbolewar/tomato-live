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
