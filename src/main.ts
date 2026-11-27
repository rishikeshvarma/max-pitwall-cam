import "@fontsource/titillium-web/latin-600.css";
import "@fontsource/titillium-web/latin-700.css";
import "@fontsource/titillium-web/latin-700-italic.css";
import "./styles.css";

import { Dashboard } from "./dashboard";
import { apiBase, camSnapshot, DataFeed, fetchPersonal, isLocalHost, readEnv, resolveScreen } from "./data";
import { DEFAULT_SETTINGS, initSettingsPage, loadSettings, settingsHash, SettingsSync, type Settings } from "./settings";

// Read window.nzxt.v1 (size, shape, fps) before anything else touches window.nzxt.
const env = readEnv();
const root = document.getElementById("app")!;

if (env.isKraken || env.forceMock) {
  // LCD view (?kraken=1), or the browser simulation of it (?mock=1).
  const lcdView = env.isKraken && !env.forceMock;
  document.body.classList.add("lcd");
  // CAM's window is exactly the screen size: draw at the top-left, no centring or margins.
  document.body.classList.toggle("kraken", lcdView);

  // The public demo never uses this browser's saved settings.
  let settings: Settings = env.demo ? { ...DEFAULT_SETTINGS } : loadSettings();
  let screen = resolveScreen(env, settings.screen, lcdView);
  // Browser previews of round screens get a circular mask; the real LCD needs none.
  const round = () => !lcdView && screen.shape === "circle";

  const dash = new Dashboard({
    width: screen.width,
    height: screen.height,
    round: round(),
    fps: screen.targetFps,
    settings,
  });
  root.append(dash.el);

  let realData = false;

  /** Tells the server what this LCD shows, so the settings page can confirm saves. */
  const report = () => {
    if (!lcdView) return;
    void fetch(apiBase() + "api/lcd", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        hash: settingsHash(settings),
        screen: { width: screen.width, height: screen.height, shape: screen.shape, source: screen.source },
        viewport: { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio },
        v1: camSnapshot(),
        realData,
      }),
    }).catch(() => {});
  };

  /** Re-checks the screen size: CAM may provide window.nzxt.v1 after the page loads. */
  const checkScreen = () => {
    const next = resolveScreen(env, settings.screen, lcdView);
    if (next.width === screen.width && next.height === screen.height && next.shape === screen.shape && next.targetFps === screen.targetFps) {
      screen = next;
      return;
    }
    screen = next;
    dash.setSize(screen.width, screen.height, round());
    dash.setFps(screen.targetFps);
    report();
  };
  window.addEventListener("resize", checkScreen);
  let checks = 0;
  const early = window.setInterval(() => {
    checkScreen();
    if (++checks >= 20) window.clearInterval(early);
  }, 1000);

  if (!env.demo) {
    // Personal logo/photo/video: look now, and again whenever settings change,
    // so new files in public/personal/ show up without restarting CAM.
    const rescan = () => fetchPersonal().then((m) => dash.setMedia(m));
    void rescan();

    // Settings saved from any browser arrive here (pushed instantly, polled as a
    // fallback). After `npm run build` the LCD reloads itself.
    new SettingsSync(
      settings,
      (s) => {
        settings = s;
        dash.applySettings(s);
        checkScreen();
        report();
        void rescan();
      },
      () => {
        if (isLocalHost()) location.reload();
      },
    );
    report();
    window.setInterval(report, 5000);
  }

  const feed: DataFeed = new DataFeed({
    onStats: (s) => {
      if (!realData && feed.realSeen) {
        // First CAM update: its screen info should be there by now.
        realData = true;
        checkScreen();
        report();
      }
      dash.setStats(s);
    },
    onVram: (v) => dash.setVram(v),
  });
  // ?mock=1 -> simulated only. In CAM -> live. Plain browser -> simulated
  // until real CAM data shows up (real data always wins).
  feed.start(env.forceMock ? "mock" : env.hasNzxt ? "live" : "auto");
  dash.start();
} else {
  initSettingsPage(root, env);
}
