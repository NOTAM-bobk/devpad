import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { AuthUser } from "../shared/auth";
import { ApiError } from "./lib/http";
import { verifyAccessToken } from "./lib/supabase";
import auth from "./routes/auth";
import cloud from "./routes/cloud";
import files from "./routes/files";

type AppEnv = {
  Bindings: Env;
  Variables: {
    userId: string;
    username: string;
  };
};

const app = new Hono<AppEnv>();

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

// Baseline security headers for every Worker response.
app.use("*", async (c, next) => {
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  await next();
});

// Block cross-site writes. Supabase sessions are bearer tokens, not cookies,
// but this still stops another site from using a visitor's browser as a proxy.
app.use("/api/*", async (c, next) => {
  if (MUTATING_METHODS.has(c.req.method)) {
    const origin = c.req.header("origin");
    const fetchSite = c.req.header("sec-fetch-site");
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

const api = new Hono<AppEnv>();

api.get("/health", (c) => c.json({ ok: true, app: "devpad", time: new Date().toISOString() }));

// Auth routes talk to Supabase directly and do not need an existing session.
api.route("/", auth);

// Everything else requires a valid Supabase access token.
api.use("/*", async (c, next) => {
  const header = c.req.header("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) {
    return c.json({ error: { code: "unauthorized", message: "Sign in to continue." } }, 401);
  }
  let user: AuthUser | null;
  try {
    user = await verifyAccessToken(c.env, token);
  } catch (error) {
    console.error("Auth check failed", error instanceof Error ? error.message : String(error));
    return c.json({ error: { code: "auth_unavailable", message: "Sign-in service is unavailable. Try again in a moment." } }, 503);
  }
  if (!user) {
    return c.json({ error: { code: "unauthorized", message: "Your session expired. Sign in again." } }, 401);
  }
  c.set("userId", user.id);
  c.set("username", user.username);
  await next();
});

api.route("/", cloud);
api.route("/", files);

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
