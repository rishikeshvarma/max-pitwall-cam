import "@fontsource/titillium-web/latin-600.css";
import "@fontsource/titillium-web/latin-700.css";
import "@fontsource/titillium-web/latin-700-italic.css";
import "./styles.css";

import { Dashboard } from "./dashboard";
import { DataFeed, fetchPersonal, readEnv } from "./data";
import { initSettingsPage, loadSettings, watchSettings } from "./settings";

// Read window.nzxt.v1 (size, shape, fps) before anything else touches window.nzxt.
const env = readEnv();
const root = document.getElementById("app")!;

if (env.isKraken || env.forceMock) {
  // LCD view (?kraken=1), or the browser simulation of it (?mock=1).
  const inCam = env.hasNzxt && !env.forceMock;
  const { width, height, shape, targetFps } = env.screen;
  document.body.classList.add("lcd");
  document.body.classList.toggle("cam", inCam);

  const dash = new Dashboard({
    width,
    height,
    // The real round LCD hides the corners; in a browser, mask them to match.
    round: shape === "circle" && !inCam,
    fps: targetFps,
    settings: loadSettings(),
  });
  root.append(dash.el);

  // Personal logo/photo/video: look now, and again whenever settings are saved,
  // so new files in public/personal/ show up without restarting CAM.
  const rescan = () => fetchPersonal().then((m) => dash.setMedia(m));
  void rescan();
  watchSettings((s) => {
    dash.applySettings(s);
    void rescan();
  });

  const feed = new DataFeed(env, {
    onStats: (s) => dash.setStats(s),
    onVram: (v) => dash.setVram(v),
  });
  // ?mock=1 -> simulated only. In CAM -> live. Plain browser -> simulated
  // until real CAM data shows up (real data always wins).
  feed.start(env.forceMock ? "mock" : env.hasNzxt ? "live" : "auto");
  dash.start();
} else {
  initSettingsPage(root, env);
}
