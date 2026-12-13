// Reuse Next's pre-rendered pages and the same six route handlers on a Worker.
// Never stage .next/server code, environment files, source maps or private caches.
import { build } from "esbuild";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const types = {
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2",
  ".html": "text/html; charset=utf-8",
};
const assets = {};
function add(url, file) {
  const type = types[extname(file)];
  if (!type || !statSync(file).isFile()) return;
  assets[url] = [type, readFileSync(file).toString("base64")];
}
add("/", ".next/server/app/index.html");
add("/verify", ".next/server/app/verify.html");
for (const entry of readdirSync(".next/static", { recursive: true })) {
  add("/_next/static/" + entry.replaceAll("\\", "/"), ".next/static/" + entry);
}
const names = [
  "COINGECKO_API_KEY",
  "COINGECKO_API_BASE",
  "SWAPDRILL_SCORE_SECRET",
  "JUPITER_API_KEY",
  "SOLANA_RPC_URL",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
];
await build({
  entryPoints: ["deploy/worker.mjs"],
  bundle: true,
  format: "esm",
  platform: "node",
  target: "es2022",
  inject: ["deploy/outbound.mjs"],
  outfile: "dist/server/index.js",
  minify: true,
  conditions: ["react-server"],
  external: ["cloudflare:workers"],
  banner: { js: 'import { env as runtimeEnv } from "cloudflare:workers";import {Buffer} from "node:buffer";' },
  define: Object.fromEntries(names.map((name) => ["process.env." + name, "runtimeEnv." + name])),
  plugins: [
    {
      name: "shell",
      setup(b) {
        b.onResolve({ filter: /^swapdrill:public$/ }, () => ({ path: "public", namespace: "embedded" }));
        b.onLoad({ filter: /.*/, namespace: "embedded" }, () => ({ contents: JSON.stringify(assets), loader: "json" }));
      },
    },
  ],
});
console.log("Worker built with", Object.keys(assets).length, "public assets.");
