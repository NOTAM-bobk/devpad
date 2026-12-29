import { bindings, defineConfig } from "cf/config";

/**
 * DevPad runs as a single Worker:
 * - Worker code + Hono API in `worker/` (bound to `/api/*` first)
 * - Static React SPA in `src/` (built to `dist/client`, served as assets)
 * - D1 database (`DB`) for structured data, R2 bucket (`FILES`) for uploads
 *
 * The D1 database and R2 bucket are auto-provisioned on the first deploy.
 * The Worker creates its own tables on the first API request (see worker/schema.ts),
 * so no migration step is needed.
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
      DB: bindings.d1({ name: "devpad-db" }),
      FILES: bindings.r2({ name: "devpad-files" }),
    },
  },
});
