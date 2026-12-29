import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { ApiError } from "./lib/http";
import { ensureSchema } from "./schema";
import checklists from "./routes/checklists";
import exporter from "./routes/export";
import ideas from "./routes/ideas";
import importer from "./routes/import";
import inbox from "./routes/inbox";
import projects from "./routes/projects";
import prompts from "./routes/prompts";
import resources from "./routes/resources";
import roadmap from "./routes/roadmap";
import search from "./routes/search";

const app = new Hono<{ Bindings: Env }>();

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

// Baseline security headers for every Worker response.
app.use("*", async (c, next) => {
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  await next();
});

// Block cross-site writes. The API is zero-auth in V1, so a page on another
// origin must not be able to change data (CSRF). Non-browser clients that send
// no Origin header still work.
app.use("/api/*", async (c, next) => {
  if (MUTATING_METHODS.has(c.req.method)) {
    const origin = c.req.header("origin");
    const fetchSite = c.req.header("sec-fetch-site");
    // Sec-Fetch-Site is set by the browser and cannot be forged by page script.
    // Prefer it when present, since reverse proxies may rewrite the URL host.
    // Fall back to comparing Origin with the request host for older clients.
    let crossSite = false;
    if (fetchSite) {
      crossSite = fetchSite !== "same-origin" && fetchSite !== "none";
    } else if (origin) {
      try {
        const originHost = new URL(origin).host;
        const requestHost = new URL(c.req.url).host;
        const forwardedHost = c.req.header("x-forwarded-host");
        crossSite = originHost !== requestHost && originHost !== forwardedHost;
      } catch {
        crossSite = true;
      }
    }
    if (crossSite) {
      return c.json({ error: { message: "Cross-site requests are not allowed." } }, 403);
    }
  }
  await next();
});

// Make sure the D1 schema exists before any API request touches the database.
app.use("/api/*", async (c, next) => {
  await ensureSchema(c.env.DB);
  await next();
});

// Replay-safe writes: a queued offline edit carries a stable mutation id. If
// the same edit arrives again after a lost response, return the stored result
// instead of applying it twice.
const MUTATION_ID_RE = /^[A-Za-z0-9_-]{8,80}$/;
app.use("/api/*", async (c, next) => {
  if (!MUTATING_METHODS.has(c.req.method)) return next();
  const mutationId = c.req.header("x-devpad-mutation-id");
  if (!mutationId || !MUTATION_ID_RE.test(mutationId)) return next();
  const db = c.env.DB;
  const cached = await db
    .prepare("SELECT status, response FROM mutations WHERE id = ?")
    .bind(mutationId)
    .first<{ status: number; response: string }>();
  if (cached) {
    return new Response(cached.response, {
      status: cached.status,
      headers: { "Content-Type": "application/json; charset=utf-8", "X-DevPad-Replay": "1" },
    });
  }
  await next();
  const response = c.res;
  if (response && response.ok && (response.headers.get("content-type") ?? "").includes("application/json")) {
    const bodyText = await response.clone().text();
    await db
      .prepare("INSERT OR IGNORE INTO mutations (id, status, response, created_at) VALUES (?, ?, ?, ?)")
      .bind(mutationId, response.status, bodyText, new Date().toISOString())
      .run()
      .catch(() => undefined);
  }
});

const api = new Hono<{ Bindings: Env }>();

api.get("/health", (c) => c.json({ ok: true, app: "devpad", time: new Date().toISOString() }));
api.route("/", projects);
api.route("/", inbox);
api.route("/", prompts);
api.route("/", roadmap);
api.route("/", ideas);
api.route("/", checklists);
api.route("/", resources);
api.route("/", search);
api.route("/", exporter);
api.route("/", importer);

app.route("/api", api);

app.notFound((c) => {
  if (c.req.path.startsWith("/api/")) {
    return c.json({ error: { message: "That API route does not exist." } }, 404);
  }
  return c.text("Not found", 404);
});

app.onError((error, c) => {
  if (error instanceof ApiError) {
    return c.json({ error: { message: error.message } }, error.status as ContentfulStatusCode);
  }
  console.error(
    JSON.stringify({
      message: "Unhandled API error",
      method: c.req.method,
      path: c.req.path,
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    }),
  );
  return c.json({ error: { message: "Something went wrong on our side. Try again." } }, 500);
});

export default app;
