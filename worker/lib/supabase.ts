// Server-side Supabase helpers. All calls use the service role or anon key as
// an `apikey`; the browser never receives either key.

import type { AuthSession, AuthUser } from "../../shared/auth";

export interface SupabaseAuthErrorInfo {
  status: number;
  code: string;
  message: string;
}

export class SupabaseAuthError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "SupabaseAuthError";
    this.status = status;
    this.code = code;
  }
}

function baseUrl(env: Env): string {
  return (env.SUPABASE_URL ?? "").replace(/\/+$/, "");
}

function requireConfig(env: Env): { url: string; anon: string; service: string } {
  const url = baseUrl(env);
  const anon = env.SUPABASE_ANON_KEY;
  const service = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anon || !service) {
    throw new Error("Supabase is not configured for this Worker.");
  }
  return { url, anon, service };
}

export function supabaseServiceHeaders(env: Env, extra?: Record<string, string>): Headers {
  const { service } = requireConfig(env);
  const headers = new Headers(extra);
  headers.set("apikey", service);
  headers.set("Authorization", `Bearer ${service}`);
  return headers;
}

/** Low-level fetch against the project's REST or Auth API using a server key. */
export async function supabaseServiceFetch(
  env: Env,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const { url } = requireConfig(env);
  const headers = supabaseServiceHeaders(env, init.headers as Record<string, string> | undefined);
  return fetch(`${url}${path}`, { ...init, headers });
}

export async function supabaseAnonFetch(
  env: Env,
  path: string,
  init: RequestInit = {},
  bearerToken?: string,
): Promise<Response> {
  const { url, anon } = requireConfig(env);
  const headers = new Headers(init.headers);
  headers.set("apikey", anon);
  if (bearerToken) headers.set("Authorization", `Bearer ${bearerToken}`);
  return fetch(`${url}${path}`, { ...init, headers });
}

function readAuthError(status: number, data: unknown): SupabaseAuthError {
  const record = typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {};
  const code = String(record.error_code ?? record.code ?? record.error ?? status);
  const message = String(record.msg ?? record.message ?? record.error_description ?? "Authentication failed.");
  return new SupabaseAuthError(status, code, message);
}

async function authJson(response: Response): Promise<Record<string, unknown>> {
  try {
    const data = (await response.json()) as unknown;
    return typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function userFromAuth(user: Record<string, unknown>, fallbackUsername?: string): AuthUser {
  const metadata =
    typeof user.user_metadata === "object" && user.user_metadata !== null
      ? (user.user_metadata as Record<string, unknown>)
      : {};
  const metaUsername = typeof metadata.username === "string" ? metadata.username : "";
  const email = typeof user.email === "string" ? user.email : "";
  const username = metaUsername || fallbackUsername || email.split("@")[0] || "user";
  return { id: String(user.id ?? ""), username };
}

function sessionFromAuth(data: Record<string, unknown>, fallbackUsername?: string): AuthSession {
  const user = typeof data.user === "object" && data.user !== null ? (data.user as Record<string, unknown>) : {};
  const accessToken = String(data.access_token ?? "");
  const refreshToken = String(data.refresh_token ?? "");
  if (!accessToken || !refreshToken) throw new SupabaseAuthError(502, "bad_session", "Supabase did not return a session.");
  const now = Math.floor(Date.now() / 1000);
  const expiresAt =
    typeof data.expires_at === "number" && Number.isFinite(data.expires_at)
      ? data.expires_at
      : now + (typeof data.expires_in === "number" ? data.expires_in : 3600);
  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    expires_at: expiresAt,
    user: userFromAuth(user, fallbackUsername),
  };
}

/** Create an auth user through the Admin API with a confirmed synthetic email. */
export async function adminCreateUser(
  env: Env,
  username: string,
  email: string,
  password: string,
): Promise<AuthUser> {
  const response = await supabaseServiceFetch(env, "/auth/v1/admin/users", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      user_metadata: { username },
    }),
  });
  const data = await authJson(response);
  if (!response.ok) throw readAuthError(response.status, data);
  return userFromAuth(data, username);
}

export async function signInWithPassword(
  env: Env,
  email: string,
  password: string,
  fallbackUsername?: string,
): Promise<AuthSession> {
  const response = await supabaseAnonFetch(env, "/auth/v1/token?grant_type=password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const data = await authJson(response);
  if (!response.ok) throw readAuthError(response.status, data);
  return sessionFromAuth(data, fallbackUsername);
}

export async function refreshAuthSession(env: Env, refreshToken: string): Promise<AuthSession> {
  const response = await supabaseAnonFetch(env, "/auth/v1/token?grant_type=refresh_token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refresh_token: refreshToken }),
  });
  const data = await authJson(response);
  if (!response.ok) throw readAuthError(response.status, data);
  return sessionFromAuth(data);
}

export async function signOutAuthSession(env: Env, accessToken: string): Promise<void> {
  await supabaseAnonFetch(env, "/auth/v1/logout", { method: "POST" }, accessToken).catch(() => undefined);
}

/* --------------------------- Access token verification -------------------------- */

interface CacheEntry {
  user: AuthUser | null;
  until: number;
}

const userCache = new Map<string, CacheEntry>();
const USER_CACHE_MS = 60_000;
const USER_CACHE_MAX = 500;

/** Validate a Supabase access token and return its user. Returns null when invalid. */
export async function verifyAccessToken(env: Env, accessToken: string): Promise<AuthUser | null> {
  if (!accessToken || accessToken.length > 4096) return null;
  const now = Date.now();
  const cached = userCache.get(accessToken);
  if (cached && cached.until > now) return cached.user;

  const response = await supabaseAnonFetch(env, "/auth/v1/user", { method: "GET" }, accessToken);
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      cacheUser(accessToken, null, now);
      return null;
    }
    throw new Error(`Supabase auth check failed (${response.status}).`);
  }
  const data = await authJson(response);
  const user = typeof data.id === "string" ? userFromAuth(data) : null;
  cacheUser(accessToken, user, now);
  return user;
}

function cacheUser(token: string, user: AuthUser | null, now: number): void {
  if (userCache.size >= USER_CACHE_MAX) {
    const first = userCache.keys().next().value;
    if (first) userCache.delete(first);
  }
  userCache.set(token, { user, until: now + USER_CACHE_MS });
}

/** Drop a cached verification after sign-out so the token stops working at once. */
export function forgetAccessToken(accessToken: string): void {
  userCache.delete(accessToken);
}
