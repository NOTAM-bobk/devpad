import { Hono } from "hono";
import { z } from "zod";
import { normalizeUsername, validatePassword, validateUsername, usernameToEmail } from "../../shared/auth";
import { ApiError, parseJson } from "../lib/http";
import {
  adminCreateUser,
  forgetAccessToken,
  refreshAuthSession,
  signInWithPassword,
  signOutAuthSession,
  supabaseServiceFetch,
  SupabaseAuthError,
} from "../lib/supabase";

const auth = new Hono<{ Bindings: Env }>();

const credentialsSchema = z.object({
  username: z.string().max(80, "That username is too long."),
  password: z.string().max(200, "That password is too long."),
});

const refreshSchema = z.object({
  refresh_token: z.string().min(1, "Missing refresh token.").max(4096),
});

async function usernameExists(env: Env, username: string): Promise<boolean> {
  const response = await supabaseServiceFetch(
    env,
    `/rest/v1/profiles?username=eq.${encodeURIComponent(username)}&select=id&limit=1`,
    { method: "GET" },
  );
  if (!response.ok) return false;
  const rows = (await response.json().catch(() => [])) as unknown;
  return Array.isArray(rows) && rows.length > 0;
}

auth.post("/auth/register", async (c) => {
  const body = await parseJson(c.req.raw, credentialsSchema);
  const username = normalizeUsername(body.username);
  const problem = validateUsername(username) ?? validatePassword(body.password);
  if (problem) throw new ApiError(400, problem);

  if (await usernameExists(c.env, username)) {
    throw new ApiError(409, "That username is taken. Try another.");
  }

  try {
    await adminCreateUser(c.env, username, usernameToEmail(username), body.password);
  } catch (error) {
    if (error instanceof SupabaseAuthError) {
      if (error.status === 422 || error.status === 409 || /exists|registered|duplicate/i.test(error.code + error.message)) {
        throw new ApiError(409, "That username is taken. Try another.");
      }
      console.error("Supabase signup failed", error.status, error.code);
      throw new ApiError(502, "Could not create the account right now. Try again in a moment.");
    }
    throw error;
  }

  try {
    const session = await signInWithPassword(c.env, usernameToEmail(username), body.password, username);
    return c.json(session, 201);
  } catch (error) {
    if (error instanceof SupabaseAuthError) {
      console.error("Supabase sign-in after signup failed", error.status, error.code);
      throw new ApiError(502, "The account was created, but signing in failed. Try signing in.");
    }
    throw error;
  }
});

auth.post("/auth/login", async (c) => {
  const body = await parseJson(c.req.raw, credentialsSchema);
  const username = normalizeUsername(body.username);
  const problem = validateUsername(username) ?? validatePassword(body.password);
  if (problem) throw new ApiError(400, problem);

  try {
    const session = await signInWithPassword(c.env, usernameToEmail(username), body.password, username);
    return c.json(session);
  } catch (error) {
    if (error instanceof SupabaseAuthError) {
      if (error.status === 429) {
        throw new ApiError(429, "Too many sign-in attempts. Wait a minute and try again.");
      }
      if (error.status >= 500) {
        console.error("Supabase sign-in failed", error.status, error.code);
        throw new ApiError(502, "Could not sign in right now. Try again in a moment.");
      }
      throw new ApiError(401, "That username or password is not correct.");
    }
    throw error;
  }
});

auth.post("/auth/refresh", async (c) => {
  const body = await parseJson(c.req.raw, refreshSchema);
  try {
    const session = await refreshAuthSession(c.env, body.refresh_token);
    return c.json(session);
  } catch (error) {
    if (error instanceof SupabaseAuthError) {
      if (error.status >= 500) {
        console.error("Supabase refresh failed", error.status, error.code);
        throw new ApiError(502, "Could not refresh the session right now. Try again in a moment.");
      }
      throw new ApiError(401, "Your session expired. Sign in again.");
    }
    throw error;
  }
});

auth.post("/auth/logout", async (c) => {
  const header = c.req.header("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (token) {
    forgetAccessToken(token);
    await signOutAuthSession(c.env, token);
  }
  return c.json({ ok: true });
});

export default auth;
