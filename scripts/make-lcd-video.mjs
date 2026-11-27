// Converts any video into an LCD-friendly loop: public/personal/video.webm
// (720p VP9, 30 fps, no audio). 4K/AV1 sources are far too heavy to decode on
// the LCD continuously; VP9 plays in every Chromium build, including CAM's.
//
// Usage: npm run video -- "C:\path\to\input.mp4" [--height 720] [--crf 32]

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const outDir = resolve(root, "public", "personal");
const out = resolve(outDir, "video.webm");

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args.splice(i, 2)[1] : fallback;
};
const height = Number(opt("height", "720"));
const crf = Number(opt("crf", "32"));
const input = args[0];

if (!input || !existsSync(input)) {
  console.error('Usage: npm run video -- "C:\\path\\to\\input.mp4" [--height 720] [--crf 32]');
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });

const ffArgs = [
  "-hide_banner", "-loglevel", "error", "-stats", "-y",
  "-i", input,
  "-an",
  "-vf", `scale=-2:${height}:flags=lanczos,fps=30`,
  "-c:v", "libvpx-vp9", "-b:v", "0", "-crf", String(crf),
  "-row-mt", "1", "-deadline", "good", "-cpu-used", "4",
  "-g", "60", "-pix_fmt", "yuv420p",
  out,
];

console.log(`Encoding ${input}\n     -> ${out}`);
const ff = spawn("ffmpeg", ffArgs, { stdio: "inherit", windowsHide: true });
ff.on("error", (err) => {
  console.error(err.code === "ENOENT" ? "ffmpeg not found. Install it (winget install ffmpeg) and retry." : err);
  process.exit(1);
});
ff.on("close", (code) => {
  if (code !== 0) process.exit(code ?? 1);
  console.log(`Done: ${(statSync(out).size / 1048576).toFixed(1)} MB. The dashboard picks up video.webm automatically.`);
});
