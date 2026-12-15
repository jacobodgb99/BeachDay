// Vite 8 multi-page build. One HTML entry per page; the output goes to dist/ (netlify.toml publish).
// Only VITE_ variables reach the browser, and scripts/check-env.mjs allows exactly two of them (D-007).
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const entry = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  envPrefix: "VITE_",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    rollupOptions: {
      input: {
        main: entry("./index.html"),
        console: entry("./console/index.html"),
        auth: entry("./auth/index.html"),
        howItWorks: entry("./how-it-works/index.html"),
        resources: entry("./resources/index.html"),
        guide: entry("./guide/index.html"),
      },
    },
  },
  server: { port: 5173, strictPort: false },
  preview: { port: 4173 },
});
