import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { ApiError } from "./lib/http";
import { ensureSchema } from "./schema";
import checklists from "./routes/checklists";
import exporter from "./routes/export";
import ideas from "./routes/ideas";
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
    let crossSite = false;
    if (origin) {
      try {
        crossSite = new URL(origin).host !== new URL(c.req.url).host;
      } catch {
        crossSite = true;
      }
    }
    if (crossSite || (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none")) {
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
