/**
 * Settings model (shared through localStorage) and the settings page that CAM
 * shows for the URL without ?kraken=1.
 */
import { Dashboard } from "./dashboard";
import { DataFeed, fetchPersonal, type Env, type PersonalMedia } from "./data";

export type CarNumber = "1" | "3" | "33";
export type VideoMode = "off" | "background" | "showcase";

export interface Settings {
  carNumber: CarNumber;
  speed: "calm" | "race";
  unit: "C" | "F";
  /** Free text shown in the centre carousel. Stored locally only. */
  driverName: string;
  teamName: string;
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
  carNumber: "1",
  speed: "race",
  unit: "C",
  driverName: "",
  teamName: "",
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
    carNumber: pick(r.carNumber, CAR_NUMBERS, d.carNumber),
    speed: pick(r.speed, ["calm", "race"] as const, d.speed),
    unit: pick(r.unit, ["C", "F"] as const, d.unit),
    driverName: text(r.driverName),
    teamName: text(r.teamName),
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

export function saveSettings(s: Settings): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}

/** Fires when another page (the settings page) changes the stored settings. */
export function watchSettings(onChange: (s: Settings) => void): void {
  window.addEventListener("storage", (e) => {
    if (e.key === STORAGE_KEY || e.key === null) onChange(loadSettings());
  });
}

// ------------------------------------------------------------ settings page

const PREVIEW_SIZES = [
  { size: 240, round: false, label: "Kraken 240 \u25A2" },
  { size: 320, round: true, label: "Kraken Z 320 \u25EF" },
  { size: 640, round: true, label: "Elite 640 \u25EF" },
];

function segmented(name: string, legend: string, options: { value: string; label: string }[]): string {
  return `
  <fieldset class="field">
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

const fileName = (url: string | undefined) => (url ? decodeURIComponent(url.split("/personal/").pop() ?? url) : "");

export function initSettingsPage(root: HTMLElement, env: Env): void {
  document.body.classList.add("settings-page");
  let settings = loadSettings();

  root.innerHTML = `
  <main class="settings">
    <header>
      <h1><span class="stripe"></span>Pit Wall Rings</h1>
      <p>Kraken LCD dashboard settings. Changes save instantly and apply live to the LCD.</p>
    </header>
    <div class="cols">
      <form class="card" id="form" autocomplete="off">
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
        <p class="hint">Rotates in the centre with the race number, your logo and photo. Stored on this PC only.</p>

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

        <div class="row">
          <button type="button" id="reset">Reset to defaults</button>
          <span id="status" class="status" role="status"></span>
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

  // Default preview: the screen CAM reports, else the 320 round one.
  const camIndex = PREVIEW_SIZES.findIndex((p) => p.size === env.screen.width);
  sizeSelect.value = String(env.hasNzxt && camIndex >= 0 ? camIndex : 1);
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

  const showMedia = (media: PersonalMedia) => {
    dash.setMedia(media);
    const row = (label: string, url: string | undefined, missing: string) =>
      `<li><b>${label}</b> ${url ? `<code>${fileName(url)}</code>` : `<span class="muted">${missing}</span>`}</li>`;
    filesList.innerHTML =
      row("Logo", media.logo, "none (logo.png)") +
      row("Photo", media.photo, "none (center.png)") +
      row("Video", media.video, "none");
    showcaseBtn.disabled = !media.video;
  };
  const rescan = () => fetchPersonal().then(showMedia);
  void rescan();

  sizeSelect.addEventListener("change", () => {
    const p = PREVIEW_SIZES[Number(sizeSelect.value)]!;
    dash.setSize(p.size, p.size, p.round);
  });
  showcaseBtn.addEventListener("click", () => dash.playShowcase());

  const reflect = () => {
    for (const [name, value] of Object.entries(settings)) {
      const radio = form.querySelector<HTMLInputElement>(`input[type=radio][name="${name}"][value="${value}"]`);
      if (radio) radio.checked = true;
      const field = form.querySelector<HTMLInputElement>(`input[type=text][name="${name}"]`);
      if (field && document.activeElement !== field) field.value = String(value);
    }
  };
  reflect();

  let statusTimer = 0;
  const commit = (next: Settings) => {
    settings = next;
    dash.applySettings(settings);
    const ok = saveSettings(settings);
    status.textContent = ok ? "Saved" : "Could not save (storage blocked)";
    status.classList.toggle("error", !ok);
    window.clearTimeout(statusTimer);
    statusTimer = window.setTimeout(() => (status.textContent = ""), 1800);
  };
  const readForm = () => sanitize(Object.fromEntries(new FormData(form).entries()));

  form.addEventListener("change", () => {
    commit(readForm());
    void rescan();
  });
  // Text fields: save while typing (debounced) so the preview updates live.
  let typingTimer = 0;
  form.addEventListener("input", (e) => {
    if (!(e.target instanceof HTMLInputElement) || e.target.type !== "text") return;
    window.clearTimeout(typingTimer);
    typingTimer = window.setTimeout(() => commit(readForm()), 300);
  });
  form.addEventListener("submit", (e) => e.preventDefault());
  root.querySelector("#reset")!.addEventListener("click", () => {
    commit({ ...DEFAULT_SETTINGS });
    reflect();
  });
  // Keep in sync if settings change in another tab.
  watchSettings((s) => {
    settings = s;
    reflect();
    dash.applySettings(s);
  });

  const feed = new DataFeed(env, {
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
