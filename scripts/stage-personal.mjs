// Stages personal media into dist/ so a static host (GitHub Pages) can serve
// the logo, photo and video without the local server:
//   public/personal/<file>  ->  dist/personal/<file>
//   dist/personal/manifest.json  { logo, photo, video, files } with relative URLs
// Runs as part of `npm run build`; see also fetchPersonal() in src/data.ts.

import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { listPersonal } from "../server/personal.mjs";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const SRC = join(ROOT, "public", "personal");
const OUT = join(ROOT, "dist", "personal");

const found = await listPersonal(SRC);
// listPersonal returns URLs like "personal/logo.png?v=123"; the manifest wants plain paths.
const plain = (v) => (v ? v.split("?")[0] : undefined);
const manifest = { logo: plain(found.logo), photo: plain(found.photo), video: plain(found.video), files: found.files };

await mkdir(OUT, { recursive: true });
for (const file of new Set([manifest.logo, manifest.photo, manifest.video].filter((x) => !!x))) {
  await copyFile(join(SRC, file.replace(/^personal\//, "")), join(OUT, file.replace(/^personal\//, "")));
}
await writeFile(join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

const shown = [manifest.logo, manifest.photo, manifest.video].filter(Boolean);
console.log(`stage-personal: ${shown.length ? shown.join(", ") : "no personal media found"} (manifest written)`);
