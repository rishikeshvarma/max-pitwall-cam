# Pit Wall Rings

**An animated, racing-themed hardware dashboard for NZXT Kraken AIO LCD screens**, built as an
NZXT CAM *Web Integration*. One build fits the Kraken 240 square, Kraken Z 320 round and Kraken
Elite 640 round screens.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Live demo](https://img.shields.io/badge/demo-live-2f7bff.svg)](https://rishikeshvarma.github.io/max-pitwall-cam/preview.html?demo=1)

![The dashboard on all three Kraken screen sizes](docs/images/all-screens.png)

**Live demo (simulated data):**
[all three screens](https://rishikeshvarma.github.io/max-pitwall-cam/preview.html?demo=1) ·
[640 round](https://rishikeshvarma.github.io/max-pitwall-cam/?demo=1&size=640&shape=circle) ·
[240 square](https://rishikeshvarma.github.io/max-pitwall-cam/?demo=1&size=240&shape=square)

Want to build your own LCD dashboard? Use this as a working reference: start with
**[How it works and how to build your own](docs/HOW-IT-WORKS.md)**. It covers the CAM web
integration API and the quirks we ran into on real hardware.

## Features

- **Four neon gauge rings:** CPU load, GPU load, RAM used, VRAM used. Each glows and eases to
  new values, and turns yellow above 70% and red above 90%.
- **Big readouts:** CPU, GPU and liquid temperatures (°C or °F) and VRAM used/total.
- **F1-style shift lights**, drifting light streaks, a chequered start line, and a pulse on
  every data update.
- **A small original race car** laps the outer ring, faster as CPU load rises. Your race number
  is painted on its engine cover.
- **Centre carousel:** race number, driver name, the current time (12/24-hour), team name, your
  logo and your photo.
- **Optional video** (your own file) behind the gauges, or full screen every few minutes.
- **Settings page** with a live preview, **Save to LCD** with delivery confirmation, and an
  LCD online/offline indicator.
- **Light on resources:** a single inline SVG animated only with `transform`/`opacity` from
  one `requestAnimationFrame` loop capped to CAM's frame rate. The server uses about 50 MB.

## Supported hardware

| Kraken model | Screen | Setting |
| --- | --- | --- |
| Kraken / Kraken RGB (2023) | 240 × 240, square | Screen: 240 |
| Kraken Z (Z53/Z63/Z73) | 320 × 320, round | Screen: 320 |
| Kraken Elite | 640 × 640, round | Screen: 640 |

**Auto** uses the size CAM reports. VRAM needs an NVIDIA GPU (`nvidia-smi`); everything else
works on any GPU.

## Requirements

- Windows with [NZXT CAM](https://nzxt.com/software/cam) and a Kraken with an LCD
- [Node.js](https://nodejs.org/) 20.19 or newer
- Optional: an NVIDIA GPU for VRAM; [ffmpeg](https://ffmpeg.org/) to convert a video
  (`winget install ffmpeg`)

## Quick start

### 1. Try it in a browser (no hardware needed)

```powershell
npm install
npm run dev
```

Open <http://localhost:5173/?mock=1&size=320&shape=circle>.

| Query param | Meaning |
| --- | --- |
| `mock=1` | LCD view with simulated data (random walks, occasional missing values). |
| `demo=1` | Like `mock=1`, plus default settings and no calls to the local server (used for the public demo). |
| `kraken=1` | The LCD view CAM loads. Without `kraken=1`/`mock=1`/`demo=1` you get the settings page. |
| `size=240\|320\|640` | Simulate a screen size. |
| `shape=circle\|square` | Simulate the screen shape (round screens get a circular mask in the browser). |
| `fps=30` | Override the frame-rate cap (default: CAM's `targetFps`, else 30). |

Other pages: <http://localhost:5173/> is the settings page, and
<http://localhost:5173/preview.html> shows all three sizes side by side.

### 2. Put it on the Kraken LCD

```powershell
npm start
```

This builds to `dist/` and starts `server/server.mjs` on <http://localhost:5175> (loopback only).
Check that <http://localhost:5175/api/vram> returns something like
`{"name":"NVIDIA GeForce ...","usedMiB":1234,"totalMiB":16311}`.

Then in **NZXT CAM**:

1. Open the **Lighting** tab and select your Kraken.
2. Set **Kraken Mode** to **Web Integration**.
3. Choose **Custom**, then click **Edit**.
4. Enter the URL `http://localhost:5175` and click the **arrow** to load it.
5. If CAM rejects `localhost`, use `http://127.0.0.1:5175` instead.

CAM shows the settings page there and loads `?kraken=1` for the LCD itself. Pick your **Screen**
under **Display**, then press **Save to LCD**.

### 3. Optional: start the server at Windows logon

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

Start it now without logging out, restart it after editing `server/server.mjs`, or remove it:

```powershell
Start-ScheduledTask -TaskName "Pit Wall Rings server"
```

```powershell
npm run restart
```

```powershell
Unregister-ScheduledTask -TaskName "Pit Wall Rings server" -Confirm:$false
```

`Stop-ScheduledTask` alone is not enough to restart: it ends the hidden console host but leaves
`node.exe` holding port 5175. `npm run restart` stops both and checks the server came back.

Why not Docker: on Windows it runs inside a Linux VM (typically 1–2 GB of RAM), starts later
after logon, and needs GPU passthrough for `nvidia-smi`. The plain Node process is lighter.

After changing the dashboard code, run `npm run build`: the running server serves the new files
and the LCD reloads itself.

## Using it

### Saving settings

Changes show in the settings page's preview straight away. Press **Save to LCD** (or Ctrl+S) to
send them to the display: the server pushes them to the LCD instantly, the LCD reports back, and
the page shows **Saved ✓ LCD updated**. The bar at the top says whether the LCD is online and
which screen size it is drawing.

Settings live on the local server (`settings.local.json`, gitignored), so you can change them
from CAM's settings view or from any browser at <http://localhost:5175/>. CAM keeps its own
browser storage, so without the server a change made in Chrome would never reach the LCD.

### Screen size

Under **Display → Screen**, choose your model (see [Supported hardware](#supported-hardware)).
**Auto** uses the size CAM reports in `window.nzxt.v1`, which some CAM versions only fill in after
the page has loaded (the page keeps checking for 20 s). If the dashboard looks cut off or
off-centre on the LCD, set the screen explicitly.

### Reading the dashboard

- **Rings, outside to inside:** CPU load, GPU load, RAM used %, VRAM used %.
- **Quadrants:** CPU temp (top left), GPU temp (top right), liquid temp (bottom left),
  VRAM used/total GB (bottom right). The CPU and GPU labels also show load %.
- **Colours:** rings are neon blue when normal, yellow above 70%, red above 90%.
  Temperatures are white, yellow above 70 °C, red above 85 °C.
- **Shift lights** (top): follow CPU load (yellow, red, blue) and flash near 100%.
- **Car:** lap time goes from ~16 s at idle to ~2.6 s at 100% CPU. "Calm" halves all motion.
- **Yellow pulse:** sweeps the inner ring each time CAM sends data (once per second).
- **Centre carousel:** every 6 s, whichever of race number, driver, the clock, logo, team and
  photo you set. The clock shows the date above the time, in 24-hour or 12-hour format
  (Centre carousel → Clock format).
- Any missing value shows `--`. If CAM lists an integrated GPU too, the dashboard uses the GPU
  whose name contains "NVIDIA", else the busiest one.

### Your own logo, photo and video (local use only)

Put files in `public/personal/`. The server reads them live; reload or save settings to pick up
new files.

| File | Used as |
| --- | --- |
| `logo.png` (or .svg/.webp/.jpg) | Logo slide in the centre carousel |
| `center.png` (or `driver.*`, `photo.*`) | Photo slide, cropped to a circle |
| `video.webm` | The LCD video (any other .webm/.mp4 is used if there is no `video.*`) |

Make an LCD-friendly video from any clip (720p VP9, 30 fps, no audio; needs ffmpeg):

```powershell
npm run video -- "C:\path\to\clip.mp4"
```

A 4K or AV1 file is far too heavy to decode on the LCD all day; the converted one is a fraction
of the size and plays in every Chromium build.

Video modes:

- **Behind:** the video loops behind the gauges under a dark overlay (Subtle / Medium / Bright).
- **Showcase:** the dashboard shows for 2 / 5 / 10 minutes, then the video plays full screen once.
  The settings page shows a countdown and has a **▶ Showcase** button to play it now.
- **Off:** dashboard only.
- **Framing:** which part of a wide video fills the screen (left / centre / right).

Files in `public/personal/` are staged into the build (`dist/personal/` + a manifest) and
**published to GitHub Pages**, so the deployed dashboard serves them with no local server.
The local server, when running, still wins (fresher files). **Don't commit or publish logos,
photos or videos you don't have the rights to.** Source `.mp4` files stay local; only the
converted media is published. Driver and team text live only in your local settings.

### Hosting on GitHub Pages

Every push to `master`/`main` builds and publishes the dashboard to GitHub Pages
(`.github/workflows/pages.yml`). In a fork:

1. Set `homepage` in `package.json` to your Pages URL (the local server allows cross-site
   requests from that origin only).
2. In the repo settings, set **Pages → Source** to **GitHub Actions**, then push.

| | CAM → `http://localhost:5175` | CAM → GitHub Pages URL |
| --- | --- | --- |
| CPU, GPU, RAM, liquid (from CAM) | yes | yes, no server needed |
| Logo, photo, video (published with the build) | yes | yes, served from Pages |
| VRAM | yes | only while the local server runs |
| Settings shared between browsers | yes | only while the local server runs |
| Reloads itself after a rebuild | yes | no (refresh in CAM) |

A static host can't run `nvidia-smi`, and personal files are never published, so the hosted page
asks the local server at `http://127.0.0.1:5175` for them. If CAM's built-in browser blocks a
public page from reaching `127.0.0.1`, VRAM shows `--` and the media is missing: use the
localhost URL.

## Customising

| To change | Look in |
| --- | --- |
| Colours | `:root` variables in `src/styles.css`, and `RED`/`YELLOW`/`BLUE` in `src/dashboard.ts` |
| Ring sizes, speeds, text sizes, shift lights, streaks | Constants at the top of `src/dashboard.ts` |
| Readout layout | `readout(...)` calls in `buildSvg()` in `src/dashboard.ts` |
| The car | `src/car.ts` (plain SVG, about 150 × 42 units, facing right) |
| Thresholds (70% / 90%, 70 °C / 85 °C) | `pctLevel` / `tempLevel` in `src/dashboard.ts` |
| Which data is shown | `normalize()` in `src/data.ts` (CAM also sends clocks, power, fan speeds) |
| Settings and their UI | `Settings`, `sanitize()` and `initSettingsPage()` in `src/settings.ts` (add new keys to `SETTINGS_KEYS` in `server/server.mjs` too) |

All geometry uses a 1000 × 1000 viewBox centred on (0, 0), so a change looks the same on every
screen size. Keep text at least 70 units tall (7% of the screen) so it stays readable on the
240 px screen, and keep important content within a radius of 500 for round screens.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Dashboard cut off or off-centre on the LCD | Settings → Display → Screen: pick your model, Save to LCD. |
| Settings page says "LCD offline" | In CAM, set the Web Integration URL to `http://localhost:5175` and click the arrow. Make sure the server runs (`npm run serve`). |
| VRAM shows `--` | Check <http://localhost:5175/api/vram>. It needs an NVIDIA GPU and the local server. |
| `npm start` says port 5175 is in use | The logon task already runs the server: just `npm run build`. |
| LCD doesn't change after a code update | Run `npm run build`; the LCD reloads within ~2 s. The first time after upgrading, re-apply the URL in CAM. |
| Text hard to read over the video | Video → Visibility → Subtle, or Mode → Showcase. |
| Need to see what the LCD reports | <http://localhost:5175/api/lcd> shows its screen size, viewport and `window.nzxt.v1`. |

## Project layout

```
index.html                 LCD view (?kraken=1 / ?mock=1 / ?demo=1) and settings page (no param)
preview.html               all three screen sizes side by side
src/main.ts                routing; LCD view setup (screen size, sync, reporting)
src/data.ts                CAM hook, screen detection, mock data, VRAM and media fetching
src/dashboard.ts           SVG build, gauges, carousel, video modes, animation loop
src/car.ts                 the original car SVG
src/settings.ts            settings model, sync with the server, settings page
src/styles.css             styles
server/server.mjs          static server + API (Node built-ins only)
server/personal.mjs        finds logo/photo/video in public/personal/
scripts/make-lcd-video.mjs ffmpeg wrapper behind `npm run video`
scripts/restart-server.ps1 restarts the logon task cleanly
docs/HOW-IT-WORKS.md       architecture, CAM quirks, build-your-own guide
```

Server endpoints (all on `http://localhost:5175`):

| Endpoint | Purpose |
| --- | --- |
| `GET /api/vram` | `{ name, usedMiB, totalMiB }` from `nvidia-smi` (cached 1 s), or `{ error }` with 503 |
| `GET/PUT /api/settings` | Shared settings (`settings.local.json`) and the current build id |
| `GET /api/events` | Server-Sent Events: `settings` and `lcd` updates |
| `PUT/GET /api/lcd` | What the LCD reports it is showing |
| `GET /api/personal`, `GET /personal/*` | Personal media list and files (with HTTP Range) |

`PORT` and `HOST` override the port and bind address; `PITWALL_ORIGINS` (comma-separated)
overrides which other sites may use the API.

## Contributing

Issues and pull requests are welcome: new layouts, themes, data readouts, support for other
GPUs' VRAM, CAM quirks you've found.

- Run `npm run build` (it type-checks) and check `preview.html?demo=1` on all three sizes.
- Keep the repository free of third-party logos, trademarks, sponsor names and photos of real
  people. Personal media belongs in `public/personal/`, which is never committed.
- Keep it light: no frameworks, no canvas/WebGL, animate only `transform` and `opacity`.

## License and credits

- Code: [MIT](LICENSE). Use it, fork it, build your own.
- Font: [Titillium Web](https://fonts.google.com/specimen/Titillium+Web) (SIL Open Font
  License 1.1), bundled via [Fontsource](https://fontsource.org/).
- Types: [`@nzxt/web-integrations-types`](https://www.npmjs.com/package/@nzxt/web-integrations-types) (MIT).
- This is a fan project, not affiliated with or endorsed by NZXT, any F1 team or driver.
  NZXT, Kraken and CAM are trademarks of NZXT, Inc., named here only to describe compatibility.
  The car and all graphics in this repository are original.
