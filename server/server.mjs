// Tiny static server for the built dashboard plus a VRAM endpoint.
// Node built-ins only. Usage: node server/server.mjs  (after `npm run build`)
//
//   GET /              -> dist/index.html (settings page; add ?kraken=1 for the LCD view)
//   GET /api/vram      -> { name, usedMiB, totalMiB } or { error }  (nvidia-smi, cached 1 s)
//   GET /api/personal  -> { logo, photo, video, files } found in public/personal/
//   GET /personal/*    -> files from public/personal/ (streamed, with Range for video)

import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { listPersonal } from "./personal.mjs";

const PORT = Number(process.env.PORT) || 5175;
// Loopback only: the dashboard is for this PC. Both stacks, so "localhost" works
// whether it resolves to 127.0.0.1 or ::1.
const HOSTS = process.env.HOST ? [process.env.HOST] : ["127.0.0.1", "::1"];
const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const DIST = resolve(ROOT, "dist");
// Served straight from public/ so big videos are never copied into dist/.
const PERSONAL = resolve(ROOT, "public", "personal");

// Sites allowed to read this server from another origin, e.g. the dashboard
// hosted on GitHub Pages pulling VRAM and personal media from this PC.
// Override with PITWALL_ORIGINS="https://a.example,https://b.example".
const ALLOWED_ORIGINS = new Set(
  (process.env.PITWALL_ORIGINS ?? "https://rishikeshvarma.github.io")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean),
);
const isAllowedOrigin = (origin) =>
  ALLOWED_ORIGINS.has(origin) || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin);

/** CORS headers for an allowed Origin (none otherwise, so other sites can't read it). */
function corsHeaders(req) {
  const origin = req.headers.origin;
  if (!origin || !isAllowedOrigin(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    // Chromium asks before a public https page may reach a loopback server.
    "Access-Control-Allow-Private-Network": "true",
    Vary: "Origin",
  };
}

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".txt": "text/plain; charset=utf-8",
  ".webm": "video/webm",
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".ogv": "video/ogg",
};

// ------------------------------------------------------------------ VRAM

const VRAM_TTL_MS = 1000;
const NVIDIA_SMI_ARGS = ["--query-gpu=name,memory.used,memory.total", "--format=csv,noheader,nounits"];

let vramCache = { at: 0, status: 503, body: { error: "not sampled yet" } };
let vramInFlight = null;

function runNvidiaSmi() {
  return new Promise((done) => {
    execFile("nvidia-smi", NVIDIA_SMI_ARGS, { timeout: 4000, windowsHide: true }, (err, stdout) => {
      if (err) {
        const error =
          err.code === "ENOENT" ? "nvidia-smi not found" : `nvidia-smi failed: ${String(err.message).split(/\r?\n/)[0]}`;
        done({ status: 503, body: { error } });
        return;
      }
      // First GPU line: "<name>, <used>, <total>". Parse from the right in case the name has commas.
      const line = stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean) ?? "";
      const parts = line.split(",").map((s) => s.trim());
      const totalMiB = Number(parts.pop());
      const usedMiB = Number(parts.pop());
      const name = parts.join(", ");
      if (!name || !Number.isFinite(usedMiB) || !Number.isFinite(totalMiB) || totalMiB <= 0) {
        done({ status: 503, body: { error: `unexpected nvidia-smi output: ${line.slice(0, 120)}` } });
        return;
      }
      done({ status: 200, body: { name, usedMiB, totalMiB } });
    });
  });
}

/** Runs nvidia-smi at most once per second; concurrent callers share one run. */
function getVram() {
  if (Date.now() - vramCache.at < VRAM_TTL_MS) return Promise.resolve(vramCache);
  vramInFlight ??= runNvidiaSmi().then((result) => {
    vramCache = { ...result, at: Date.now() };
    vramInFlight = null;
    return vramCache;
  });
  return vramInFlight;
}

// ------------------------------------------------------------------ HTTP

function send(res, status, body, headers = {}) {
  res.writeHead(status, { "X-Content-Type-Options": "nosniff", ...headers });
  res.end(body);
}

function sendJson(res, status, obj) {
  send(res, status, JSON.stringify(obj), {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
}

/** Resolves a URL path inside `base`, or null if it escapes it. */
function safeJoin(base, urlPath) {
  let rel;
  try {
    rel = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  const file = resolve(base, "." + rel);
  return file === base || file.startsWith(base + sep) ? file : null;
}

/**
 * Streams a file with HTTP Range support (video elements need it to seek and
 * loop without re-downloading). Unparseable or multi-part ranges get the whole file.
 */
async function streamFile(req, res, file) {
  let st;
  try {
    st = await stat(file);
  } catch {
    return send(res, 404, "Not found", { "Content-Type": "text/plain; charset=utf-8" });
  }
  if (!st.isFile()) return send(res, 404, "Not found", { "Content-Type": "text/plain; charset=utf-8" });

  const size = st.size;
  const headers = {
    "Content-Type": TYPES[extname(file).toLowerCase()] ?? "application/octet-stream",
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-cache",
    "Last-Modified": st.mtime.toUTCString(),
    "X-Content-Type-Options": "nosniff",
  };

  let start = 0;
  let end = size - 1;
  let status = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? "").trim());
  if (m && (m[1] !== "" || m[2] !== "")) {
    if (m[1] === "") {
      start = Math.max(0, size - Number(m[2]));
    } else {
      start = Number(m[1]);
      if (m[2] !== "") end = Math.min(Number(m[2]), size - 1);
    }
    if (start > end || start >= size) {
      res.writeHead(416, { ...headers, "Content-Range": `bytes */${size}` });
      return res.end();
    }
    status = 206;
    headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
  }
  headers["Content-Length"] = size === 0 ? 0 : end - start + 1;
  res.writeHead(status, headers);
  if (req.method === "HEAD" || size === 0) return res.end();
  // Clients abort video requests all the time while seeking; that is not an error.
  await pipeline(createReadStream(file, { start, end }), res).catch(() => {});
}

async function serveStatic(req, res, pathname) {
  let rel = pathname;
  if (rel.endsWith("/")) rel += "index.html";

  let file = safeJoin(DIST, rel);
  if (!file) return send(res, 403, "Forbidden");

  try {
    if ((await stat(file)).isDirectory()) file = join(file, "index.html");
    const data = await readFile(file);
    const hashedAsset = rel.startsWith("/assets/");
    send(res, 200, req.method === "HEAD" ? undefined : data, {
      "Content-Type": TYPES[extname(file).toLowerCase()] ?? "application/octet-stream",
      "Content-Length": data.length,
      // Hashed build assets never change; everything else must revalidate so a
      // rebuild shows up in CAM without clearing its cache.
      "Cache-Control": hashedAsset ? "public, max-age=31536000, immutable" : "no-cache",
    });
  } catch {
    if (rel === "/index.html") {
      return send(res, 503, "dist/ not found. Run `npm run build` first (or `npm start`).", {
        "Content-Type": "text/plain; charset=utf-8",
      });
    }
    send(res, 404, "Not found", { "Content-Type": "text/plain; charset=utf-8" });
  }
}

async function handle(req, res) {
  const { pathname } = new URL(req.url ?? "/", "http://localhost");
  const cors = corsHeaders(req);
  for (const [k, v] of Object.entries(cors)) res.setHeader(k, v);

  if (req.method === "OPTIONS") {
    // CORS / private-network preflight.
    if (!cors["Access-Control-Allow-Origin"]) return send(res, 403, "Origin not allowed");
    return send(res, 204, undefined, {
      "Access-Control-Allow-Methods": "GET, HEAD",
      "Access-Control-Allow-Headers": req.headers["access-control-request-headers"] ?? "",
      "Access-Control-Max-Age": "600",
    });
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    return send(res, 405, "Method not allowed", { Allow: "GET, HEAD, OPTIONS" });
  }
  if (pathname === "/api/vram") {
    const { status, body } = await getVram();
    return sendJson(res, status, body);
  }
  if (pathname === "/api/personal") {
    return sendJson(res, 200, await listPersonal(PERSONAL));
  }
  if (pathname.startsWith("/personal/")) {
    const file = safeJoin(PERSONAL, pathname.slice("/personal".length));
    if (!file) return send(res, 403, "Forbidden");
    return streamFile(req, res, file);
  }
  return serveStatic(req, res, pathname);
}

function onRequest(req, res) {
  handle(req, res).catch((err) => {
    console.error(err);
    if (!res.headersSent) send(res, 500, "Internal error");
    else res.end();
  });
}

// ------------------------------------------------------------------ start

let listening = 0;
for (const host of HOSTS) {
  const server = createServer(onRequest);
  server.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
      console.error(`Port ${PORT} on ${host} is already in use. Is the server already running?`);
      process.exit(1);
    }
    // e.g. IPv6 disabled: the other address still serves.
    console.warn(`Not listening on ${host}: ${err.code ?? err.message}`);
  });
  server.listen(PORT, host, () => {
    listening++;
    if (listening === 1) {
      console.log(`Pit Wall Rings serving ${DIST}`);
      console.log(`  Settings page : http://localhost:${PORT}/`);
      console.log(`  LCD view      : http://localhost:${PORT}/?kraken=1`);
      console.log(`  All screens   : http://localhost:${PORT}/preview.html`);
      console.log(`  VRAM endpoint : http://localhost:${PORT}/api/vram`);
    }
  });
}
