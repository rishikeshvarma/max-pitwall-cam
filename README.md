# Pit Wall Rings

An animated, racing-themed hardware dashboard for the NZXT Kraken AIO LCD, built as an
NZXT CAM **Web Integration**. A night-race look: four neon-blue concentric gauges
(CPU, GPU, RAM, VRAM), big temperature readouts, F1-style shift lights, drifting light
streaks, a centre carousel (race number, your driver/team text, your logo and photo), and a
small original car that laps the outer ring faster as your CPU works harder. Optionally a
video of your choice plays behind the gauges or full screen between dashboard spells.

- One build fits all three screens: Kraken 240×240 square, Kraken Z 320×320 round,
  Kraken Elite 640×640 round (sized from `window.nzxt.v1.width/height`).
- Vite + vanilla TypeScript, one inline SVG, animated only with `transform` and `opacity`
  from a single `requestAnimationFrame` loop capped to CAM's `targetFps`.
- No network calls at runtime: the font (Titillium Web) is bundled.
- VRAM comes from a tiny local Node server (`/api/vram`, via `nvidia-smi`), since CAM's API
  has no VRAM data.

## 1. Try it in a browser (mock data)

```powershell
npm install
npm run dev
```

Open <http://localhost:5173/?mock=1&size=320&shape=circle>.

| Query param | Meaning |
| --- | --- |
| `mock=1` | Show the LCD view with simulated data (random walks, occasional missing values). |
| `kraken=1` | The LCD view CAM loads. Without `kraken=1`/`mock=1` you get the settings page. |
| `size=240\|320\|640` | Simulate a screen size. |
| `shape=circle\|square` | Simulate the screen shape (round screens get a circular mask in the browser). |
| `fps=30` | Override the frame-rate cap (default: CAM's `targetFps`, else 30). |

Other pages:

- <http://localhost:5173/> : settings page with a live preview.
- <http://localhost:5173/preview.html> : all three screen sizes side by side.

## 2. Put it on the Kraken LCD

```powershell
npm start
```

This builds to `dist/` and starts `server/server.mjs` on <http://localhost:5175> (loopback only).
Check <http://localhost:5175/api/vram> returns something like
`{"name":"NVIDIA GeForce ...","usedMiB":1234,"totalMiB":16311}`.

Then in **NZXT CAM**:

1. Open the **Lighting** tab and select your Kraken.
2. Set **Kraken Mode** to **Web Integration**.
3. Choose **Custom**, then click **Edit**.
4. Enter the URL `http://localhost:5175` and click the **arrow** to load it.
5. If CAM rejects `localhost`, use `http://127.0.0.1:5175` instead.

CAM shows the settings page (screen, car number 1 / 3 / 33, animation speed, °C / °F, driver and
team text, video mode) and loads `?kraken=1` for the LCD itself.

### Saving settings

Changes show in the settings page's preview straight away. Press **Save to LCD** (or Ctrl+S) to
send them to the display: the server pushes them to the LCD instantly, the LCD reports back, and
the page shows **Saved ✓ LCD updated**. The bar at the top also says whether the LCD is online
and which screen size it is drawing.

Settings live on the local server (`settings.local.json`, gitignored), so you can change them
from CAM's settings view or from any browser at <http://localhost:5175/>. (CAM keeps its own
browser storage, so without the server a change made in Chrome would never reach the LCD.)

After `npm run build` the LCD reloads itself, so you only re-apply the URL in CAM once, after
first installing this version.

### Screen size

Under **Display → Screen**, choose your model: **240** (Kraken / Kraken RGB, square),
**320** (Kraken Z, round) or **640** (Kraken Elite, round). **Auto** uses the size CAM reports in
`window.nzxt.v1`, which some CAM versions only fill in after the page has loaded (the page keeps
checking for 20 s). If the dashboard looks cut off or off-centre on the LCD, set the screen
explicitly. CAM captures the LCD from the page's top-left corner, so the LCD view draws there.

The server must be running for the screen to work (it serves the page and the VRAM data).

### Hosting on GitHub Pages instead

Every push to `master`/`main` builds and publishes the dashboard to GitHub Pages
(`.github/workflows/pages.yml`; in the repo settings, **Pages → Source** must be **GitHub Actions**).
You can then put the Pages URL, e.g. `https://<user>.github.io/max-pitwall-cam/`, into CAM.

What works where:

| | CAM → `http://localhost:5175` | CAM → GitHub Pages URL |
| --- | --- | --- |
| CPU, GPU, RAM, liquid (from CAM) | yes | yes, no server needed |
| VRAM | yes | only while the local server runs |
| Logo, photo, video (`public/personal/`) | yes | only while the local server runs |
| Settings shared between browsers | yes | only while the local server runs |
| Reloads itself after a rebuild | yes | no (refresh in CAM) |

A static host can't run `nvidia-smi`, and your personal files are never published (they are
gitignored), so the hosted page asks the local server at `http://127.0.0.1:5175` for them. The
server only answers cross-site requests from the origins in `PITWALL_ORIGINS` (default: the
GitHub Pages origin of this repo's owner). If CAM's built-in browser blocks a public page
from reaching `127.0.0.1`, VRAM shows `--` and the media is missing: use the localhost URL.

Without the local server, settings are stored per site: the Pages URL and the localhost URL
each keep their own.

## 3. Optional: start the server at Windows logon

`npm start` rebuilds every time; for autostart, build once and run the server directly.

```powershell
npm run build
```

Then register a Task Scheduler task (run in PowerShell from this folder). It starts `node.exe`
at logon through a headless console host, so no window appears and nothing else stays
resident: about 50 MB in total. It restarts the server up to 3 times if it ever fails.

```powershell
$dir = (Get-Location).Path; $node = (Get-Command node).Source; $action = New-ScheduledTaskAction -Execute "$env:WINDIR\System32\conhost.exe" -Argument "--headless `"$node`" server\server.mjs" -WorkingDirectory $dir; $trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME; $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew; Register-ScheduledTask -TaskName "Pit Wall Rings server" -Action $action -Trigger $trigger -Settings $settings
```

Why not Docker: on Windows it runs inside a Linux VM (typically 1–2 GB of RAM), starts
later after logon, and needs GPU passthrough for `nvidia-smi`. The plain Node process is
lighter and faster.

Start it now without logging out, or remove it later:

```powershell
Start-ScheduledTask -TaskName "Pit Wall Rings server"
```

```powershell
Unregister-ScheduledTask -TaskName "Pit Wall Rings server" -Confirm:$false
```

To restart it (for example after editing `server/server.mjs`):

```powershell
npm run restart
```

(`Stop-ScheduledTask` alone is not enough: it ends the hidden console host but leaves `node.exe`
holding port 5175. The restart script stops both and checks the server came back.)

Re-run `npm run build` after changing the dashboard code; the running server serves the new
files and the LCD reloads itself. While the task is running, `npm start` will report that
port 5175 is already in use.

## Reading the dashboard

- **Rings, outside to inside:** CPU load, GPU load, RAM used %, VRAM used %. Each filled arc
  eases to the new value (~800 ms) when data arrives; the faint dashed tracks rotate slowly.
- **Quadrants:** CPU temp (top left), GPU temp (top right), liquid temp (bottom left),
  VRAM used/total GB (bottom right).
- **Labels:** CPU and GPU labels also show their load %.
- **Colours:** rings are neon blue when normal, yellow above 70%, red above 90%.
  Temperatures are white, yellow above 70 °C, red above 85 °C.
- **Shift lights** (top): light up with CPU load (yellow, red, blue) and flash near 100%.
- **Car:** laps the outer ring; lap time goes from ~16 s at idle to ~2.6 s at 100% CPU.
  "Calm" halves all animation speeds.
- **Yellow pulse:** sweeps the inner ring each time CAM sends new data (once per second).
- **Centre carousel:** every 6 s it rotates through the race number, driver name, logo,
  team name and photo (whichever you have set).
- Any missing value shows `--`.

GPU selection: CAM may list an integrated GPU; the dashboard uses the GPU whose name contains
"NVIDIA", else the one with the highest load.

## Personal logo, photo and video (local use only)

Put files in `public/personal/`. The server reads them live (no rebuild needed); change any
setting or reload to pick up new files.

| File | Used as |
| --- | --- |
| `logo.png` (or .svg/.webp/.jpg) | Logo slide in the centre carousel |
| `center.png` (or `driver.*`, `photo.*`) | Photo slide, cropped to a circle |
| `video.webm` | The LCD video (any other .webm/.mp4 is used if there is no `video.*`) |

Make an LCD-friendly video from any clip (720p VP9, 30 fps, no audio; needs ffmpeg):

```powershell
npm run video -- "C:\path\to\clip.mp4"
```

This writes `public/personal/video.webm`. A 4K/AV1 file is far too heavy to decode on the LCD
all day; the converted one is a fraction of the size and plays in every Chromium build.

Video modes (settings page):

- **Behind:** the video loops behind the gauges under a dark overlay (Subtle / Medium / Bright).
- **Showcase:** the dashboard shows for 2 / 5 / 10 minutes, then the video plays full screen
  once (the readings are hidden while it plays), and so on. The settings page shows a countdown
  and has a **▶ Showcase** button to play it now.
- **Off:** dashboard only.
- **Framing:** which part of a wide video fills the square/round screen (left / centre / right).

Changing the mode applies at once, even in the middle of a showcase. Options that do nothing
in the current mode are greyed out.

**This folder is for personal, local use only.** It is in `.gitignore`; do not commit or
publish images or videos you don't have the rights to. The repository itself contains no team
logos, trademarks, sponsor names or photos of real people: the car and all graphics are
original, and driver/team text lives only in your settings.

## Project layout

```
index.html            LCD view (?kraken=1 / ?mock=1) and settings page (no param)
preview.html          all three screen sizes side by side (dev aid)
src/main.ts           routing: LCD view vs settings page
src/data.ts           NZXT hook, mock data generator, /api/vram polling
src/dashboard.ts      SVG build, gauges, carousel, video modes, animation loop
src/car.ts            the original car SVG
src/settings.ts       settings model (localStorage) and settings page
src/styles.css        styles
server/server.mjs     serves dist/, /personal/* (with Range), /api/vram, /api/personal
server/personal.mjs   finds logo/photo/video in public/personal/ (shared with Vite dev)
scripts/make-lcd-video.mjs   ffmpeg wrapper behind `npm run video`
vite.config.ts        multi-page build, /api/personal in dev
```

## Notes

- `/api/vram` runs `nvidia-smi --query-gpu=name,memory.used,memory.total --format=csv,noheader,nounits`
  at most once per second and returns `{ name, usedMiB, totalMiB }`, or `{ error }` with HTTP 503
  if `nvidia-smi` is missing or fails. The page polls it every second and shows `--` on error.
- Without `nvidia-smi` (AMD/Intel GPUs) everything else still works; the VRAM ring stays empty.
- `PORT` and `HOST` environment variables override the server's port (5175) and bind address.
  `PITWALL_ORIGINS` (comma-separated) sets which other sites may read the API.
- Other endpoints: `GET/PUT /api/settings` (shared settings), `PUT/GET /api/lcd` (what the LCD
  reports it is showing: screen, viewport, `window.nzxt.v1`; handy for debugging), and
  `GET /api/events` (Server-Sent Events that push setting changes and LCD confirmations).
- Personal media is served straight from `public/personal/` and is never copied into `dist/`.
