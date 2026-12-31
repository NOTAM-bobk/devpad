import { bindings, defineConfig } from "cf/config";

/**
 * DevPad runs as a single Worker:
 * - Worker code + Hono API in `worker/` (bound to `/api/*` first)
 * - Static React SPA in `src/` (built to `dist/client`, served as assets)
 *
 * Accounts, cloud workspace rows, and uploaded files live in Supabase. The
 * Supabase keys are Worker secrets (`cf workers secrets update`), so they are
 * never shipped to the browser. The SPA caches the app shell and local data
 * for offline use.
 */
export default defineConfig({
  worker: {
    name: "devpad",
    compatibilityDate: "2026-12-29",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "worker/index.ts",
    observability: {
      enabled: true,
      logs: {
        enabled: true,
        headSamplingRate: 1,
      },
      traces: {
        enabled: true,
        headSamplingRate: 0.1,
      },
    },
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
    env: {
      SUPABASE_URL: bindings.text("https://lcqqynkfmzkbrzipmxxn.supabase.co"),
      SUPABASE_ANON_KEY: bindings.secret(),
      SUPABASE_SERVICE_ROLE_KEY: bindings.secret(),
    },
  },
});
