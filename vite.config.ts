import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { cloudflare } from "@cloudflare/vite-plugin";

interface PrecacheEntry {
  url: string;
  kind: "shell" | "asset";
}

const PUBLIC_PRECACHE: PrecacheEntry[] = [
  { url: "/manifest.webmanifest", kind: "asset" },
  { url: "/favicon.svg", kind: "asset" },
  { url: "/icons/icon-192.png", kind: "asset" },
  { url: "/icons/icon-512.png", kind: "asset" },
  { url: "/icons/icon-maskable-512.png", kind: "asset" },
  { url: "/icons/apple-touch-icon.png", kind: "asset" },
];

/**
 * Emits `sw.js` with a build-specific cache version and a precache list built
 * from the real Vite output. That makes every hashed script, stylesheet, and
 * font available on the first offline launch after installation.
 */
function devpadServiceWorker(): Plugin {
  const templatePath = fileURLToPath(new URL("./pwa/sw-template.js", import.meta.url));
  let buildId = "dev";
  return {
    name: "devpad-service-worker",
    apply: "build",
    buildStart() {
      buildId = Date.now().toString(36);
    },
    generateBundle(_options, bundle) {
      // Only emit the service worker for the browser build.
      if (this.environment?.name && this.environment.name !== "client") return;
      const entries: PrecacheEntry[] = [{ url: "/", kind: "shell" }, { url: "/index.html", kind: "shell" }];
      const seen = new Set(entries.map((entry) => entry.url));
      for (const fileName of Object.keys(bundle)) {
        if (fileName === "sw.js" || fileName.endsWith(".map")) continue;
        const url = `/${fileName}`;
        if (seen.has(url)) continue;
        seen.add(url);
        entries.push({ url, kind: fileName === "index.html" ? "shell" : "asset" });
      }
      for (const entry of PUBLIC_PRECACHE) {
        if (seen.has(entry.url)) continue;
        seen.add(entry.url);
        entries.push(entry);
      }
      const template = readFileSync(templatePath, "utf8");
      const source = template
        .replace("__BUILD_ID__", buildId)
        .replace("__PRECACHE__", JSON.stringify(entries, null, 2));
      this.emitFile({ type: "asset", fileName: "sw.js", source });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare(), devpadServiceWorker()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
});
