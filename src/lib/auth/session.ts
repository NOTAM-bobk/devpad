// Browser session + signed API requests. The Supabase access and refresh
// tokens live only in this origin's localStorage; the browser never sees the
// project's API keys.

import type { AuthSession } from "../../../shared/auth";

export const SESSION_KEY = "devpad:session:v1";
export const AUTH_CHANGED_EVENT = "devpad:auth-changed";
export const AUTH_EXPIRED_EVENT = "devpad:auth-expired";

export class AuthRequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "AuthRequestError";
    this.status = status;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function parseSession(value: unknown): AuthSession | null {
  if (!isRecord(value)) return null;
  const user = value.user;
  if (!isRecord(user)) return null;
  if (typeof value.access_token !== "string" || typeof value.refresh_token !== "string") return null;
  if (typeof value.expires_at !== "number" || !Number.isFinite(value.expires_at)) return null;
  if (typeof user.id !== "string" || typeof user.username !== "string") return null;
  return {
    access_token: value.access_token,
    refresh_token: value.refresh_token,
    expires_at: value.expires_at,
    user: { id: user.id, username: user.username },
  };
}

function readStored(): AuthSession | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    return parseSession(JSON.parse(raw));
  } catch {
    return null;
  }
}

let current: AuthSession | null = readStored();

function notifyChanged(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
}

export function getSession(): AuthSession | null {
  return current;
}

export function setSession(session: AuthSession): void {
  current = session;
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // storage may be full or blocked; the in-memory session still works for this tab
  }
  notifyChanged();
}

export function clearSessionStorage(): void {
  current = null;
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore
  }
  notifyChanged();
}

/** Clear the session after Supabase rejects the refresh token. */
export function expireSession(): void {
  clearSessionStorage();
  if (typeof window !== "undefined") window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
}

/** Re-read a session written by another tab. */
export function syncSessionFromStorage(): AuthSession | null {
  current = readStored();
  return current;
}

export function subscribeSession(listener: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const onStorage = (event: StorageEvent) => {
    if (event.key !== SESSION_KEY) return;
    current = readStored();
    listener();
  };
  window.addEventListener(AUTH_CHANGED_EVENT, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(AUTH_CHANGED_EVENT, listener);
    window.removeEventListener("storage", onStorage);
  };
}

async function parseErrorResponse(response: Response): Promise<AuthRequestError> {
  let message = `Request failed (${response.status}). Try again.`;
  try {
    const data = (await response.json()) as { error?: { message?: string } };
    if (data?.error?.message) message = data.error.message;
  } catch {
    // keep the generic message
  }
  return new AuthRequestError(response.status, message);
}

async function authRequest(path: string, body: unknown): Promise<AuthSession> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new AuthRequestError(0, "Cannot reach the server. Check your connection and try again.");
  }
  if (!response.ok) throw await parseErrorResponse(response);
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new AuthRequestError(500, "The server sent an unexpected response.");
  }
  const session = parseSession(data);
  if (!session) throw new AuthRequestError(500, "The server sent an unexpected response.");
  setSession(session);
  return session;
}

export function registerAccount(username: string, password: string): Promise<AuthSession> {
  return authRequest("/api/auth/register", { username, password });
}

export function signInAccount(username: string, password: string): Promise<AuthSession> {
  return authRequest("/api/auth/login", { username, password });
}

export async function signOutAccount(): Promise<void> {
  const session = current;
  if (session && navigator.onLine) {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
    } catch {
      // Signing out locally still works offline; the server token expires on its own.
    }
  }
  clearSessionStorage();
}

let refreshPromise: Promise<AuthSession | null> | null = null;

/** Exchange the refresh token for a new session. Returns null on network/server trouble. */
export function refreshAuth(): Promise<AuthSession | null> {
  if (refreshPromise) return refreshPromise;
  const session = current;
  if (!session) return Promise.resolve(null);
  refreshPromise = (async () => {
    let response: Response;
    try {
      response = await fetch("/api/auth/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ refresh_token: session.refresh_token }),
      });
    } catch {
      return null;
    }
    if (response.ok) {
      try {
        const next = parseSession((await response.json()) as unknown);
        if (next) {
          setSession(next);
          return next;
        }
      } catch {
        // treat as temporary failure below
      }
      return null;
    }
    if (response.status === 400 || response.status === 401 || response.status === 403) {
      expireSession();
    }
    return null;
  })().finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
}

/**
 * Fetch a same-origin API path with the current access token. Refreshes once
 * on 401, and throws AuthRequestError so callers can show the right message.
 */
export async function authedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  let session = current;
  if (!session) throw new AuthRequestError(401, "Sign in to continue.");

  if (navigator.onLine && session.expires_at * 1000 - Date.now() < 90_000) {
    const refreshed = await refreshAuth();
    if (refreshed) session = refreshed;
    else if (!current) throw new AuthRequestError(401, "Your session expired. Sign in again.");
  }

  const send = (token: string): Promise<Response> => {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    return fetch(path, { ...init, headers });
  };

  let response: Response;
  try {
    response = await send(session.access_token);
  } catch {
    throw new AuthRequestError(0, "Cannot reach the server. Check your connection and try again.");
  }

  if (response.status === 401) {
    const refreshed = await refreshAuth();
    if (refreshed) {
      try {
        response = await send(refreshed.access_token);
      } catch {
        throw new AuthRequestError(0, "Cannot reach the server. Check your connection and try again.");
      }
    } else if (!current) {
      throw new AuthRequestError(401, "Your session expired. Sign in again.");
    } else {
      throw new AuthRequestError(503, "Could not verify your session. Try again in a moment.");
    }
  }
  return response;
}

export async function readApiError(response: Response, fallback = `Request failed (${response.status}). Try again.`): Promise<string> {
  try {
    const data = (await response.json()) as { error?: { message?: string } };
    if (data?.error?.message) return data.error.message;
  } catch {
    // keep fallback
  }
  return fallback;
}
