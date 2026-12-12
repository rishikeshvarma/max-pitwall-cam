/**
 * Settings model (shared through localStorage) and the settings page that CAM
 * shows for the URL without ?kraken=1.
 */
import { Dashboard } from "./dashboard";
import { apiBase, DataFeed, fetchPersonal, type Env, type PersonalMedia, type ScreenSetting } from "./data";

export type CarNumber = "1" | "3" | "33";
export type VideoMode = "off" | "background" | "showcase";

export interface Settings {
  /** Which LCD to draw for. "auto" uses what CAM reports. */
  screen: ScreenSetting;
  carNumber: CarNumber;
  speed: "calm" | "race";
  unit: "C" | "F";
  /** Free text shown in the centre carousel. Stored locally only. */
  driverName: string;
  teamName: string;
  /** Clock format for the time slide in the centre carousel. */
  timeFormat: "12" | "24";
  /** background: video loops behind the gauges. showcase: plays full screen, then the dashboard for a while. */
  video: VideoMode;
  /** How much of the video shows through in background mode. */
  videoLevel: "subtle" | "medium" | "bright";
  /** Minutes of dashboard between showcase plays. */
  showcaseEvery: "2" | "5" | "10";
  /** Which part of a wide video fills the square/round screen. */
  videoFit: "left" | "center" | "right";
}

export const DEFAULT_SETTINGS: Settings = {
  screen: "auto",
  carNumber: "1",
  speed: "race",
  unit: "C",
  driverName: "",
  teamName: "",
  timeFormat: "24",
  video: "background",
  videoLevel: "medium",
  showcaseEvery: "5",
  videoFit: "center",
};
export const STORAGE_KEY = "pit-wall-rings:settings";
export const NAME_MAX = 24;

const CAR_NUMBERS: CarNumber[] = ["1", "3", "33"];

const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(v as T) ? (v as T) : fallback;
const text = (v: unknown) =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, NAME_MAX) : "";

export function sanitize(raw: unknown): Settings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  return {
    screen: pick(r.screen, ["auto", "240", "320", "640"] as const, d.screen),
    carNumber: pick(r.carNumber, CAR_NUMBERS, d.carNumber),
    speed: pick(r.speed, ["calm", "race"] as const, d.speed),
    unit: pick(r.unit, ["C", "F"] as const, d.unit),
    driverName: text(r.driverName),
    teamName: text(r.teamName),
    timeFormat: pick(r.timeFormat, ["12", "24"] as const, d.timeFormat),
    video: pick(r.video, ["off", "background", "showcase"] as const, d.video),
    videoLevel: pick(r.videoLevel, ["subtle", "medium", "bright"] as const, d.videoLevel),
    showcaseEvery: pick(r.showcaseEvery, ["2", "5", "10"] as const, d.showcaseEvery),
    videoFit: pick(r.videoFit, ["left", "center", "right"] as const, d.videoFit),
  };
}

export function loadSettings(): Settings {
  try {
    return sanitize(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null"));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function writeLocal(s: Settings): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}

/** Short fingerprint of a settings object, so the LCD can confirm which version it shows. */
export function settingsHash(s: Settings): string {
  const str = JSON.stringify(s);
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** What the LCD page last reported to the server (see main.ts). */
export interface LcdReport {
  hash?: string;
  screen?: { width: number; height: number; shape: string; source: string };
  viewport?: { width: number; height: number; dpr: number };
  v1?: Record<string, unknown> | null;
  realData?: boolean;
  /** Milliseconds since the server heard from the LCD (at the time of the response). */
  ageMs?: number;
}

/**
 * Keeps settings in step everywhere. CAM's browser has its own localStorage,
 * so a change made in Chrome would never reach the LCD; the local server holds
 * the shared copy (api/settings) and every page polls it. The "storage" event
 * still gives instant updates between pages of the same browser.
 */
export class SettingsSync {
  private known: string;
  /** Bumped on every local save, so an older poll can't undo a newer change. */
  private epoch = 0;
  private pending = 0;
  private build = "";
  private readonly url = apiBase() + "api/settings";
  /** Latest LCD report and when it arrived here. */
  lcd: LcdReport | null = null;
  lcdAt = 0;
  onLcd?: (r: LcdReport | null) => void;

  constructor(
    initial: Settings,
    private readonly onRemote: (s: Settings) => void,
    private readonly onNewBuild?: () => void,
  ) {
    this.known = JSON.stringify(initial);
    window.addEventListener("storage", (e) => {
      if (e.key !== STORAGE_KEY && e.key !== null) return;
      this.adopt(loadSettings(), false);
    });
    this.listen();
    void this.poll();
  }

  /** The current settings as this page knows them. */
  get current(): Settings {
    return JSON.parse(this.known) as Settings;
  }

  /** Server push (Server-Sent Events): changes land in well under a second. Polling stays as a fallback. */
  private listen(): void {
    if (typeof EventSource === "undefined") return;
    const es = new EventSource(apiBase() + "api/events");
    es.addEventListener("settings", (e) => {
      const data = JSON.parse((e as MessageEvent<string>).data) as { settings?: unknown };
      if (this.pending === 0) this.adoptRemote(data.settings);
    });
    es.addEventListener("lcd", (e) => this.setLcd(JSON.parse((e as MessageEvent<string>).data) as LcdReport | null));
  }

  private setLcd(r: LcdReport | null): void {
    this.lcd = r;
    this.lcdAt = performance.now();
    this.onLcd?.(r);
  }

  /** Milliseconds since the LCD last reported, or Infinity if never. */
  lcdAge(): number {
    if (!this.lcd) return Infinity;
    return (this.lcd.ageMs ?? 0) + (performance.now() - this.lcdAt);
  }

  /** Server values win, merged over ours, so a partial copy never wipes other fields. */
  private adoptRemote(raw: unknown): void {
    if (!raw || typeof raw !== "object" || Object.keys(raw).length === 0) return;
    this.adopt(sanitize({ ...this.current, ...(raw as object) }), true);
  }

  /** Saves in this browser and on the server. Resolves true once the server has it. */
  async save(s: Settings): Promise<boolean> {
    this.epoch++;
    this.known = JSON.stringify(s);
    writeLocal(s);
    this.pending++;
    try {
      const res = await fetch(this.url, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings: s }),
      });
      return res.ok;
    } catch {
      return false;
    } finally {
      this.pending--;
    }
  }

  private adopt(s: Settings, persist: boolean): void {
    const json = JSON.stringify(s);
    if (json === this.known) return;
    this.known = json;
    if (persist) writeLocal(s);
    this.onRemote(s);
  }

  private async poll(): Promise<void> {
    const epoch = this.epoch;
    let ok = false;
    try {
      const res = await fetch(this.url, { cache: "no-store" });
      const json = (await res.json()) as { settings?: unknown; build?: unknown; lcd?: LcdReport | null };
      ok = res.ok;
      if (ok) this.setLcd(json.lcd ?? null);
      if (ok && this.pending === 0 && epoch === this.epoch) {
        if (typeof json.build === "string" && json.build) {
          if (this.build && json.build !== this.build) this.onNewBuild?.();
          this.build = json.build;
        }
        const raw = json.settings;
        if (raw && typeof raw === "object" && Object.keys(raw).length > 0) {
          this.adoptRemote(raw);
        } else {
          // Nothing saved on this PC yet: seed it with this browser's settings.
          void this.save(this.current);
        }
      }
    } catch {
      // No server (Vite dev, or GitHub Pages without the local helper): local only.
    }
    window.setTimeout(() => void this.poll(), ok ? 2000 : 15000);
  }
}

// ------------------------------------------------------------ settings page

const PREVIEW_SIZES = [
  { size: 240, round: false, label: "Kraken 240 \u25A2" },
  { size: 320, round: true, label: "Kraken Z 320 \u25EF" },
  { size: 640, round: true, label: "Elite 640 \u25EF" },
];

function segmented(name: string, legend: string, options: { value: string; label: string }[]): string {
  return `
  <fieldset class="field" data-name="${name}">
    <legend>${legend}</legend>
    <div class="seg">
      ${options
        .map((o) => `<label><input type="radio" name="${name}" value="${o.value}"><span>${o.label}</span></label>`)
        .join("")}
    </div>
  </fieldset>`;
}

function textField(name: string, label: string, placeholder: string): string {
  return `
  <label class="field text">
    <span class="legend">${label}</span>
    <input type="text" name="${name}" maxlength="${NAME_MAX}" placeholder="${placeholder}" spellcheck="false">
  </label>`;
}

const fileName = (url: string | undefined) =>
  url ? decodeURIComponent((url.split("/personal/").pop() ?? url).split("?")[0]!) : "";

export function initSettingsPage(root: HTMLElement, env: Env): void {
  document.body.classList.add("settings-page");
  let settings = loadSettings();

  root.innerHTML = `
  <main class="settings">
    <header>
      <h1><span class="stripe"></span>Pit Wall Rings</h1>
      <p>Kraken LCD dashboard settings. Changes apply to the preview at once; <b>Save to LCD</b> sends them to the display.</p>
    </header>
    <div class="savebar card">
      <button type="button" id="save" class="primary">Save to LCD</button>
      <span id="status" class="status" role="status"></span>
      <span id="lcd-status" class="lcd-status"></span>
    </div>
    <div class="cols">
      <form class="card" id="form" autocomplete="off">
        <h2>Display</h2>
        ${segmented("screen", "Screen", [
          { value: "auto", label: "Auto" },
          { value: "240", label: "240 ▢" },
          { value: "320", label: "320 ◯" },
          { value: "640", label: "640 ◯" },
        ])}
        <p class="hint">Kraken / Kraken RGB: 240 square. Kraken Z: 320 round. Kraken Elite: 640 round.
          Auto uses the size CAM reports.</p>

        <h2>Car</h2>
        ${segmented("carNumber", "Car number", CAR_NUMBERS.map((n) => ({ value: n, label: n })))}
        ${segmented("speed", "Animation speed", [
          { value: "calm", label: "Calm" },
          { value: "race", label: "Race" },
        ])}
        ${segmented("unit", "Temperature unit", [
          { value: "C", label: "\u00B0C" },
          { value: "F", label: "\u00B0F" },
        ])}

        <h2>Centre carousel</h2>
        ${textField("driverName", "Driver name", "e.g. your driver")}
        ${textField("teamName", "Team name", "e.g. your team")}
        ${segmented("timeFormat", "Clock format", [
          { value: "24", label: "24-hour" },
          { value: "12", label: "12-hour" },
        ])}
        <p class="hint">The clock, driver, team, race number, logo and photo rotate in the centre. Stored on this PC only.</p>

        <h2>Video</h2>
        ${segmented("video", "Mode", [
          { value: "off", label: "Off" },
          { value: "background", label: "Behind" },
          { value: "showcase", label: "Showcase" },
        ])}
        ${segmented("videoLevel", "Visibility behind the gauges", [
          { value: "subtle", label: "Subtle" },
          { value: "medium", label: "Medium" },
          { value: "bright", label: "Bright" },
        ])}
        ${segmented("showcaseEvery", "Showcase: dashboard minutes between plays", [
          { value: "2", label: "2" },
          { value: "5", label: "5" },
          { value: "10", label: "10" },
        ])}
        ${segmented("videoFit", "Framing (wide videos)", [
          { value: "left", label: "Left" },
          { value: "center", label: "Centre" },
          { value: "right", label: "Right" },
        ])}
        <p class="hint" id="video-hint"></p>

        <div class="row">
          <button type="button" id="reset">Reset to defaults</button>
        </div>
      </form>

      <div class="stack">
        <section class="card preview">
          <div class="preview-head">
            <h2>Live preview</h2>
            <div class="row">
              <button type="button" id="showcase-now" title="Play the video full screen now">&#9654; Showcase</button>
              <select id="size" aria-label="Preview screen">
                ${PREVIEW_SIZES.map((p, i) => `<option value="${i}">${p.label}</option>`).join("")}
              </select>
            </div>
          </div>
          <div class="preview-frame" id="frame"></div>
          <p class="muted" id="source"></p>
        </section>

        <section class="card help">
          <h2>Personal files</h2>
          <ul class="files" id="files"></ul>
          <p class="hint">Put files in <code>public/personal/</code> (gitignored, for your own screen only):
            <code>logo.png</code>, <code>center.png</code> (photo) and a video. Make an LCD-friendly video with
            <code>npm run video -- "C:\\path\\to\\video.mp4"</code>. Then change any setting here, or reload, to pick them up.
            They are served by the local server (<code>npm run serve</code>), also when this page is hosted on GitHub Pages.</p>
          <h2>Reading the rings</h2>
          <p>Outside to inside: <b>CPU load</b>, <b>GPU load</b>, <b>RAM used</b>, <b>VRAM used</b>.
             <span class="y">Yellow</span> above 70%, <span class="r">red</span> above 90%.
             Temperatures turn yellow above 70&nbsp;&deg;C and red above 85&nbsp;&deg;C.
             The shift lights at the top follow CPU load; the car laps faster as it rises.</p>
        </section>
      </div>
    </div>
  </main>`;

  const form = root.querySelector<HTMLFormElement>("#form")!;
  const status = root.querySelector<HTMLSpanElement>("#status")!;
  const sizeSelect = root.querySelector<HTMLSelectElement>("#size")!;
  const frame = root.querySelector<HTMLDivElement>("#frame")!;
  const source = root.querySelector<HTMLParagraphElement>("#source")!;
  const filesList = root.querySelector<HTMLUListElement>("#files")!;
  const showcaseBtn = root.querySelector<HTMLButtonElement>("#showcase-now")!;

  const saveBtn = root.querySelector<HTMLButtonElement>("#save")!;
  const lcdStatus = root.querySelector<HTMLSpanElement>("#lcd-status")!;

  // Default preview: the chosen screen, else the one CAM reports, else 320 round.
  const previewIndexFor = (size: number) => PREVIEW_SIZES.findIndex((p) => p.size === size);
  const camIndex = previewIndexFor(env.screen.width);
  const settingIndex = settings.screen === "auto" ? -1 : previewIndexFor(Number(settings.screen));
  sizeSelect.value = String(settingIndex >= 0 ? settingIndex : env.hasNzxt && camIndex >= 0 ? camIndex : 1);
  const initial = PREVIEW_SIZES[Number(sizeSelect.value)]!;

  const dash = new Dashboard({
    width: initial.size,
    height: initial.size,
    round: initial.round,
    fps: 30,
    settings,
  });
  frame.append(dash.el);
  dash.start();

  const videoHint = root.querySelector<HTMLParagraphElement>("#video-hint")!;
  let media: PersonalMedia = {};

  const showMedia = (m: PersonalMedia) => {
    media = m;
    dash.setMedia(m);
    const row = (label: string, url: string | undefined, missing: string) =>
      `<li><b>${label}</b> ${url ? `<code>${fileName(url)}</code>` : `<span class="muted">${missing}</span>`}</li>`;
    filesList.innerHTML =
      row("Logo", m.logo, "none (logo.png)") +
      row("Photo", m.photo, "none (center.png)") +
      row("Video", m.video, "none");
    showcaseBtn.disabled = !m.video;
    updateVideoUi();
  };
  const rescan = () => fetchPersonal().then(showMedia);

  /** Grey out video options that do nothing in the current mode, and say what's happening. */
  const updateVideoUi = () => {
    const mode = settings.video;
    const enable = (name: string, on: boolean) => {
      const fs = form.querySelector<HTMLFieldSetElement>(`fieldset[data-name="${name}"]`);
      if (fs) fs.disabled = !on || !media.video;
    };
    enable("video", true);
    enable("videoLevel", mode === "background");
    enable("showcaseEvery", mode === "showcase");
    enable("videoFit", mode !== "off");

    let hint: string;
    if (!media.video) hint = "No video found in public/personal/.";
    else if (dash.showcasePlaying) hint = "Showcase playing: the dashboard comes back when the video ends, or as soon as you change the mode.";
    else if (mode === "off") hint = "Video off: dashboard only.";
    else if (mode === "background") hint = "The video loops behind the gauges.";
    else {
      const ms = dash.nextShowcaseIn() ?? 0;
      const s = Math.ceil(ms / 1000);
      hint = `Dashboard now; the video plays full screen in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}, then every ${settings.showcaseEvery} min. ▶ Showcase plays it now.`;
    }
    if (videoHint.textContent !== hint) videoHint.textContent = hint;
  };
  window.setInterval(updateVideoUi, 1000);

  const setPreviewSize = (index: number) => {
    const p = PREVIEW_SIZES[index];
    if (!p) return;
    sizeSelect.value = String(index);
    dash.setSize(p.size, p.size, p.round);
  };
  sizeSelect.addEventListener("change", () => setPreviewSize(Number(sizeSelect.value)));
  showcaseBtn.addEventListener("click", () => {
    dash.playShowcase();
    updateVideoUi();
  });

  const reflect = () => {
    for (const [name, value] of Object.entries(settings)) {
      const radio = form.querySelector<HTMLInputElement>(`input[type=radio][name="${name}"][value="${value}"]`);
      if (radio) radio.checked = true;
      const field = form.querySelector<HTMLInputElement>(`input[type=text][name="${name}"]`);
      if (field && document.activeElement !== field) field.value = String(value);
    }
    updateVideoUi();
  };

  // `settings` is the draft shown in the form and preview; `sync.current` is
  // what has been saved (and what the LCD shows). Save to LCD sends the draft.
  const isDirty = () => JSON.stringify(settings) !== JSON.stringify(sync.current);

  // Shared settings: this page, the LCD in CAM and any other browser stay in step.
  const sync = new SettingsSync(settings, (s) => {
    // Saved from elsewhere. Don't throw away edits the user hasn't saved yet.
    if (isDirty()) return updateSaveUi();
    settings = s;
    reflect();
    dash.applySettings(s);
    updateSaveUi();
  });

  /** "waiting" = saved, LCD hasn't confirmed yet. */
  let saveState: "idle" | "saving" | "waiting" | "failed" = "idle";
  let savedAt = 0;
  const lcdOnline = () => sync.lcdAge() < 12_000;
  const lcdShowsSaved = () => lcdOnline() && sync.lcd?.hash === settingsHash(sync.current);

  const setStatus = (text: string, kind: "" | "ok" | "warn" | "error" = "") => {
    if (status.textContent !== text) status.textContent = text;
    status.className = `status ${kind}`;
  };

  const updateSaveUi = () => {
    const dirty = isDirty();
    saveBtn.classList.toggle("attention", dirty);
    if (saveState === "saving") setStatus("Saving…");
    else if (saveState === "failed") setStatus("Saved in this browser only: the local server isn't reachable", "error");
    else if (dirty) setStatus("Unsaved changes", "warn");
    else if (saveState === "waiting") {
      if (lcdShowsSaved()) {
        setStatus("Saved ✓ LCD updated", "ok");
        if (performance.now() - savedAt > 4000) saveState = "idle";
      } else if (!lcdOnline()) setStatus("Saved ✓ (LCD not connected)", "ok");
      else setStatus("Saved ✓ sending to LCD…", "ok");
    } else setStatus("");

    // LCD connection line.
    const r = sync.lcd;
    let line: string;
    if (lcdOnline() && r?.screen) {
      const shape = r.screen.shape === "circle" ? "round" : "square";
      line = `● LCD online · ${r.screen.width}×${r.screen.height} ${shape}${r.realData ? "" : " · waiting for CAM data"}`;
    } else {
      line = "○ LCD offline: in NZXT CAM set Web Integration → Custom URL to http://localhost:5175";
    }
    if (lcdStatus.textContent !== line) lcdStatus.textContent = line;
    lcdStatus.classList.toggle("online", lcdOnline());
  };
  sync.onLcd = updateSaveUi;
  window.setInterval(updateSaveUi, 1000);

  const save = async () => {
    window.clearTimeout(typingTimer);
    settings = readForm();
    dash.applySettings(settings);
    saveState = "saving";
    updateSaveUi();
    const ok = await sync.save(settings);
    saveState = ok ? "waiting" : "failed";
    savedAt = performance.now();
    updateSaveUi();
  };
  saveBtn.addEventListener("click", () => void save());
  window.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void save();
    }
  });

  // Disabled fieldsets are left out of FormData, so keep their current values.
  const readForm = () => sanitize({ ...settings, ...Object.fromEntries(new FormData(form).entries()) });

  /** Preview only; nothing reaches the LCD until Save. */
  const preview = () => {
    const before = settings.screen;
    settings = readForm();
    dash.applySettings(settings);
    if (settings.screen !== before && settings.screen !== "auto") setPreviewSize(previewIndexFor(Number(settings.screen)));
    if (saveState !== "saving") saveState = "idle";
    updateVideoUi();
    updateSaveUi();
  };
  form.addEventListener("change", () => {
    preview();
    void rescan();
  });
  let typingTimer = 0;
  form.addEventListener("input", (e) => {
    if (!(e.target instanceof HTMLInputElement) || e.target.type !== "text") return;
    window.clearTimeout(typingTimer);
    typingTimer = window.setTimeout(preview, 250);
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    void save();
  });
  root.querySelector("#reset")!.addEventListener("click", () => {
    settings = { ...DEFAULT_SETTINGS };
    reflect();
    preview();
  });

  reflect();
  updateSaveUi();
  void rescan();

  const feed: DataFeed = new DataFeed({
    onStats: (s) => dash.setStats(s),
    onVram: (v) => dash.setVram(v),
  });
  if (env.forceMock || !env.hasNzxt) {
    feed.start("mock");
    source.textContent = "Preview uses simulated data.";
  } else {
    // Inside CAM: real data, falling back to simulated data if none arrives.
    feed.start("live", 3000);
    source.textContent = "Preview uses live data from CAM when available.";
  }
}
