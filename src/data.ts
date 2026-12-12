/**
 * Data layer: NZXT CAM hook, mock generator and VRAM polling.
 *
 * Everything that reaches the dashboard goes through `normalize()`, so mock
 * data exercises exactly the same parsing path as real CAM data.
 */
import type { Cpu, Gpu, MonitoringData, Shape } from "@nzxt/web-integrations-types/v1";

// ---------------------------------------------------------------- environment

export interface ScreenInfo {
  width: number;
  height: number;
  shape: Shape;
  targetFps: number;
}

export interface Env {
  params: URLSearchParams;
  /** ?kraken=1: CAM's LCD view. */
  isKraken: boolean;
  /** ?mock=1 (or ?demo=1): always use generated data. */
  forceMock: boolean;
  /**
   * ?demo=1: public demo. Generated data, default settings, and no requests to
   * the local server (no shared settings, no personal media). Used for the
   * README screenshots and the live demo link.
   */
  demo: boolean;
  /** window.nzxt.v1 existed when the page loaded (i.e. we are inside CAM). */
  hasNzxt: boolean;
  screen: ScreenInfo;
}

const num = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;
const posNum = (v: unknown): number | undefined => {
  const n = num(v);
  return n !== undefined && n > 0 ? n : undefined;
};
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Reads window.nzxt.v1 (width, height, shape, targetFps) BEFORE anything
 * replaces window.nzxt. ?size= / ?shape= / ?fps= override it for testing.
 */
export function readEnv(): Env {
  const params = new URLSearchParams(location.search);
  const v1 = window.nzxt?.v1;

  const sizeParam = posNum(Number(params.get("size")));
  const size = sizeParam !== undefined ? clamp(Math.round(sizeParam), 120, 2000) : undefined;
  const width = size ?? posNum(v1?.width) ?? 320;
  const height = size ?? posNum(v1?.height) ?? width;

  const shapeParam = params.get("shape");
  const shape: Shape =
    shapeParam === "circle" || shapeParam === "square"
      ? shapeParam
      : v1?.shape === "circle" || v1?.shape === "square"
        ? v1.shape
        : width <= 240
          ? "square"
          : "circle";

  const fpsParam = posNum(Number(params.get("fps")));
  const targetFps = clamp(Math.round(fpsParam ?? posNum(v1?.targetFps) ?? 30), 1, 60);

  const demo = params.get("demo") === "1";
  return {
    params,
    isKraken: params.get("kraken") === "1",
    forceMock: demo || params.get("mock") === "1",
    demo,
    hasNzxt: !!v1,
    screen: { width, height, shape, targetFps },
  };
}

// ---------------------------------------------------------------- normalized data

/** What the dashboard renders. Any field may be undefined ("--"). */
export interface Stats {
  cpuLoad?: number; // 0..1
  gpuLoad?: number; // 0..1
  ramUsed?: number; // 0..1
  cpuTemp?: number; // C
  gpuTemp?: number; // C
  liquidTemp?: number; // C
}

export interface Vram {
  usedMiB: number;
  totalMiB: number;
}

export interface DataSink {
  onStats(stats: Stats): void;
  onVram(vram: Vram | undefined): void;
}

/** Discrete GPU first (name contains "NVIDIA"), else the busiest one. */
export function pickGpu(gpus: Gpu[] | undefined): Gpu | undefined {
  if (!Array.isArray(gpus) || gpus.length === 0) return undefined;
  const nvidia = gpus.find((g) => typeof g?.name === "string" && /nvidia/i.test(g.name));
  if (nvidia) return nvidia;
  return gpus.reduce<Gpu | undefined>((best, g) => {
    if (!g) return best;
    if (!best) return g;
    return (num(g.load) ?? -1) > (num(best.load) ?? -1) ? g : best;
  }, undefined);
}

function cpuStats(cpus: Cpu[] | undefined): { load?: number; temp?: number } {
  if (!Array.isArray(cpus)) return {};
  const loads = cpus.map((c) => num(c?.load)).filter((v): v is number => v !== undefined);
  const temps = cpus.map((c) => num(c?.temperature)).filter((v): v is number => v !== undefined);
  return {
    load: loads.length ? loads.reduce((a, b) => a + b, 0) / loads.length : undefined,
    temp: temps.length ? Math.max(...temps) : undefined,
  };
}

const unit = (v: number | undefined) => (v === undefined ? undefined : clamp(v, 0, 1));

export function normalize(data: MonitoringData | undefined): Stats {
  if (!data || typeof data !== "object") return {};
  const cpu = cpuStats(data.cpus);
  const gpu = pickGpu(data.gpus);
  const total = posNum(data.ram?.totalSize);
  const inUse = num(data.ram?.inUse);
  return {
    cpuLoad: unit(cpu.load),
    cpuTemp: cpu.temp,
    gpuLoad: unit(num(gpu?.load)),
    gpuTemp: num(gpu?.temperature),
    ramUsed: total !== undefined && inUse !== undefined ? unit(inUse / total) : undefined,
    liquidTemp: num(data.kraken?.liquidTemperature),
  };
}

// ---------------------------------------------------------------- NZXT hook

/**
 * Registers the CAM callback. If CAM already created window.nzxt.v1, only the
 * callback is added to that same object, so its width/height/shape/targetFps
 * stay intact. If it hasn't yet, nothing else is written: made-up dimensions
 * here could mask the real ones CAM fills in later.
 */
export function installNzxtHook(onData: (data: MonitoringData) => void): void {
  const nzxt = (window.nzxt ??= {});
  if (nzxt.v1) nzxt.v1.onMonitoringDataUpdate = onData;
  else nzxt.v1 = { onMonitoringDataUpdate: onData } as NonNullable<typeof nzxt.v1>;
}

/** Screen info CAM has provided so far (it may arrive after the page loads). */
export function camScreen(): Partial<ScreenInfo> | undefined {
  const v1 = window.nzxt?.v1;
  const width = posNum(v1?.width);
  const height = posNum(v1?.height);
  if (!width || !height) return undefined;
  return {
    width,
    height,
    shape: v1?.shape === "circle" || v1?.shape === "square" ? v1.shape : undefined,
    targetFps: posNum(v1?.targetFps),
  };
}

/** Plain copy of window.nzxt.v1 for diagnostics (no functions). */
export function camSnapshot(): Record<string, unknown> | null {
  const v1 = window.nzxt?.v1;
  if (!v1) return null;
  return { width: v1.width, height: v1.height, shape: v1.shape, targetFps: v1.targetFps };
}

export type ScreenSetting = "auto" | "240" | "320" | "640";

/**
 * Which screen to draw for. Order: ?size= (testing) > the Screen setting >
 * CAM's window.nzxt.v1 > the viewport (LCD view only) > 320.
 */
export function resolveScreen(
  env: Env,
  setting: ScreenSetting,
  lcdView: boolean,
): ScreenInfo & { source: "url" | "setting" | "cam" | "viewport" | "default" } {
  const cam = camScreen();
  const fps = clamp(Math.round(posNum(Number(env.params.get("fps"))) ?? cam?.targetFps ?? 30), 1, 60);
  const shapeFor = (w: number): Shape => (w <= 240 ? "square" : "circle");
  const shapeParam = env.params.get("shape");

  if (env.params.get("size")) return { ...env.screen, targetFps: fps, source: "url" };
  if (setting !== "auto") {
    const s = Number(setting);
    return { width: s, height: s, shape: shapeFor(s), targetFps: fps, source: "setting" };
  }
  if (cam?.width && cam.height) {
    return { width: cam.width, height: cam.height, shape: cam.shape ?? shapeFor(cam.width), targetFps: fps, source: "cam" };
  }
  if (lcdView && window.innerWidth > 0 && window.innerHeight > 0) {
    const s = Math.min(window.innerWidth, window.innerHeight);
    const shape = shapeParam === "circle" || shapeParam === "square" ? shapeParam : shapeFor(s);
    return { width: s, height: s, shape, targetFps: fps, source: "viewport" };
  }
  return { ...env.screen, targetFps: fps, source: "default" };
}

// ---------------------------------------------------------------- local helper

/** The local server (server/server.mjs) when the page itself is hosted elsewhere. */
export const LOCAL_HELPER = "http://127.0.0.1:5175/";

/**
 * Base URL for /api/* and /personal/*. Same origin when the page comes from
 * server.mjs or Vite on this PC; otherwise (e.g. GitHub Pages) the local
 * helper, which supplies VRAM and personal media that a static host cannot.
 */
export function apiBase(): string {
  return isLocalHost() ? new URL("./", location.href).href : LOCAL_HELPER;
}

/** The page itself is served from this PC (server.mjs or Vite), not a public host. */
export function isLocalHost(): boolean {
  return ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
}

// ---------------------------------------------------------------- VRAM polling

/** Polls api/vram once a second (never overlapping). Returns a stop function. */
export function pollVram(onVram: (v: Vram | undefined) => void): () => void {
  let stopped = false;
  let timer: number | undefined;
  const url = apiBase() + "api/vram";

  const tick = async () => {
    const ctrl = new AbortController();
    const timeout = window.setTimeout(() => ctrl.abort(), 2500);
    let result: Vram | undefined;
    try {
      const res = await fetch(url, { cache: "no-store", signal: ctrl.signal });
      const json: unknown = await res.json();
      const used = num((json as Record<string, unknown>)?.usedMiB);
      const total = posNum((json as Record<string, unknown>)?.totalMiB);
      if (used !== undefined && total !== undefined) result = { usedMiB: used, totalMiB: total };
    } catch {
      // Server not running, nvidia-smi missing, or not JSON: show "--".
    } finally {
      window.clearTimeout(timeout);
    }
    if (stopped) return;
    onVram(result);
    timer = window.setTimeout(tick, 1000);
  };

  void tick();
  return () => {
    stopped = true;
    window.clearTimeout(timer);
  };
}

// ---------------------------------------------------------------- personal media

/** Files found in public/personal/ (absolute URLs). See server/personal.mjs. */
export interface PersonalMedia {
  logo?: string;
  photo?: string;
  video?: string;
}

/** Asks the local server (or the local helper) which personal files exist, live. */
async function fetchServerPersonal(): Promise<PersonalMedia> {
  const base = apiBase();
  const ctrl = new AbortController();
  const timeout = window.setTimeout(() => ctrl.abort(), 2500);
  try {
    const res = await fetch(base + "api/personal", { cache: "no-store", signal: ctrl.signal });
    const json = (await res.json()) as Record<string, unknown>;
    const url = (v: unknown) => (typeof v === "string" && v ? new URL(v, base).href : undefined);
    return { logo: url(json.logo), photo: url(json.photo), video: url(json.video) };
  } catch {
    // No helper running: the bundled manifest below covers this.
    return {};
  } finally {
    window.clearTimeout(timeout);
  }
}

/** The manifest staged into dist/ by `npm run build` (scripts/stage-personal.mjs). */
async function fetchBundledPersonal(): Promise<PersonalMedia> {
  const ctrl = new AbortController();
  const timeout = window.setTimeout(() => ctrl.abort(), 2500);
  try {
    const res = await fetch(new URL("personal/manifest.json", location.href), {
      cache: "no-store",
      signal: ctrl.signal,
    });
    const json = (await res.json()) as Record<string, unknown>;
    const url = (v: unknown) => (typeof v === "string" && v ? new URL(v, location.href).href : undefined);
    return { logo: url(json.logo), photo: url(json.photo), video: url(json.video) };
  } catch {
    return {};
  } finally {
    window.clearTimeout(timeout);
  }
}

/**
 * Personal media from both sources: the manifest published with the build
 * (works on GitHub Pages with no server at all) plus the local server's live
 * scan (fresher when it runs; e.g. a video just re-encoded). Live wins.
 */
export async function fetchPersonal(): Promise<PersonalMedia> {
  const [bundled, live] = await Promise.all([fetchBundledPersonal(), fetchServerPersonal()]);
  return {
    logo: live.logo ?? bundled.logo,
    photo: live.photo ?? bundled.photo,
    video: live.video ?? bundled.video,
  };
}

// ---------------------------------------------------------------- mock data

const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
/** Returns v, or undefined with probability p (CAM can omit any number). */
const maybe = <T>(v: T, p = 0.03): T | undefined => (Math.random() < p ? undefined : v);

/** Smooth random walk that chases a target which jumps every few seconds. */
class Walk {
  value: number;
  private target: number;
  private holdTicks = 0;
  constructor(
    private readonly pickTarget: () => number,
    private readonly follow: number,
    private readonly jitter: number,
  ) {
    this.target = pickTarget();
    this.value = this.target;
  }
  step(): number {
    if (--this.holdTicks <= 0) {
      this.target = this.pickTarget();
      this.holdTicks = Math.round(rand(3, 10));
    }
    this.value += (this.target - this.value) * this.follow + rand(-1, 1) * this.jitter;
    return this.value;
  }
}

/** Mostly light load with occasional heavy bursts, like a real desktop. */
const loadTarget = () => (Math.random() < 0.3 ? rand(0.65, 1) : Math.pow(Math.random(), 1.8) * 0.6);

export class MockGenerator {
  private cpuLoad = new Walk(loadTarget, 0.35, 0.03);
  private gpuLoad = new Walk(loadTarget, 0.3, 0.03);
  private ramFrac = new Walk(() => rand(0.35, 0.92), 0.12, 0.004);
  private cpuTemp = 45;
  private gpuTemp = 40;
  private liquid = 29;
  private vramUsed = 2400;
  private readonly ramTotal = 32768;
  private readonly vramTotal = 16311;

  monitoring(): MonitoringData {
    const cpuLoad = clamp(this.cpuLoad.step(), 0.01, 1);
    const gpuLoad = clamp(this.gpuLoad.step(), 0, 1);
    const ramFrac = clamp(this.ramFrac.step(), 0.2, 0.98);
    this.cpuTemp += (34 + 60 * cpuLoad - this.cpuTemp) * 0.22 + rand(-0.6, 0.6);
    this.gpuTemp += (31 + 55 * gpuLoad - this.gpuTemp) * 0.15 + rand(-0.4, 0.4);
    this.liquid += (27 + 10 * ((cpuLoad + gpuLoad) / 2) - this.liquid) * 0.03 + rand(-0.05, 0.05);
    this.vramUsed += (900 + gpuLoad * 13800 - this.vramUsed) * 0.12 + rand(-40, 40);

    const cpu = {
      name: "Mock CPU 16-Core",
      manufacturer: "Mock",
      codeName: "Mock",
      socket: "Mock",
      load: maybe(cpuLoad),
      numCores: 16,
      numThreads: 32,
      temperature: maybe(this.cpuTemp),
      minTemperature: 30,
      maxTemperature: 95,
      frequency: maybe(3600 + cpuLoad * 1800),
      minFrequency: 800,
      maxFrequency: 5700,
      stockFrequency: 4500,
      fanSpeed: maybe(800 + cpuLoad * 1200),
      minFanSpeed: 0,
      maxFanSpeed: 2400,
      tdp: 170,
      power: maybe(25 + cpuLoad * 150),
    } satisfies Cpu;

    const gpu = (name: string, load: number, temp: number): Gpu => ({
      name,
      load: maybe(load),
      temperature: maybe(temp),
      minTemperature: 30,
      maxTemperature: 90,
      frequency: maybe(300 + load * 2500),
      minFrequency: 200,
      maxFrequency: 3000,
      stockFrequency: 2500,
      fanSpeed: maybe(load > 0.3 ? 900 + load * 1500 : 0),
      minFanSpeed: 0,
      maxFanSpeed: 3000,
      power: maybe(15 + load * 260),
    });

    return {
      cpus: [cpu],
      // Integrated GPU listed first, as CAM sometimes does: the picker must skip it.
      gpus: [
        gpu("Integrated Graphics", rand(0, 0.05), this.cpuTemp - 3),
        gpu("NVIDIA GeForce (mock)", gpuLoad, this.gpuTemp),
      ],
      ram: { totalSize: maybe(this.ramTotal, 0.01), inUse: maybe(ramFrac * this.ramTotal), modules: [] },
      kraken: { liquidTemperature: maybe(this.liquid) },
    };
  }

  vram(): Vram | undefined {
    if (Math.random() < 0.02) return undefined; // occasional endpoint error
    return { usedMiB: clamp(this.vramUsed, 300, this.vramTotal), totalMiB: this.vramTotal };
  }
}

// ---------------------------------------------------------------- feed

export type FeedMode =
  /** Generated data only (?mock=1). */
  | "mock"
  /** CAM data + /api/vram. */
  | "live"
  /** Mock until CAM sends real data, then switch to live. */
  | "auto";

/**
 * Wires a data source to the sink. In "live" mode `fallbackMockMs` starts mock
 * data if CAM has not sent anything by then (used by the settings preview);
 * real data always wins as soon as it arrives.
 */
export class DataFeed {
  private readonly gen = new MockGenerator();
  private mockTimer: number | undefined;
  private stopVram: (() => void) | undefined;
  /** True once NZXT CAM itself has sent monitoring data. */
  realSeen = false;

  constructor(private readonly sink: DataSink) {}

  start(mode: FeedMode, fallbackMockMs?: number): void {
    if (mode === "mock") {
      this.startMock();
      return;
    }
    installNzxtHook((data) => this.onReal(data));
    if (mode === "auto") {
      this.startMock();
    } else {
      this.startRealVram();
      if (fallbackMockMs) {
        window.setTimeout(() => {
          if (!this.realSeen) this.startMock();
        }, fallbackMockMs);
      }
    }
  }

  private onReal(data: MonitoringData): void {
    if (!this.realSeen) {
      this.realSeen = true;
      if (this.mockTimer !== undefined) {
        window.clearInterval(this.mockTimer);
        this.mockTimer = undefined;
        this.startRealVram();
      }
    }
    this.sink.onStats(normalize(data));
  }

  private startRealVram(): void {
    this.stopVram?.();
    this.stopVram = pollVram((v) => this.sink.onVram(v));
  }

  private startMock(): void {
    this.stopVram?.();
    this.stopVram = undefined;
    const tick = () => {
      this.sink.onStats(normalize(this.gen.monitoring()));
      this.sink.onVram(this.gen.vram());
    };
    tick();
    this.mockTimer = window.setInterval(tick, 1000);
  }
}
