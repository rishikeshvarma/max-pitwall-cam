// Finds personal media in public/personal/ (gitignored, local use only).
// Shared by server/server.mjs and the Vite dev server (vite.config.ts).
//
//   logo.*                         -> team/brand logo (image)
//   center.* / centre.* / driver.* -> centre photo (image); else any other image
//   video.*                        -> LCD video (made by `npm run video`); else the first video

import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";

export const IMAGE_RE = /\.(png|jpe?g|webp|gif|svg|avif)$/i;
export const VIDEO_RE = /\.(webm|mp4|m4v|ogv)$/i;

/** @returns {Promise<{ logo?: string, photo?: string, video?: string, files: string[] }>} */
export async function listPersonal(dir) {
  let files = [];
  try {
    files = (await readdir(dir, { withFileTypes: true }))
      .filter((d) => d.isFile() && !d.name.startsWith("."))
      .map((d) => d.name)
      .sort((a, b) => a.localeCompare(b));
  } catch {
    // No personal folder: nothing to show.
  }
  const named = (re, stems) =>
    files.find((f) => re.test(f) && stems.some((s) => f.toLowerCase().startsWith(s + ".")));

  const logo = named(IMAGE_RE, ["logo"]);
  const photo =
    named(IMAGE_RE, ["center", "centre", "driver", "photo"]) ?? files.find((f) => IMAGE_RE.test(f) && f !== logo);
  const video = named(VIDEO_RE, ["video", "lcd"]) ?? files.find((f) => VIDEO_RE.test(f));

  // "?v=<mtime>" makes a replaced file (e.g. a re-encoded video.webm) a new URL,
  // so pages load the new copy instead of holding on to the old one.
  const url = async (f) => {
    if (!f) return undefined;
    let v = "";
    try {
      v = "?v=" + Math.round((await stat(join(dir, f))).mtimeMs);
    } catch {
      // Vanished between readdir and stat: serve it unversioned.
    }
    return "personal/" + encodeURIComponent(f) + v;
  };

  return { logo: await url(logo), photo: await url(photo), video: await url(video), files };
}
