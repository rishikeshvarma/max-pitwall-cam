import { defineConfig, type Plugin } from "vite";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
// Same helper the production server uses, so dev and CAM agree on file names.
import { listPersonal } from "./server/personal.mjs";

const root = fileURLToPath(new URL(".", import.meta.url));
const personalDir = resolve(root, "public", "personal");

/** GET /api/personal in dev, matching server/server.mjs. */
function personalApi(): Plugin {
  return {
    name: "personal-api",
    configureServer(server) {
      server.middlewares.use("/api/personal", (_req, res) => {
        listPersonal(personalDir).then((body) => {
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.setHeader("Cache-Control", "no-store");
          res.end(JSON.stringify(body));
        });
      });
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [personalApi()],
  server: { port: 5173, strictPort: true },
  preview: { port: 5174 },
  build: {
    target: "es2022",
    // public/ only holds personal media, which server.mjs serves in place.
    // Copying a large video into dist/ on every build would be slow and wasteful.
    copyPublicDir: false,
    rollupOptions: {
      input: {
        main: resolve(root, "index.html"),
        preview: resolve(root, "preview.html"),
      },
    },
  },
});
