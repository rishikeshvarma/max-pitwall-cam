/**
 * "Pit Wall Rings" dashboard: one inline SVG (plus an optional <video> behind
 * it), animated only through CSS `transform` and `opacity` written from a
 * single requestAnimationFrame loop capped to the target FPS.
 *
 * Geometry lives in a fixed 1000x1000 viewBox centred on (0,0), so the same
 * markup scales to 240, 320 and 640 px screens. Everything that matters sits
 * inside a radius of 500 (the inscribed circle on round screens).
 */
import { carMarkup } from "./car";
import type { PersonalMedia, Stats, Vram } from "./data";
import type { Settings, VideoMode } from "./settings";

const RED = "#E10600";
const YELLOW = "#FFC906";
const BLUE = "#2F7BFF";

/** Ring radii, outside to inside. */
const RINGS = { cpu: 474, gpu: 448, ram: 422, vram: 396 } as const;
type GaugeKey = keyof typeof RINGS;
const GAUGE_KEYS = Object.keys(RINGS) as GaugeKey[];
const RING_W = 17;
/** Dashed-track rotation, degrees per second (sign = direction). */
const TRACK_SPEED: Record<GaugeKey, number> = { cpu: 7, gpu: -5, ram: 3.5, vram: -6.5 };
const TRACK_DASHES: Record<GaugeKey, number> = { cpu: 96, gpu: 84, ram: 72, vram: 60 };

const PULSE_R = 381;
const CAR_R = 468;
/** Lap time in seconds at 0% and 100% CPU load. */
const LAP_IDLE = 16;
const LAP_FULL = 2.6;
const GAUGE_EASE_MS = 800;
const PULSE_MS = 950;

/** Shift lights across the top, driven by CPU load. */
const REV_COUNT = 11;
const REV_R = 330;
const REV_SPAN = 50;
const REV_DOT = 11;
const revColor = (i: number) => (i < 3 ? "y" : i < 7 ? "r" : "b");

/** Text sizes in viewBox units (1000 = screen width). Minimum is 70 (7%). */
const VALUE_SIZE = 98;
const SMALL_SIZE = 70;
const NUMBER_SIZE = 250;
/** Usable width for centre text lines. */
const CENTRE_W = 620;

const SLIDE_MS = 6000;
const SPEED_MULT: Record<Settings["speed"], number> = { calm: 0.5, race: 1 };
/** Opacity of the dark overlay when the video plays behind the gauges. */
const OVERLAY: Record<Settings["videoLevel"], number> = { subtle: 0.8, medium: 0.64, bright: 0.48 };
const FIT: Record<Settings["videoFit"], string> = { left: "0% 50%", center: "50% 50%", right: "100% 50%" };

/** Background light streaks (motion-blurred track lights). */
const STREAKS = [
  { y: -300, len: 420, w: 4, speed: 520, color: "blue" },
  { y: -190, len: 260, w: 2.5, speed: 760, color: "white" },
  { y: -40, len: 520, w: 5, speed: 420, color: "blue" },
  { y: 60, len: 300, w: 2.5, speed: 880, color: "blue" },
  { y: 200, len: 380, w: 3.5, speed: 600, color: "red" },
  { y: 320, len: 460, w: 4, speed: 480, color: "blue" },
] as const;

let instances = 0;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const approach = (v: number, target: number, step: number) =>
  v < target ? Math.min(target, v + step) : Math.max(target, v - step);
const rad = (deg: number) => (deg * Math.PI) / 180;
const polar = (r: number, deg: number) => [r * Math.sin(rad(deg)), -r * Math.cos(rad(deg))] as const;
const f = (n: number) => n.toFixed(1);

/** Clockwise arc between two angles (0 = 12 o'clock). */
function arcPath(r: number, fromDeg: number, toDeg: number): string {
  const [x1, y1] = polar(r, fromDeg);
  const [x2, y2] = polar(r, toDeg);
  const large = toDeg - fromDeg > 180 ? 1 : 0;
  return `M${f(x1)} ${f(y1)} A${r} ${r} 0 ${large} 1 ${f(x2)} ${f(y2)}`;
}

/** Half of a ring from 12 o'clock to 6 o'clock, through the left or right side. */
const halfRing = (r: number, side: "left" | "right") =>
  `M0 ${-r} A${r} ${r} 0 0 ${side === "left" ? 0 : 1} 0 ${r}`;

type Level = "" | "warn" | "hot";
const pctLevel = (v: number | undefined): Level => (v === undefined ? "" : v > 0.9 ? "hot" : v > 0.7 ? "warn" : "");
const tempLevel = (c: number | undefined): Level => (c === undefined ? "" : c > 85 ? "hot" : c > 70 ? "warn" : "");

/** A text node that is only written when its string actually changes. */
class TextSlot {
  private readonly node: Text;
  private value: string;
  constructor(el: Element) {
    if (!(el.firstChild instanceof Text)) el.textContent = "";
    if (!el.firstChild) el.appendChild(document.createTextNode(""));
    this.node = el.firstChild as Text;
    this.value = this.node.data;
  }
  set(v: string): void {
    if (v !== this.value) {
      this.value = v;
      this.node.data = v;
    }
  }
}

/** Writes style.transform / style.opacity only when the value moved. */
class Animated {
  private rot = NaN;
  private tx = NaN;
  private alpha = NaN;
  constructor(readonly el: SVGElement | HTMLElement) {}
  rotate(deg: number): void {
    const d = Math.round(deg * 100) / 100;
    if (d !== this.rot) {
      this.rot = d;
      this.el.style.transform = `rotate(${d}deg)`;
    }
  }
  translate(x: number, y: number): void {
    const v = Math.round(x);
    if (v !== this.tx) {
      this.tx = v;
      this.el.style.transform = `translate(${v}px, ${y}px)`;
    }
  }
  opacity(a: number): void {
    const v = Math.round(a * 100) / 100;
    if (v !== this.alpha) {
      this.alpha = v;
      this.el.style.opacity = String(v);
    }
  }
}

interface Gauge {
  group: SVGGElement;
  track: Animated;
  /** First half (0-50%): left half-ring, clipped to the right side. */
  a: Animated;
  /** Second half (50-100%): right half-ring, clipped to the left side. */
  b: Animated;
  /** Bright dot on the leading edge. */
  head: Animated;
  trackAngle: number;
  from: number;
  to: number;
  shown: number;
  t0: number;
  animating: boolean;
  level: Level | "nodata";
}

type SlideKey = "number" | "driver" | "time" | "logo" | "team" | "photo";
const SLIDE_ORDER: SlideKey[] = ["number", "driver", "time", "logo", "team", "photo"];

export interface DashboardOptions {
  width: number;
  height: number;
  /** Clip to a circle (browser preview of round screens). */
  round: boolean;
  fps: number;
  settings: Settings;
}

export class Dashboard {
  readonly el: HTMLDivElement;
  private readonly svg: SVGSVGElement;
  private readonly video: HTMLVideoElement;
  private readonly gauges = {} as Record<GaugeKey, Gauge>;
  private readonly text: Record<string, TextSlot> = {};
  private readonly levelEls: Record<string, { el: Element; level: Level }> = {};
  private readonly carOrbit: Animated;
  private readonly trail: Animated;
  private readonly pulse: Animated;
  private readonly revs: Animated[];
  private readonly streaks: { anim: Animated; x: number; y: number; len: number; speed: number }[];
  private readonly streakLayer: Animated;
  private readonly plate: Animated;
  private readonly bgRect: SVGRectElement;
  private readonly svgAnim: Animated;
  private readonly videoAnim: Animated;
  private readonly slides: Record<SlideKey, { group: SVGGElement; anim: Animated; alpha: number }>;
  private readonly numberEls: Element[];
  private readonly carNumberEl: Element;
  private clockEls?: { v: SVGTextElement; vs: SVGTextElement; date: SVGTextElement };

  private settings: Settings;
  private media: PersonalMedia = {};
  private brokenImages = new Set<string>();
  private stats: Stats = {};
  private vram: Vram | undefined;
  private fps: number;
  private speedMult = 1;

  private carAngle = 0;
  private carSpeed = 360 / LAP_IDLE; // deg/s, eased toward the target
  private trailAlpha = 0.3;
  private pulseT0 = -1;

  private activeSlides: SlideKey[] = ["number"];
  private slideIndex = 0;
  private slideT0 = 0;

  /** "video" = showcase playing full screen. */
  private phase: "dash" | "video" = "dash";
  private videoKey = "";
  private videoFailed = false;
  private nextShowcase = 0;
  private showcaseStart = 0;
  private svgAlpha = 1;
  private videoAlpha = 0;

  private raf = 0;
  private lastFrame = 0;
  private running = false;

  constructor(opts: DashboardOptions) {
    const n = ++instances;
    const id = (s: string) => `pw${n}-${s}`;
    this.settings = opts.settings;
    this.fps = opts.fps;

    this.el = document.createElement("div");
    this.el.className = "stage";
    this.video = document.createElement("video");
    this.video.className = "bg-video";
    this.video.muted = true;
    this.video.defaultMuted = true;
    this.video.playsInline = true;
    this.video.preload = "auto";
    this.video.disablePictureInPicture = true;
    this.video.setAttribute("muted", "");
    this.video.setAttribute("playsinline", "");
    this.video.addEventListener("ended", this.onVideoEnded);
    this.video.addEventListener("error", this.onVideoError);
    this.el.append(this.video);
    this.el.insertAdjacentHTML("beforeend", buildSvg(id, opts.settings.carNumber));
    this.svg = this.el.querySelector("svg")!;
    this.svgAnim = new Animated(this.svg);
    this.videoAnim = new Animated(this.video);
    this.videoAnim.opacity(0);
    this.setSize(opts.width, opts.height, opts.round);

    const q = <T extends Element>(sel: string) => this.svg.querySelector<T>(sel)!;

    for (const key of GAUGE_KEYS) {
      const group = q<SVGGElement>(`[data-gauge="${key}"]`);
      const sub = (sel: string) => new Animated(group.querySelector<SVGElement>(sel)!);
      this.gauges[key] = {
        group,
        track: sub(".track"),
        a: sub("[data-half=a]"),
        b: sub("[data-half=b]"),
        head: sub(".head"),
        trackAngle: Math.random() * 360,
        from: 0,
        to: 0,
        shown: 0,
        t0: 0,
        animating: false,
        level: "",
      };
      this.setGaugeLevel(this.gauges[key], "nodata");
      this.drawGauge(this.gauges[key]);
    }

    this.svg.querySelectorAll("[data-text]").forEach((el) => {
      this.text[el.getAttribute("data-text")!] = new TextSlot(el);
    });
    this.svg.querySelectorAll("[data-level]").forEach((el) => {
      this.levelEls[el.getAttribute("data-level")!] = { el, level: "" };
    });

    this.carOrbit = new Animated(q<SVGGElement>(".car-orbit"));
    this.trail = new Animated(q<SVGGElement>(".trail"));
    this.pulse = new Animated(q<SVGGElement>(".pulse"));
    this.pulse.opacity(0);
    this.revs = Array.from(this.svg.querySelectorAll<SVGElement>(".rev"), (el) => new Animated(el));
    this.streakLayer = new Animated(q<SVGGElement>(".streaks"));
    this.streaks = Array.from(this.svg.querySelectorAll<SVGElement>(".streak"), (el, i) => {
      const s = STREAKS[i]!;
      return { anim: new Animated(el), x: -500 + Math.random() * (1000 + s.len), y: s.y, len: s.len, speed: s.speed };
    });
    this.plate = new Animated(q<SVGElement>(".plate"));
    this.bgRect = q<SVGRectElement>(".bg");
    this.numberEls = Array.from(this.svg.querySelectorAll("[data-race-number]"));
    this.carNumberEl = q("[data-car-number]");
    this.clockEls = {
      v: q('[data-text="time-v"]'),
      vs: q('[data-text="time-vs"]'),
      date: q('[data-text="time-date"]'),
    };

    this.slides = {} as Dashboard["slides"];
    for (const key of SLIDE_ORDER) {
      const group = q<SVGGElement>(`[data-slide="${key}"]`);
      this.slides[key] = { group, anim: new Animated(group), alpha: key === "number" ? 1 : 0 };
      this.slides[key].anim.opacity(this.slides[key].alpha);
    }
    for (const key of ["logo", "photo"] as const) {
      const image = this.slides[key].group.querySelector("image")!;
      image.addEventListener("error", () => {
        const href = image.getAttribute("href");
        if (href) this.brokenImages.add(href);
        this.refreshSlides();
      });
    }

    this.applySettings(opts.settings);
    this.renderStats();
    this.renderVram();
    this.renderClock();
  }

  // ------------------------------------------------------------ public API

  setSize(width: number, height: number, round: boolean): void {
    this.el.style.width = `${width}px`;
    this.el.style.height = `${height}px`;
    this.el.classList.toggle("round", round);
    this.svg.setAttribute("width", String(width));
    this.svg.setAttribute("height", String(height));
  }

  setFps(fps: number): void {
    this.fps = fps;
  }

  setStats(stats: Stats): void {
    this.stats = stats;
    this.setGauge("cpu", stats.cpuLoad);
    this.setGauge("gpu", stats.gpuLoad);
    this.setGauge("ram", stats.ramUsed);
    this.renderStats();
    this.pulseT0 = performance.now();
  }

  setVram(vram: Vram | undefined): void {
    this.vram = vram;
    this.setGauge("vram", vram ? vram.usedMiB / vram.totalMiB : undefined);
    this.renderVram();
  }

  /** Logo, photo and video found in public/personal/. */
  setMedia(media: PersonalMedia): void {
    if (media.video !== this.media.video) this.videoFailed = false;
    this.media = media;
    for (const key of ["logo", "photo"] as const) {
      const image = this.slides[key].group.querySelector("image")!;
      const href = media[key] ?? "";
      if ((image.getAttribute("href") ?? "") !== href) {
        if (href) image.setAttribute("href", href);
        else image.removeAttribute("href");
      }
    }
    this.refreshSlides();
    this.syncVideo();
  }

  applySettings(settings: Settings): void {
    // A new video mode takes effect at once, even in the middle of a showcase.
    const modeChanged = !!this.settings && settings.video !== this.settings.video;
    this.settings = settings;
    if (modeChanged && this.phase === "video") this.endShowcase();
    this.speedMult = SPEED_MULT[settings.speed] ?? 1;
    for (const el of this.numberEls) if (el.textContent !== settings.carNumber) el.textContent = settings.carNumber;
    if (this.carNumberEl.textContent !== settings.carNumber) this.carNumberEl.textContent = settings.carNumber;
    this.setTitle("driver", splitFirst(settings.driverName.toUpperCase()));
    this.setTitle("team", splitBalanced(settings.teamName.toUpperCase()));
    this.refreshSlides();
    this.syncVideo();
    this.renderStats();
  }

  /** Milliseconds until the next automatic showcase, or undefined if none is scheduled. */
  nextShowcaseIn(): number | undefined {
    if (this.videoMode() !== "showcase") return undefined;
    if (this.phase === "video") return 0;
    return Math.max(0, this.nextShowcase - performance.now());
  }

  /** True while the showcase video covers the screen. */
  get showcasePlaying(): boolean {
    return this.phase === "video";
  }

  /** Plays the video full screen once, then returns to the dashboard. */
  playShowcase(): void {
    if (!this.media.video || this.videoFailed) return;
    this.loadVideo();
    this.phase = "video";
    this.showcaseStart = performance.now();
    this.video.loop = false;
    try {
      this.video.currentTime = 0;
    } catch {
      // Not seekable yet: it starts from the beginning anyway.
    }
    this.playVideo();
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    document.addEventListener("visibilitychange", this.onVisibility);
    if (!document.hidden) this.resume();
  }

  stop(): void {
    this.running = false;
    document.removeEventListener("visibilitychange", this.onVisibility);
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.video.pause();
  }

  destroy(): void {
    this.stop();
    this.unloadVideo();
    this.el.remove();
  }

  // ------------------------------------------------------------ loop

  private onVisibility = () => {
    if (document.hidden) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
      this.video.pause();
    } else if (this.running) {
      if (this.wantsVideoPlaying()) this.playVideo();
      this.resume();
    }
  };

  private resume(): void {
    cancelAnimationFrame(this.raf);
    this.lastFrame = 0;
    this.raf = requestAnimationFrame(this.frame);
  }

  /** One rAF loop, throttled to targetFps. */
  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const interval = 1000 / this.fps;
    if (this.lastFrame === 0) {
      this.lastFrame = now;
      this.render(now, 1 / this.fps);
      return;
    }
    const elapsed = now - this.lastFrame;
    if (elapsed < interval - 1) return;
    // Keep the cadence locked to the interval even when frames arrive late.
    this.lastFrame = now - (elapsed % interval);
    // Animations compare against times taken with performance.now() (data
    // arrival, slide changes). The rAF timestamp can lag behind that clock,
    // especially in off-screen renderers like CAM's, so use the same clock.
    this.render(performance.now(), Math.min(elapsed, 250) / 1000);
  };

  private render(now: number, dt: number): void {
    this.renderVideo(now, dt);
    // Nothing below is visible while the showcase video covers the screen.
    if (this.svgAlpha === 0) return;

    const k = this.speedMult;

    for (const key of GAUGE_KEYS) {
      const g = this.gauges[key];
      g.trackAngle = (g.trackAngle + TRACK_SPEED[key] * k * dt + 360) % 360;
      g.track.rotate(g.trackAngle);
      if (g.animating) {
        const p = clamp01((now - g.t0) / GAUGE_EASE_MS);
        const e = 1 - Math.pow(1 - p, 3);
        g.shown = g.from + (g.to - g.from) * e;
        if (p >= 1) g.animating = false;
        this.drawGauge(g);
      }
    }

    // Car: lap speed follows CPU load, eased so it accelerates like a car.
    const load = this.stats.cpuLoad ?? 0.1;
    const target = 360 / (LAP_IDLE + (LAP_FULL - LAP_IDLE) * load);
    this.carSpeed += (target - this.carSpeed) * (1 - Math.exp(-dt / 0.7));
    this.carAngle = (this.carAngle + this.carSpeed * k * dt) % 360;
    this.carOrbit.rotate(this.carAngle);
    this.trailAlpha += (0.3 + 0.7 * load - this.trailAlpha) * (1 - Math.exp(-dt / 0.5));
    this.trail.opacity(this.trailAlpha);

    // Shift lights follow the eased CPU gauge; flash at the limiter.
    const rev = this.gauges.cpu.shown;
    const lit = Math.round(rev * REV_COUNT);
    const limiter = rev > 0.97 && Math.floor(now / 120) % 2 === 0;
    this.revs.forEach((r, i) => r.opacity(limiter ? 0.15 : i < lit ? 1 : 0.15));

    // Light streaks drift past, faster when the CPU is busy.
    const streakSpeed = k * (0.6 + 0.8 * load);
    for (const s of this.streaks) {
      s.x -= s.speed * streakSpeed * dt;
      if (s.x < -500 - s.len) s.x = 500 + Math.random() * 300;
      s.anim.translate(s.x, s.y);
    }

    // Energy pulse: one sweep around the inner ring per data update.
    if (this.pulseT0 >= 0) {
      const p = (now - this.pulseT0) / PULSE_MS;
      if (p >= 1 || p < 0) {
        this.pulse.opacity(0);
        this.pulseT0 = -1;
      } else {
        this.pulse.rotate(360 * (1 - Math.pow(1 - p, 2)));
        this.pulse.opacity(p < 0.65 ? 1 : 1 - (p - 0.65) / 0.35);
      }
    }

    // Centre clock: current time and date (updated on the minute).
    this.renderClock();

    // Centre carousel: number, driver, time, logo, team, photo.
    if (this.activeSlides.length > 1 && now - this.slideT0 > SLIDE_MS) {
      this.slideIndex = (this.slideIndex + 1) % this.activeSlides.length;
      this.slideT0 = now;
    }
    // Fade the old slide out completely before the new one fades in, so two
    // titles never overlap.
    const current = this.activeSlides[this.slideIndex] ?? "number";
    const othersShowing = SLIDE_ORDER.some((key) => key !== current && this.slides[key].alpha > 0);
    for (const key of SLIDE_ORDER) {
      const s = this.slides[key];
      s.alpha = approach(s.alpha, key === current && !othersShowing ? 1 : 0, dt / 0.3);
      s.anim.opacity(s.alpha);
    }
  }

  // ------------------------------------------------------------ video

  private videoMode(): VideoMode {
    return this.media.video && !this.videoFailed ? this.settings.video : "off";
  }

  private wantsVideoPlaying(): boolean {
    return this.phase === "video" || this.videoMode() === "background";
  }

  private loadVideo(): void {
    const src = this.media.video;
    if (src && this.video.getAttribute("src") !== src) this.video.src = src;
  }

  private unloadVideo(): void {
    if (!this.video.getAttribute("src")) return;
    this.video.pause();
    this.video.removeAttribute("src");
    this.video.load(); // releases the decoder
  }

  private playVideo(): void {
    if (document.hidden) return;
    this.video.play().catch(() => {
      // Autoplay refused or source missing: the dashboard keeps working without it.
    });
  }

  /** Applies the video mode after settings or media change. */
  private syncVideo(): void {
    const mode = this.videoMode();
    const key = `${mode}|${this.media.video ?? ""}|${this.settings.showcaseEvery}`;
    const changed = key !== this.videoKey;
    this.videoKey = key;

    if (mode === "off") {
      if (this.phase !== "video") this.unloadVideo();
    } else {
      this.loadVideo();
      this.video.style.objectPosition = FIT[this.settings.videoFit];
      if (mode === "background") {
        if (this.phase !== "video") {
          this.video.loop = true;
          this.playVideo();
        }
      } else {
        // Showcase: dashboard first, video full screen every N minutes.
        // (The settings page's "Showcase" button plays it right away.)
        if (this.phase !== "video") {
          this.video.loop = false;
          this.video.pause();
          if (changed) this.nextShowcase = performance.now() + this.showcaseGapMs();
        }
      }
    }

    const behind = mode === "background";
    this.bgRect.style.opacity = behind ? String(OVERLAY[this.settings.videoLevel]) : "1";
    this.plate.opacity(behind ? 1 : 0);
    this.streakLayer.opacity(behind ? 0 : 1);
  }

  private renderVideo(now: number, dt: number): void {
    const mode = this.videoMode();
    if (mode === "showcase" && this.phase === "dash" && now >= this.nextShowcase) this.playShowcase();
    if (this.phase === "video") {
      // Safety net in case "ended" never fires.
      const d = this.video.duration;
      const limit = (Number.isFinite(d) && d > 0 ? d + 3 : 180) * 1000;
      if (now - this.showcaseStart > limit) this.onVideoEnded();
    }

    const svgTarget = this.phase === "video" ? 0 : 1;
    const videoTarget = this.wantsVideoPlaying() ? 1 : 0;
    this.svgAlpha = approach(this.svgAlpha, svgTarget, dt / 0.6);
    this.videoAlpha = approach(this.videoAlpha, videoTarget, dt / 0.6);
    this.svgAnim.opacity(this.svgAlpha);
    this.videoAnim.opacity(this.videoAlpha);
    if (videoTarget === 0 && this.videoAlpha === 0 && !this.video.paused) this.video.pause();
  }

  private showcaseGapMs(): number {
    return Number(this.settings.showcaseEvery) * 60_000;
  }

  /** Back to the dashboard; the next automatic showcase is a full interval away. */
  private endShowcase(): void {
    if (this.phase !== "video") return;
    this.phase = "dash";
    this.nextShowcase = performance.now() + this.showcaseGapMs();
    this.syncVideo();
  }

  private onVideoEnded = () => this.endShowcase();

  private onVideoError = () => {
    const src = this.video.getAttribute("src");
    if (!src) return; // our own unload
    console.warn("Video could not be played, retrying in 5 s:", src);
    this.videoFailed = true;
    this.phase = "dash";
    this.syncVideo();
    // The file may just have been mid-rewrite (e.g. `npm run video`): try again.
    window.clearTimeout(this.videoRetry);
    this.videoRetry = window.setTimeout(() => {
      if (this.media.video !== src) return;
      this.videoFailed = false;
      this.unloadVideo();
      this.syncVideo();
    }, 5000);
  };
  private videoRetry = 0;

  // ------------------------------------------------------------ centre carousel

  private setTitle(key: "driver" | "team", [line1, line2]: [string, string]): void {
    const g = this.slides[key].group;
    const l1 = g.querySelector<SVGTextElement>(".t1")!;
    const l2s = g.querySelector<SVGTextElement>(".t2s")!;
    const l2 = g.querySelector<SVGTextElement>(".t2")!;
    // One line: big and centred. Two lines: small top line, big bottom line.
    const big = line2 || line1;
    const small = line2 ? line1 : "";
    const bigSize = clamp(CENTRE_W / (Math.max(1, big.length) * 0.6), SMALL_SIZE, 120);
    const smallSize = clamp((CENTRE_W - 60) / (Math.max(1, small.length) * 0.62), SMALL_SIZE, 84);
    const yBig = small ? 72 : 40;
    fitText(l1, small, smallSize, -26, CENTRE_W - 40);
    fitText(l2, big, bigSize, yBig, CENTRE_W);
    fitText(l2s, big, bigSize, yBig + 7, CENTRE_W);
    l2s.setAttribute("x", "9");
  }

  private refreshSlides(): void {
    const has = (url: string | undefined) => !!url && !this.brokenImages.has(url);
    const next = SLIDE_ORDER.filter((key) => {
      switch (key) {
        case "number":
          return true;
        case "driver":
          return !!this.settings.driverName;
        case "time":
          return true;
        case "team":
          return !!this.settings.teamName;
        case "logo":
          return has(this.media.logo);
        case "photo":
          return has(this.media.photo);
      }
    });
    if (next.join() === this.activeSlides.join()) return;
    const current = this.activeSlides[this.slideIndex];
    this.activeSlides = next;
    const keep = current ? next.indexOf(current) : -1;
    this.slideIndex = keep >= 0 ? keep : 0;
    this.slideT0 = performance.now();
  }

  // ------------------------------------------------------------ gauges

  private setGauge(key: GaugeKey, value: number | undefined): void {
    const g = this.gauges[key];
    const to = value === undefined ? 0 : clamp01(value);
    this.setGaugeLevel(g, value === undefined ? "nodata" : pctLevel(value));
    if (Math.abs(to - g.to) < 0.0005 && !g.animating) return;
    g.from = g.shown;
    g.to = to;
    g.t0 = performance.now();
    g.animating = true;
    if (!this.running) {
      // Not animating (e.g. hidden): jump straight to the value.
      g.shown = to;
      g.animating = false;
      this.drawGauge(g);
    }
  }

  private setGaugeLevel(g: Gauge, level: Gauge["level"]): void {
    if (g.level === level) return;
    if (g.level) g.group.classList.remove(g.level);
    if (level) g.group.classList.add(level);
    g.level = level;
  }

  private drawGauge(g: Gauge): void {
    const v = clamp01(g.shown);
    g.a.rotate(Math.min(v, 0.5) * 360);
    g.a.opacity(v > 0.001 ? 1 : 0);
    g.b.rotate(Math.max(0, v - 0.5) * 360);
    g.b.opacity(v > 0.5005 ? 1 : 0);
    g.head.rotate(v * 360);
    g.head.opacity(v > 0.004 ? 1 : 0);
  }

  // ------------------------------------------------------------ text

  private setLevel(key: string, level: Level): void {
    const entry = this.levelEls[key];
    if (!entry || entry.level === level) return;
    if (entry.level) entry.el.classList.remove(entry.level);
    if (level) entry.el.classList.add(level);
    entry.level = level;
  }

  private renderTemp(key: "cpu" | "gpu" | "liquid", celsius: number | undefined): void {
    const unit = this.settings.unit;
    if (celsius === undefined) {
      this.text[`${key}-v`]!.set("--");
      this.text[`${key}-u`]!.set("");
    } else {
      const shown = unit === "F" ? (celsius * 9) / 5 + 32 : celsius;
      this.text[`${key}-v`]!.set(String(Math.round(shown)));
      this.text[`${key}-u`]!.set(unit === "F" ? "°F" : "°C");
    }
    this.setLevel(key, tempLevel(celsius));
  }

  private renderStats(): void {
    if (!this.text["cpu-v"]) return; // text slots not built yet
    this.renderTemp("cpu", this.stats.cpuTemp);
    this.renderTemp("gpu", this.stats.gpuTemp);
    this.renderTemp("liquid", this.stats.liquidTemp);
    const pct = (v: number | undefined) => (v === undefined ? "" : ` ${Math.round(v * 100)}%`);
    this.text["cpu-load"]!.set(pct(this.stats.cpuLoad));
    this.text["gpu-load"]!.set(pct(this.stats.gpuLoad));
  }

  /** The centre clock slide: current time (12/24 h per settings) over the date. */
  private renderClock(): void {
    const els = this.clockEls;
    const v = this.text["time-v"];
    const vs = this.text["time-vs"];
    const date = this.text["time-date"];
    if (!els || !v || !vs || !date) return;
    const now = new Date();
    const hh = now.getHours();
    const mm = String(now.getMinutes()).padStart(2, "0");
    const main =
      this.settings.timeFormat === "12"
        ? `${hh % 12 || 12}:${mm} ${hh < 12 ? "AM" : "PM"}`
        : `${String(hh).padStart(2, "0")}:${mm}`;
    v.set(main);
    vs.set(main);
    const small = now
      .toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short" })
      .replace(/\./g, "")
      .toUpperCase();
    date.set(small);
    const bigSize = clamp(CENTRE_W / (Math.max(1, main.length) * 0.6), SMALL_SIZE, 130);
    const smallSize = clamp((CENTRE_W - 60) / (Math.max(1, small.length) * 0.62), SMALL_SIZE, 84);
    fitText(els.v, main, bigSize, 72, CENTRE_W);
    fitText(els.vs, main, bigSize, 79, CENTRE_W);
    // Date sits a little right of centre, just clear of both the metrics
    // above and the time below.
    fitText(els.date, small, smallSize, -46, CENTRE_W - 40);
  }

  private renderVram(): void {
    const v = this.vram;
    if (!v) {
      this.text["vram-v"]!.set("--");
      this.text["vram-u"]!.set("");
      this.setLevel("vram", "");
      return;
    }
    const used = v.usedMiB / 1024;
    const total = v.totalMiB / 1024;
    this.text["vram-v"]!.set(used >= 100 ? String(Math.round(used)) : used.toFixed(1));
    this.text["vram-u"]!.set(`/${Math.round(total)}`);
    this.setLevel("vram", pctLevel(v.usedMiB / v.totalMiB));
  }
}

// ------------------------------------------------------------ text helpers

/** "FIRST LAST NAME" -> ["FIRST", "LAST NAME"]; one word -> [word, ""]. */
function splitFirst(s: string): [string, string] {
  const i = s.indexOf(" ");
  return i < 0 ? [s, ""] : [s.slice(0, i), s.slice(i + 1)];
}

/** Splits at the space closest to the middle, for two balanced lines. */
function splitBalanced(s: string): [string, string] {
  if (s.length <= 12 || !s.includes(" ")) return [s, ""];
  let best = -1;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === " " && (best < 0 || Math.abs(i - s.length / 2) < Math.abs(best - s.length / 2))) best = i;
  }
  return [s.slice(0, best), s.slice(best + 1)];
}

/** Sets text, size and baseline; squeezes with textLength if it would be too wide. */
function fitText(el: SVGTextElement, value: string, size: number, y: number, maxW: number): void {
  if (el.textContent !== value) el.textContent = value;
  el.setAttribute("font-size", f(size));
  el.setAttribute("y", String(y));
  const estimate = value.length * size * 0.6;
  if (value && estimate > maxW) {
    el.setAttribute("textLength", String(maxW));
    el.setAttribute("lengthAdjust", "spacingAndGlyphs");
  } else {
    el.removeAttribute("textLength");
    el.removeAttribute("lengthAdjust");
  }
}

// ------------------------------------------------------------ markup

function buildSvg(id: (s: string) => string, carNumber: string): string {
  const gauges = GAUGE_KEYS.map((key) => {
    const r = RINGS[key];
    const period = 360 / TRACK_DASHES[key];
    const half = (side: "left" | "right", name: "a" | "b") => `
        <g class="half spin" data-half="${name}">
          <path class="glow" d="${halfRing(r, side)}" stroke-width="${RING_W + 14}"/>
          <path class="fill" d="${halfRing(r, side)}" stroke-width="${RING_W}"/>
        </g>`;
    return `
    <g class="gauge" data-gauge="${key}">
      <circle class="rail" r="${r}" stroke-width="${RING_W}"/>
      <circle class="track spin" r="${r}" stroke-width="${RING_W}" pathLength="360"
              stroke-dasharray="${f(period * 0.28)} ${f(period * 0.72)}"/>
      <g clip-path="url(#${id("clip-r")})">${half("left", "a")}</g>
      <g clip-path="url(#${id("clip-l")})">${half("right", "b")}</g>
      <g class="head spin">
        <circle class="head-glow" cx="0" cy="${-r}" r="15"/>
        <circle class="head-dot" cx="0" cy="${-r}" r="7"/>
      </g>
    </g>`;
  }).join("");

  // Chequered start/finish line across the rings at 12 o'clock.
  const inner = RINGS.vram - RING_W / 2;
  const outer = RINGS.cpu + RING_W / 2;
  const sq = (outer - inner) / 12;
  let chequer = "";
  for (let row = 0; row < 12; row++) {
    const x = row % 2 === 0 ? -sq : 0;
    chequer += `<rect x="${f(x)}" y="${f(-outer + row * sq)}" width="${f(sq)}" height="${f(sq)}"/>`;
  }

  // Speed trail: three streaks behind the car, fading toward the tail.
  const trailFrom = -34;
  const trailTo = -9;
  const trail = [
    { r: CAR_R - 9, color: YELLOW, w: 3 },
    { r: CAR_R, color: BLUE, w: 5 },
    { r: CAR_R + 9, color: RED, w: 3 },
  ]
    .map(({ r, color, w }, i) => {
      const [x1, y1] = polar(r, trailFrom);
      const [x2, y2] = polar(r, trailTo);
      return `
      <linearGradient id="${id(`trail${i}`)}" gradientUnits="userSpaceOnUse"
                      x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}">
        <stop offset="0" stop-color="${color}" stop-opacity="0"/>
        <stop offset="1" stop-color="${color}" stop-opacity=".95"/>
      </linearGradient>
      <path d="${arcPath(r, trailFrom, trailTo)}" stroke="url(#${id(`trail${i}`)})"
            stroke-width="${w}" fill="none" stroke-linecap="round"/>`;
    })
    .join("");

  const revs = Array.from({ length: REV_COUNT }, (_, i) => {
    const [x, y] = polar(REV_R, -REV_SPAN / 2 + (i * REV_SPAN) / (REV_COUNT - 1));
    return `<circle class="rev rev-${revColor(i)}" cx="${f(x)}" cy="${f(y)}" r="${REV_DOT}"/>`;
  }).join("");

  const streaks = STREAKS.map(
    (s) => `<g class="streak"><rect x="0" y="${-s.w / 2}" width="${s.len}" height="${s.w}" rx="${s.w / 2}"
             fill="url(#${id(`streak-${s.color}`)})"/></g>`,
  ).join("");
  const streakGrad = (name: string, color: string) => `
    <linearGradient id="${id(`streak-${name}`)}" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${color}" stop-opacity=".9"/>
      <stop offset=".25" stop-color="${color}" stop-opacity=".55"/>
      <stop offset="1" stop-color="${color}" stop-opacity="0"/>
    </linearGradient>`;

  const [px1, py1] = polar(PULSE_R, -60);
  const [px2, py2] = polar(PULSE_R, 0);

  const readout = (key: string, x: number, top: boolean, label: string, unitKey: string, loadKey?: string) => {
    const yVal = top ? -185 : 178;
    const yLab = top ? -118 : 245;
    const pct = loadKey ? `<tspan class="pct" data-text="${loadKey}"></tspan>` : "";
    return `
    <text class="val" data-level="${key}" x="${x}" y="${yVal}" font-size="${VALUE_SIZE}"
      ><tspan data-text="${key}-v">--</tspan><tspan class="unit" data-text="${unitKey}" font-size="${SMALL_SIZE}"></tspan></text>
    <text class="lab" x="${x}" y="${yLab}" font-size="${SMALL_SIZE}">${label}${pct}</text>`;
  };

  const title = (key: string) => `
    <g class="slide title" data-slide="${key}">
      <text class="t1" x="0" y="-26"></text>
      <text class="t2s" x="9" y="79"></text>
      <text class="t2" x="0" y="72"></text>
    </g>`;

  return `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="-500 -500 1000 1000" role="img" aria-label="Hardware dashboard">
  <defs>
    <radialGradient id="${id("bg")}" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="720">
      <stop offset="0" stop-color="#13225C"/>
      <stop offset=".42" stop-color="#091031"/>
      <stop offset=".75" stop-color="#03061A"/>
      <stop offset="1" stop-color="#010206"/>
    </radialGradient>
    <radialGradient id="${id("plate")}" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="380">
      <stop offset="0" stop-color="#02040C" stop-opacity=".72"/>
      <stop offset=".7" stop-color="#02040C" stop-opacity=".5"/>
      <stop offset="1" stop-color="#02040C" stop-opacity="0"/>
    </radialGradient>
    <pattern id="${id("pin")}" width="22" height="22" patternUnits="userSpaceOnUse" patternTransform="rotate(-28)">
      <rect width="2" height="22" fill="#5C82FF" opacity=".05"/>
    </pattern>
    <clipPath id="${id("clip-r")}"><rect x="0" y="-520" width="520" height="1040"/></clipPath>
    <clipPath id="${id("clip-l")}"><rect x="-520" y="-520" width="520" height="1040"/></clipPath>
    <clipPath id="${id("img-clip")}"><circle cx="0" cy="-6" r="104"/></clipPath>
    <clipPath id="${id("dial")}"><circle cx="0" cy="0" r="500"/></clipPath>
    <linearGradient id="${id("pulse")}" gradientUnits="userSpaceOnUse"
                    x1="${f(px1)}" y1="${f(py1)}" x2="${f(px2)}" y2="${f(py2)}">
      <stop offset="0" stop-color="${YELLOW}" stop-opacity="0"/>
      <stop offset="1" stop-color="${YELLOW}" stop-opacity="1"/>
    </linearGradient>
    ${streakGrad("blue", "#3D8BFF")}${streakGrad("white", "#DCE6FF")}${streakGrad("red", RED)}
  </defs>

  <rect class="bg" x="-500" y="-500" width="1000" height="1000" fill="url(#${id("bg")})"/>
  <rect x="-500" y="-500" width="1000" height="1000" fill="url(#${id("pin")})"/>
  <circle class="plate" r="380" fill="url(#${id("plate")})"/>
  <g class="streaks" clip-path="url(#${id("dial")})">${streaks}</g>

  <g class="chequer">${chequer}</g>
  ${gauges}

  <circle class="energy-rail" r="${PULSE_R}" stroke-width="2"/>
  <g class="pulse spin">
    <path d="${arcPath(PULSE_R, -60, 0)}" stroke="url(#${id("pulse")})" stroke-width="6"
          fill="none" stroke-linecap="round"/>
    <circle cx="0" cy="${-PULSE_R}" r="7" fill="${YELLOW}"/>
  </g>

  <g class="revs">${revs}</g>

  ${readout("cpu", -162, true, "CPU", "cpu-u", "cpu-load")}
  ${readout("gpu", 162, true, "GPU", "gpu-u", "gpu-load")}
  ${readout("liquid", -150, false, "LIQUID", "liquid-u")}
  ${readout("vram", 150, false, "VRAM GB", "vram-u")}

  <g class="centre">
    <g class="slide race-number" data-slide="number">
      <text class="num-shadow" data-race-number x="2" y="90" font-size="${NUMBER_SIZE}">${carNumber}</text>
      <text class="num-main" data-race-number x="-8" y="82" font-size="${NUMBER_SIZE}">${carNumber}</text>
    </g>
    ${title("driver")}
    <g class="slide title" data-slide="time">
      <text class="t1" data-text="time-date" x="16" y="-46"></text>
      <text class="t2s" data-text="time-vs" x="9" y="79"></text>
      <text class="t2" data-text="time-v" x="0" y="72"></text>
    </g>
    <g class="slide" data-slide="logo">
      <image x="-200" y="-104" width="400" height="196" preserveAspectRatio="xMidYMid meet"/>
    </g>
    ${title("team")}
    <g class="slide" data-slide="photo">
      <image x="-104" y="-110" width="208" height="208" preserveAspectRatio="xMidYMid slice"
             clip-path="url(#${id("img-clip")})"/>
      <circle cx="0" cy="-6" r="104" fill="none" stroke="${RED}" stroke-width="6"/>
    </g>
  </g>

  <g class="car-orbit spin">
    <g class="trail">${trail}</g>
    <g transform="translate(0 ${-CAR_R})">${carMarkup(carNumber, id)}</g>
  </g>
</svg>`;
}
