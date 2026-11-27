# How it works, and how to build your own

This project is meant to be a working reference for anyone who wants a custom NZXT Kraken LCD.
This page explains how NZXT CAM web integrations work, the problems we ran into on real
hardware and how this project handles them, so your own version can skip those surprises.

## 1. The CAM web integration in one page

- In NZXT CAM: **Lighting → Kraken Mode: Web Integration → Custom → Edit → URL**. CAM loads that
  URL in a hidden Chromium browser and streams what it renders to the LCD.
- The LCD loads your URL with **`?kraken=1`** appended. The same URL **without** it is shown in
  CAM's edit panel as your settings page. Both share `localStorage` (same origin, same browser).
- CAM exposes `window.nzxt.v1` with the screen's **`width`**, **`height`**, **`shape`**
  (`"circle"` or `"square"`) and **`targetFps`**.
- If you set **`window.nzxt.v1.onMonitoringDataUpdate`**, CAM calls it **once per second** with
  `MonitoringData`. The types are on npm:
  [`@nzxt/web-integrations-types`](https://www.npmjs.com/package/@nzxt/web-integrations-types)
  (`import type { MonitoringData } from "@nzxt/web-integrations-types/v1"`).

```ts
interface MonitoringData {
  cpus: Cpu[];   // load (0..1), temperature (°C), frequency (MHz), power (W), fanSpeed (RPM), ...
  gpus: Gpu[];   // same idea; may include an integrated GPU
  ram: { totalSize; inUse; modules };   // MiB
  kraken: { liquidTemperature };        // °C
}
// Every number may be undefined.
```

Screens: Kraken / Kraken RGB (2023) 240 × 240 square, Kraken Z 320 × 320 round,
Kraken Elite 640 × 640 round.

## 2. A minimal starting point

The smallest useful integration (no build step needed):

```html
<!doctype html>
<meta charset="utf-8">
<style>
  html, body { margin: 0; background: #000; color: #fff; font: bold 48px system-ui; }
  #t { width: 240px; height: 240px; display: grid; place-items: center; }
</style>
<div id="t">--</div>
<script>
  // Add the callback without replacing CAM's object (keeps width/height/shape/targetFps).
  window.nzxt ??= {};
  window.nzxt.v1 ??= {};
  window.nzxt.v1.onMonitoringDataUpdate = (data) => {
    const t = data?.cpus?.[0]?.temperature;
    document.getElementById("t").textContent = typeof t === "number" ? `${Math.round(t)}°` : "--";
  };
  // Size from CAM once it is known (see "Quirks" below for why this is re-checked).
  setInterval(() => {
    const v1 = window.nzxt?.v1;
    if (v1?.width && v1?.height) {
      const el = document.getElementById("t");
      el.style.width = v1.width + "px";
      el.style.height = v1.height + "px";
    }
  }, 1000);
</script>
```

Serve it from anywhere CAM can reach (a local server, GitHub Pages, ...) and point CAM at it.
Everything else in this repo is that idea, done carefully.

## 3. Quirks we hit, and what this project does about them

| Quirk | What we do | Where |
| --- | --- | --- |
| **`window.nzxt.v1` arrives after your script starts.** On a Kraken RGB 240, CAM filled in `v1` correctly (see [section 4](#4-measured-on-real-hardware)), but not before the page's script first ran. An early version read it too soon, fell back to 320 and also wrote that placeholder into `v1`: the dashboard was drawn at 320 in a 240 × 240 window and came out cut off. | Never write made-up dimensions into `window.nzxt.v1` (they can mask CAM's real ones). Only add the callback, keep re-checking `v1` for 20 s and on every data update, and offer a manual **Screen** setting as an override. | `installNzxtHook`, `resolveScreen` in `src/data.ts`; `checkScreen` in `src/main.ts` |
| **`targetFps` isn't always 30.** CAM asked for 25 fps on the Kraken RGB 240. | Read it from `v1` (re-checked like the size) and cap the animation loop to it. | `resolveScreen`, `Dashboard.setFps` |
| **The window is exactly the screen size** (240 × 240 at device pixel ratio 1 on the Kraken RGB), so anything wider or taller is cropped. | In the LCD view, size the page to exactly `width × height` and draw it at the top-left with no margins. | `body.lcd.kraken` in `src/styles.css` |
| **Every number may be `undefined`.** | Normalise once, show `--`, keep gauges empty instead of crashing. | `normalize()` in `src/data.ts` |
| **`gpus` can include the integrated GPU, sometimes first.** | Prefer the GPU whose name contains "NVIDIA", else the busiest one. | `pickGpu()` in `src/data.ts` |
| **No VRAM in the API.** | A tiny local server runs `nvidia-smi` (at most once a second, cached) and serves `GET /api/vram`. | `server/server.mjs` |
| **CAM's browser has its own storage.** A setting changed in Chrome never reaches the LCD through `localStorage`. | Keep settings on the local server; the LCD gets them pushed (Server-Sent Events) and also polls as a fallback. The LCD reports back what it shows, so the settings page can confirm "LCD updated". | `SettingsSync` in `src/settings.ts`; `/api/settings`, `/api/events`, `/api/lcd` |
| **The LCD page never reloads by itself after you update your code.** | The server reports a build id (the mtime of `dist/index.html`); the LCD reloads itself when it changes. | `SettingsSync.poll`, `buildId()` |
| **Off-screen renderers can deliver odd frame timestamps.** Mixing the `requestAnimationFrame` timestamp with `performance.now()` made gauges jump to full or empty. | Use `performance.now()` for all animation timing; clamp easing progress to 0..1. | `Dashboard.frame` / `render` in `src/dashboard.ts` |
| **The settings page is also shown inside CAM**, in a small panel. | Keep it responsive; it embeds a live preview of the dashboard itself. | `initSettingsPage()` |
| **A public page (e.g. GitHub Pages) talking to `http://127.0.0.1`.** Browsers check this specially (CORS, private network access). | The server answers CORS only for the origin in `package.json` `homepage` and replies to the private-network preflight. Whether CAM's browser allows it can vary, so the localhost URL is the dependable choice. | `corsHeaders()` in `server/server.mjs` |
| **A 4K video kills the LCD's frame rate.** | Convert to 720p VP9, 30 fps, no audio (`npm run video`), and serve with HTTP Range so it can loop and seek. | `scripts/make-lcd-video.mjs`, `streamFile()` |

## 4. Measured on real hardware

What the LCD page reported to `GET /api/lcd` while running in NZXT CAM (Windows 11, November
2026), once CAM data was flowing:

| Kraken | Viewport (CSS px) | Device pixel ratio | `window.nzxt.v1` | `v1` present when the script first ran? |
| --- | --- | --- | --- | --- |
| Kraken RGB 360 (240 × 240 LCD) | 240 × 240 | 1 | `{ width: 240, height: 240, shape: "square", targetFps: 25 }` | No: filled in later |

If you run this on a Kraken Z or Elite, the same endpoint shows your values. Opening an issue
with them would help everyone building for those screens.

## 5. Architecture

```
            NZXT CAM (hidden Chromium)
            ├── settings view:  http://localhost:5175/           (settings page)
            └── LCD view:       http://localhost:5175/?kraken=1  (dashboard)
                     │  onMonitoringDataUpdate(data) once a second
                     ▼
   ┌──────────────────────────── page (Vite + TypeScript) ─────────────────────────────┐
   │ data.ts      CAM hook, screen detection, mock data, VRAM polling                  │
   │ dashboard.ts one inline SVG + optional <video>; single rAF loop at targetFps      │
   │ settings.ts  settings model, SettingsSync (push + poll), settings page            │
   └───────────────▲───────────────────────────────▲────────────────────────────────────┘
                   │ GET /api/vram, /api/personal   │ GET/PUT /api/settings, SSE /api/events,
                   │ /personal/* (Range)            │ PUT /api/lcd
   ┌───────────────┴────────────────────────────────┴───────────────────────────────────┐
   │ server/server.mjs (Node built-ins only, loopback only, ~50 MB)                      │
   │ serves dist/, runs nvidia-smi, stores settings.local.json, streams personal media  │
   └──────────────────────────────────────────────────────────────────────────────────────┘
```

## 6. Performance rules that worked

- **One inline SVG** with a fixed `viewBox` (`-500 -500 1000 1000`): it scales to any screen,
  and `transform-origin: 0 0` with `transform-box: view-box` rotates things around the dial
  centre.
- **Animate only `transform` and `opacity`.** Gauge arcs are two half-rings, each clipped to one
  side of the dial and rotated, so a ring "fills" without animating `stroke-dashoffset`.
- **One `requestAnimationFrame` loop**, throttled to `targetFps`, paused when the page is hidden.
- **Write the DOM only when something changed:** cache the last text, transform and opacity.
- **No `filter`/blur on large areas, no canvas/WebGL.** Glows are just a wider, faint stroke.
- **Bundle fonts** (Fontsource) so the LCD never waits on the network.
- **Readable at 240 px:** keep text at least 7% of the screen width; keep important content
  inside the inscribed circle for round screens.

## 7. Testing without the hardware

- `?mock=1` generates realistic data (random walks, load-dependent temperatures, occasional
  `undefined` values, an integrated GPU listed first) so every code path gets exercised.
- `?size=240|320|640&shape=circle|square` simulates each screen; round ones get a circular mask
  in the browser.
- `preview.html` shows all three at once; `?demo=1` is the same without touching the local server.
- `http://localhost:5175/api/lcd` shows what the real LCD reports: the screen it draws, its
  viewport and what `window.nzxt.v1` contained. Use it to learn what your CAM version does.

## 8. Hosting choices

- **Local server (recommended):** everything works, including VRAM, personal media and settings
  sync. Start it at logon with Task Scheduler (see the README).
- **GitHub Pages:** zero setup for CAM data, but VRAM and personal media still need the local
  server, and depend on CAM's browser allowing a public page to reach `127.0.0.1`.

If you build something with this, a link back or a screenshot in an issue is always welcome.
