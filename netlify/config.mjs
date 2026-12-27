import { writeFileSync } from "node:fs";
writeFileSync(
  "frontend/config.js",
  "window.API=" +
    JSON.stringify(process.env.API_URL || "http://localhost:8123"),
);
