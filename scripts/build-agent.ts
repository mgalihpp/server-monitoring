import { mkdirSync } from "node:fs";
import { build } from "esbuild";

mkdirSync("dist", { recursive: true });

const result = await build({
  entryPoints: ["agent/src/index.ts"],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node18",
  outfile: "dist/agent.js",
  banner: {
    // esbuild keeps native node modules external automatically (platform: node).
    js: "/* VPSentinel agent bundle - built with esbuild */",
  },
  logLevel: "info",
});

if (result.errors.length > 0) {
  console.error("build failed");
  process.exit(1);
}
