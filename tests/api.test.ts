import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectSummary, Resource, Workspace } from "../shared/types";
import app from "../worker/index";

const BASE = "https://devpad.test";
const SUPABASE = "https://supabase.test";
const ANON_KEY = "anon-key-for-tests";
const SERVICE_KEY = "service-key-for-tests";

const appEnv = {
  SUPABASE_URL: SUPABASE,
  SUPABASE_ANON_KEY: ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
} as unknown as Env;

interface FakeUser {
  id: string;
  email: string;
  password: string;
  username: string;
}

interface FakeSession {
  userId: string;
  refresh: string;
}

interface FakeWorkspaceRow {
  state: unknown;
  revision: number;
  updated_at: string | null;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}

/** In-memory stand-in for the Supabase Auth, PostgREST, and Storage endpoints DevPad calls. */
class FakeSupabase {
  usersByEmail = new Map<string, FakeUser>();
  usersById = new Map<string, FakeUser>();
  profiles = new Map<string, string>();
  sessions = new Map<string, FakeSession>();
  refreshToAccess = new Map<string, string>();
  workspaces = new Map<string, FakeWorkspaceRow>();
  objects = new Map<string, { bytes: Uint8Array<ArrayBuffer>; contentType: string }>();
  calls: string[] = [];

  reset(): void {
    this.usersByEmail.clear();
    this.usersById.clear();
    this.profiles.clear();
    this.sessions.clear();
    this.refreshToAccess.clear();
    this.workspaces.clear();
    this.objects.clear();
    this.calls = [];
  }

  /** Simulate an auth user with no profile row, e.g. a half-finished signup. */
  addRawUser(email: string, username: string): FakeUser {
    const user: FakeUser = { id: crypto.randomUUID(), email, password: "password123", username };
    this.usersByEmail.set(email, user);
    this.usersById.set(user.id, user);
    return user;
  }

  issueSession(user: FakeUser): Record<string, unknown> {
    const access = `access-${crypto.randomUUID()}`;
    const refresh = `refresh-${crypto.randomUUID()}`;
    this.sessions.set(access, { userId: user.id, refresh });
    this.refreshToAccess.set(refresh, access);
    return {
      access_token: access,
      token_type: "bearer",
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      refresh_token: refresh,
      user: { id: user.id, email: user.email, user_metadata: { username: user.username } },
    };
  }

  private bearer(request: Request): string {
    const header = request.headers.get("authorization") ?? "";
    return header.startsWith("Bearer ") ? header.slice(7) : "";
  }

  private authUser(request: Request): FakeUser | null {
    const access = this.bearer(request);
    const session = this.sessions.get(access);
    if (!session) return null;
    return this.usersById.get(session.userId) ?? null;
  }

  async handle(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const request = new Request(String(input), init);
    const url = new URL(request.url);
    if (url.origin !== SUPABASE) throw new Error(`Unexpected outbound request: ${request.url}`);
    const path = url.pathname;
    const method = request.method;
    this.calls.push(`${method} ${path}`);
    const apikey = request.headers.get("apikey");

    if (path === "/auth/v1/token") {
      if (apikey !== ANON_KEY) return json({ message: "Invalid API key" }, 401);
      const grant = url.searchParams.get("grant_type");
      const body = (await request.json().catch(() => ({}))) as { email?: string; password?: string; refresh_token?: string };
      if (grant === "password") {
        const user = body.email ? this.usersByEmail.get(body.email.toLowerCase()) : undefined;
        if (!user || user.password !== body.password) {
          return json({ error_code: "invalid_credentials", msg: "Invalid login credentials" }, 400);
        }
        return json(this.issueSession(user));
      }
      if (grant === "refresh_token") {
        const refresh = body.refresh_token ?? "";
        const oldAccess = this.refreshToAccess.get(refresh);
        const session = oldAccess ? this.sessions.get(oldAccess) : undefined;
        if (!oldAccess || !session) {
          return json({ error_code: "refresh_token_not_found", msg: "Invalid Refresh Token: Refresh Token Not Found" }, 400);
        }
        this.sessions.delete(oldAccess);
        this.refreshToAccess.delete(refresh);
        const user = this.usersById.get(session.userId);
        if (!user) return json({ error_code: "refresh_token_not_found", msg: "Invalid Refresh Token" }, 400);
        return json(this.issueSession(user));
      }
      return json({ error_code: "unsupported_grant_type", msg: "Unsupported grant type" }, 400);
    }

    if (path === "/auth/v1/user" && method === "GET") {
      if (apikey !== ANON_KEY) return json({ message: "Invalid API key" }, 401);
      const user = this.authUser(request);
      if (!user) return json({ message: "invalid JWT: unable to parse or verify signature" }, 401);
      return json({ id: user.id, email: user.email, user_metadata: { username: user.username } });
    }

    if (path === "/auth/v1/logout" && method === "POST") {
      if (apikey !== ANON_KEY) return json({ message: "Invalid API key" }, 401);
      const access = this.bearer(request);
      const session = this.sessions.get(access);
      if (session) {
        this.refreshToAccess.delete(session.refresh);
        this.sessions.delete(access);
      }
      return new Response(null, { status: 204 });
    }

    if (path === "/auth/v1/admin/users" && method === "POST") {
      if (apikey !== SERVICE_KEY) return json({ message: "Invalid API key" }, 401);
      const body = (await request.json()) as { email: string; password: string; user_metadata?: { username?: string } };
      const email = body.email.toLowerCase();
      if (this.usersByEmail.has(email)) {
        return json({ error_code: "email_exists", msg: "A user with this email address has already been registered" }, 422);
      }
      const username = body.user_metadata?.username ?? email.split("@")[0];
      const user: FakeUser = { id: crypto.randomUUID(), email, password: body.password, username };
      this.usersByEmail.set(email, user);
      this.usersById.set(user.id, user);
      this.profiles.set(username, user.id);
      return json({ id: user.id, email, user_metadata: { username } });
    }

    if (path === "/rest/v1/profiles" && method === "GET") {
      if (apikey !== SERVICE_KEY) return json({ message: "Invalid API key" }, 401);
      const filter = url.searchParams.get("username") ?? "";
      const username = decodeURIComponent(filter.replace(/^eq\./, ""));
      const id = this.profiles.get(username);
      return json(id ? [{ id }] : []);
    }

    if (path === "/rest/v1/user_workspaces") {
      if (apikey !== SERVICE_KEY) return json({ message: "Invalid API key" }, 401);
      if (method === "GET") {
        const filter = url.searchParams.get("user_id") ?? "";
        const userId = decodeURIComponent(filter.replace(/^eq\./, ""));
        const row = this.workspaces.get(userId);
        return json(row ? [{ user_id: userId, ...row }] : []);
      }
      if (method === "POST") {
        const body = (await request.json()) as { user_id: string; state: unknown; revision: number; updated_at: string | null };
        if (this.workspaces.has(body.user_id)) return json({ code: "23505", message: "duplicate key value" }, 409);
        const row: FakeWorkspaceRow = { state: body.state, revision: body.revision, updated_at: body.updated_at };
        this.workspaces.set(body.user_id, row);
        return json([{ user_id: body.user_id, ...row }]);
      }
      if (method === "PATCH") {
        const userFilter = url.searchParams.get("user_id") ?? "";
        const revisionFilter = url.searchParams.get("revision") ?? "eq.0";
        const userId = decodeURIComponent(userFilter.replace(/^eq\./, ""));
        const revision = Number(revisionFilter.replace(/^eq\./, ""));
        const row = this.workspaces.get(userId);
        if (!row || row.revision !== revision) return json([]); // zero rows updated: compare-and-swap lost
        const body = (await request.json()) as { state: unknown; revision: number; updated_at: string | null };
        row.state = body.state;
        row.revision = body.revision;
        row.updated_at = body.updated_at;
        return json([{ user_id: userId, ...row }]);
      }
    }

    const storagePrefix = "/storage/v1/object/devpad-files";
    if (path.startsWith(storagePrefix)) {
      if (apikey !== SERVICE_KEY) return json({ message: "Invalid API key" }, 401);
      if (path === storagePrefix && method === "DELETE") {
        const body = (await request.json()) as { prefixes?: string[] };
        for (const prefix of body.prefixes ?? []) this.objects.delete(decodeURIComponent(prefix));
        return json([]);
      }
      const key = decodeURIComponent(path.slice(storagePrefix.length + 1));
      if ((method === "POST" || method === "PUT") && key) {
        const bytes = new Uint8Array(await request.arrayBuffer());
        this.objects.set(key, { bytes, contentType: request.headers.get("content-type") ?? "application/octet-stream" });
        return json({ Key: key });
      }
      if (method === "GET" && key) {
        const object = this.objects.get(key);
        if (!object) return json({ statusCode: "404", error: "not_found", message: "Object not found" }, 404);
        return new Response(object.bytes, {
          status: 200,
          headers: { "content-type": object.contentType, "content-length": String(object.bytes.byteLength) },
        });
      }
    }

    return json({ message: `Unhandled fake Supabase request: ${method} ${path}` }, 404);
  }
}

const fake = new FakeSupabase();

beforeEach(() => {
  fake.reset();
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => fake.handle(input, init));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

type Json = Record<string, any>;

interface CallOptions {
  method?: string;
  token?: string;
  body?: unknown;
  form?: FormData;
  headers?: Record<string, string>;
}

async function call(path: string, options: CallOptions = {}): Promise<{ response: Response; status: number; data: Json }> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    Origin: BASE,
    "Sec-Fetch-Site": "same-origin",
    ...(options.headers ?? {}),
  };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  let body: BodyInit | undefined;
  if (options.form) {
    body = options.form;
  } else if (options.body !== undefined) {
    if (!Object.keys(headers).some((key) => key.toLowerCase() === "content-type")) {
      headers["Content-Type"] = "application/json";
    }
    body = typeof options.body === "string" ? options.body : JSON.stringify(options.body);
  }
  const method = options.method ?? (body !== undefined ? "POST" : "GET");
  const response = await app.request(`${BASE}${path}`, { method, headers, body }, appEnv);
  const text = await response.text();
  let data: Json = {};
  try {
    data = text ? (JSON.parse(text) as Json) : {};
  } catch {
    data = { raw: text };
  }
  return { response, status: response.status, data };
}

async function registerUser(username: string, password = "password123"): Promise<Json> {
  const result = await call("/api/auth/register", { body: { username, password } });
  expect(result.status).toBe(201);
  return result.data;
}

function makeProject(id: string, name: string, updatedAt: string): ProjectSummary {
  return {
    id,
    name,
    slug: id,
    summary: "Test project",
    status: "building",
    tech_stack: [],
    tags: [],
    color: "teal",
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: updatedAt,
    progress: 0,
    counts: {
      prompts: 0,
      ideas: 0,
      cards: 0,
      cards_done: 0,
      checklist_items: 0,
      checklist_done: 0,
      inbox: 0,
      resources: 0,
      milestones: 0,
      checklists: 0,
    },
  };
}

function makeWorkspace(id: string, name: string, updatedAt: string, resources: Resource[] = []): Workspace {
  return {
    project: makeProject(id, name, updatedAt),
    columns: [],
    inbox: [],
    prompts: [],
    milestones: [],
    ideas: [],
    cards: [],
    checklists: [],
    resources,
  };
}

function cloudState(workspaces: Workspace[], extra: Json = {}): Json {
  return {
    projects: workspaces.map((entry) => entry.project),
    inbox: [],
    workspaces: Object.fromEntries(workspaces.map((entry) => [entry.project.id, entry])),
    tombstones: { projects: {}, inbox: {} },
    ...extra,
  };
}

describe("Worker API and security", () => {
  it("serves health headers and blocks cross-site writes and unauthenticated API calls", async () => {
    const health = await call("/api/health");
    expect(health.status).toBe(200);
    expect(health.data.ok).toBe(true);
    expect(health.data.app).toBe("devpad");
    expect(health.response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(health.response.headers.get("x-frame-options")).toBe("DENY");
    expect(health.response.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");

    const crossOrigin = await call("/api/auth/login", {
      body: { username: "alice", password: "password123" },
      headers: { Origin: "https://evil.example", "Sec-Fetch-Site": "" },
    });
    expect(crossOrigin.status).toBe(403);
    expect(crossOrigin.data.error.message).toContain("Cross-site");

    const crossSiteFetch = await call("/api/auth/login", {
      body: { username: "alice", password: "password123" },
      headers: { "Sec-Fetch-Site": "cross-site" },
    });
    expect(crossSiteFetch.status).toBe(403);

    const wrongType = await call("/api/auth/login", {
      body: JSON.stringify({ username: "alice", password: "password123" }),
      headers: { "Content-Type": "text/plain" },
    });
    expect(wrongType.status).toBe(415);

    const noToken = await call("/api/cloud/state");
    expect(noToken.status).toBe(401);
    expect(noToken.data.error.code).toBe("unauthorized");

    const badToken = await call("/api/cloud/state", { token: "not-a-real-token" });
    expect(badToken.status).toBe(401);
    expect(badToken.data.error.message).toContain("session expired");

    const unknownNoAuth = await call("/api/nope");
    expect(unknownNoAuth.status).toBe(401);

    const session = await registerUser("alice");
    const unknown = await call("/api/nope", { token: session.access_token });
    expect(unknown.status).toBe(404);
    expect(unknown.data.error.message).toContain("does not exist");
  });

  it("registers, signs in, refreshes, and signs out with username and password", async () => {
    const shortPassword = await call("/api/auth/register", {
      body: { username: "Alice_01", password: "short" },
    });
    expect(shortPassword.status).toBe(400);
    expect(shortPassword.data.error.message).toContain("at least 8");

    const badUsername = await call("/api/auth/register", {
      body: { username: "a", password: "password123" },
    });
    expect(badUsername.status).toBe(400);
    expect(badUsername.data.error.message).toContain("3 to 24");

    const registered = await call("/api/auth/register", {
      body: { username: "  Alice_01 ", password: "correct horse" },
    });
    expect(registered.status).toBe(201);
    expect(registered.data.user.username).toBe("alice_01");
    expect(registered.data.user.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(registered.data.access_token).toBeTruthy();
    expect(registered.data.refresh_token).toBeTruthy();
    expect(registered.data.expires_at).toBeGreaterThan(Math.floor(Date.now() / 1000));
    expect(fake.profiles.get("alice_01")).toBe(registered.data.user.id);
    expect(fake.usersByEmail.get("alice_01@users.devpad.local")?.password).toBe("correct horse");

    const duplicate = await call("/api/auth/register", { body: { username: "ALICE_01", password: "another one" } });
    expect(duplicate.status).toBe(409);
    expect(duplicate.data.error.message).toContain("taken");

    // An auth user that exists without a profile row still collides on the Admin API.
    fake.addRawUser("taken@users.devpad.local", "taken");
    const orphanCollision = await call("/api/auth/register", { body: { username: "taken", password: "password123" } });
    expect(orphanCollision.status).toBe(409);
    expect(orphanCollision.data.error.message).toContain("taken");

    const wrongPassword = await call("/api/auth/login", { body: { username: "alice_01", password: "wrong password" } });
    expect(wrongPassword.status).toBe(401);
    expect(wrongPassword.data.error.message).toBe("That username or password is not correct.");

    const unknownUser = await call("/api/auth/login", { body: { username: "nobody_here", password: "password123" } });
    expect(unknownUser.status).toBe(401);
    expect(unknownUser.data.error.message).toBe("That username or password is not correct.");

    const missingField = await call("/api/auth/login", { body: { username: "alice_01" } });
    expect(missingField.status).toBe(400);

    const signedIn = await call("/api/auth/login", { body: { username: "ALICE_01", password: "correct horse" } });
    expect(signedIn.status).toBe(200);
    expect(signedIn.data.user.username).toBe("alice_01");
    expect(signedIn.data.access_token).not.toBe(registered.data.access_token);

    const workspace = await call("/api/cloud/state", { token: signedIn.data.access_token });
    expect(workspace.status).toBe(200);
    expect(workspace.data.revision).toBe(0);

    const refreshed = await call("/api/auth/refresh", { body: { refresh_token: signedIn.data.refresh_token } });
    expect(refreshed.status).toBe(200);
    expect(refreshed.data.access_token).not.toBe(signedIn.data.access_token);
    expect(refreshed.data.refresh_token).not.toBe(signedIn.data.refresh_token);
    expect(refreshed.data.user.username).toBe("alice_01");

    const reuse = await call("/api/auth/refresh", { body: { refresh_token: signedIn.data.refresh_token } });
    expect(reuse.status).toBe(401);
    expect(reuse.data.error.message).toContain("session expired");

    const missingRefresh = await call("/api/auth/refresh", { body: {} });
    expect(missingRefresh.status).toBe(400);

    const refreshedAccess = refreshed.data.access_token as string;
    const beforeLogout = await call("/api/cloud/state", { token: refreshedAccess });
    expect(beforeLogout.status).toBe(200);

    const loggedOut = await call("/api/auth/logout", { method: "POST", token: refreshedAccess });
    expect(loggedOut.status).toBe(200);
    expect(loggedOut.data.ok).toBe(true);

    const afterLogout = await call("/api/cloud/state", { token: refreshedAccess });
    expect(afterLogout.status).toBe(401);
    const refreshAfterLogout = await call("/api/auth/refresh", { body: { refresh_token: refreshed.data.refresh_token } });
    expect(refreshAfterLogout.status).toBe(401);

    // The earlier session was not logged out by the login call.
    const otherSession = await call("/api/cloud/state", { token: registered.data.access_token });
    expect(otherSession.status).toBe(200);
  });
});

describe("Cloud workspace sync", () => {
  it("keeps one workspace per user, rejects bad payloads, and merges concurrent saves", async () => {
    const alice = await registerUser("alice");
    const bob = await registerUser("bob");

    const empty = await call("/api/cloud/state", { token: alice.access_token });
    expect(empty.status).toBe(200);
    expect(empty.data).toEqual({
      state: { projects: [], inbox: [], workspaces: {}, tombstones: { projects: {}, inbox: {} } },
      revision: 0,
      updated_at: null,
    });

    const badShape = await call("/api/cloud/state", {
      method: "PUT",
      token: alice.access_token,
      body: { state: { workspaces: [] }, base_revision: 0 },
    });
    expect(badShape.status).toBe(400);
    expect(badShape.data.error.message).toContain("Invalid input.");

    const badRevision = await call("/api/cloud/state", {
      method: "PUT",
      token: alice.access_token,
      body: { state: cloudState([]), base_revision: -1 },
    });
    expect(badRevision.status).toBe(400);

    const p1 = makeWorkspace("proj-one", "Project One", "2026-01-02T00:00:00.000Z");
    const firstState = cloudState([p1], {
      inbox: [
        {
          id: "inbox-one",
          project_id: null,
          content: "Global thought",
          item_type_hint: "note",
          created_at: "2026-01-02T01:00:00.000Z",
        },
      ],
    });
    const first = await call("/api/cloud/state", {
      method: "PUT",
      token: alice.access_token,
      body: { state: firstState, base_revision: 0 },
    });
    expect(first.status).toBe(200);
    expect(first.data.revision).toBe(1);
    expect(first.data.merged).toBe(false);
    expect(Object.keys(first.data.state.workspaces)).toEqual(["proj-one"]);
    expect(first.data.state.inbox).toHaveLength(1);
    expect(first.data.state.projects[0].name).toBe("Project One");

    const fetched = await call("/api/cloud/state", { token: alice.access_token });
    expect(fetched.data.revision).toBe(1);
    expect(fetched.data.state.inbox[0].content).toBe("Global thought");

    // Bob's workspace is separate.
    const bobView = await call("/api/cloud/state", { token: bob.access_token });
    expect(bobView.data.revision).toBe(0);
    expect(bobView.data.state.workspaces).toEqual({});

    const p1v2 = makeWorkspace("proj-one", "Project One v2", "2026-01-04T00:00:00.000Z");
    const second = await call("/api/cloud/state", {
      method: "PUT",
      token: alice.access_token,
      body: { state: cloudState([p1v2], { inbox: fetched.data.state.inbox, tombstones: first.data.state.tombstones }), base_revision: 1 },
    });
    expect(second.status).toBe(200);
    expect(second.data.revision).toBe(2);
    expect(second.data.merged).toBe(false);

    // A second device saves from the old base revision: the newer P1 edit wins and P2 is added.
    const p1old = makeWorkspace("proj-one", "Project One old", "2026-01-02T00:00:00.000Z");
    const p2 = makeWorkspace("proj-two", "Project Two", "2026-01-03T00:00:00.000Z");
    const stale = await call("/api/cloud/state", {
      method: "PUT",
      token: alice.access_token,
      body: {
        state: cloudState([p1old, p2], { tombstones: { projects: {}, inbox: {} } }),
        base_revision: 1,
      },
    });
    expect(stale.status).toBe(200);
    expect(stale.data.revision).toBe(3);
    expect(stale.data.merged).toBe(true);
    expect(stale.data.state.workspaces["proj-one"].project.name).toBe("Project One v2");
    expect(stale.data.state.workspaces["proj-two"].project.name).toBe("Project Two");
    expect(stale.data.state.projects).toHaveLength(2);
    expect(stale.data.state.inbox).toHaveLength(1);

    // Deleting a project leaves a tombstone so an older device cannot resurrect it.
    const deleted = await call("/api/cloud/state", {
      method: "PUT",
      token: alice.access_token,
      body: {
        state: cloudState([p2], {
          tombstones: { projects: { "proj-one": "2026-01-06T00:00:00.000Z" }, inbox: {} },
        }),
        base_revision: 3,
      },
    });
    expect(deleted.status).toBe(200);
    expect(deleted.data.revision).toBe(4);
    expect(deleted.data.state.workspaces["proj-one"]).toBeUndefined();
    expect(deleted.data.state.projects.map((entry: Json) => entry.id)).toEqual(["proj-two"]);
    expect(deleted.data.state.tombstones.projects["proj-one"]).toBe("2026-01-06T00:00:00.000Z");

    // A late save from the old base with the deleted project still gets a tombstone applied.
    const staleResurrect = await call("/api/cloud/state", {
      method: "PUT",
      token: alice.access_token,
      body: { state: cloudState([p1old, p2]), base_revision: 2 },
    });
    expect(staleResurrect.status).toBe(200);
    expect(staleResurrect.data.merged).toBe(true);
    expect(staleResurrect.data.state.workspaces["proj-one"]).toBeUndefined();

    const oversized = await call("/api/cloud/state", {
      method: "PUT",
      token: alice.access_token,
      body: {
        state: cloudState([makeWorkspace("proj-big", "x".repeat(8 * 1024 * 1024 + 200), "2026-01-02T00:00:00.000Z")]),
        base_revision: 5,
      },
    });
    expect(oversized.status).toBe(413);
    expect(oversized.data.error.message).toContain("8 MB");
  });
});

describe("Cloud file storage", () => {
  const FILE_ID = "file-abc-123";

  it("uploads, downloads, isolates, and cleans up files through private storage", async () => {
    const alice = await registerUser("alice");
    const bob = await registerUser("bob");
    const resource: Resource = {
      id: FILE_ID,
      project_id: "proj-files",
      kind: "file",
      title: "notes.md",
      url_or_path: `proj-files/${FILE_ID}`,
      mime_type: "text/markdown",
      size_bytes: 18,
      created_at: "2026-01-02T00:00:00.000Z",
    };
    const linkResource: Resource = {
      id: "link-abc-123",
      project_id: "proj-files",
      kind: "link",
      title: "Docs",
      url_or_path: "https://example.com/docs",
      mime_type: "",
      size_bytes: 0,
      created_at: "2026-01-02T00:00:00.000Z",
    };
    const filesWorkspace = makeWorkspace("proj-files", "Files Project", "2026-01-02T00:00:00.000Z", [resource, linkResource]);
    const saved = await call("/api/cloud/state", {
      method: "PUT",
      token: alice.access_token,
      body: { state: cloudState([filesWorkspace]), base_revision: 0 },
    });
    expect(saved.status).toBe(200);

    const form = new FormData();
    form.append("file", new File(["# Notes\nHello world"], "notes.md", { type: "text/markdown" }));
    const uploaded = await call(`/api/files/${FILE_ID}`, { method: "POST", token: alice.access_token, form });
    expect(uploaded.status).toBe(201);
    expect(uploaded.data.ok).toBe(true);
    const aliceId = alice.user.id as string;
    const objectKey = `${aliceId}/${FILE_ID}`;
    expect(fake.objects.has(objectKey)).toBe(true);
    expect(new TextDecoder().decode(fake.objects.get(objectKey)!.bytes)).toContain("# Notes");

    const badIdForm = new FormData();
    badIdForm.append("file", new File(["x"], "x.txt", { type: "text/plain" }));
    const badId = await call("/api/files/ab", { method: "POST", token: alice.access_token, form: badIdForm });
    expect(badId.status).toBe(400);

    const emptyForm = new FormData();
    const noFile = await call(`/api/files/${FILE_ID}`, { method: "POST", token: alice.access_token, form: emptyForm });
    expect(noFile.status).toBe(400);
    expect(noFile.data.error.message).toContain("Choose a file");

    const zeroForm = new FormData();
    zeroForm.append("file", new File([], "empty.txt", { type: "text/plain" }));
    const zero = await call(`/api/files/${FILE_ID}`, { method: "POST", token: alice.access_token, form: zeroForm });
    expect(zero.status).toBe(400);
    expect(zero.data.error.message).toContain("empty");

    const bigForm = new FormData();
    bigForm.append("file", new File([new Uint8Array(10 * 1024 * 1024 + 1)], "big.txt", { type: "text/plain" }));
    const tooBig = await call(`/api/files/${FILE_ID}`, { method: "POST", token: alice.access_token, form: bigForm });
    expect(tooBig.status).toBe(413);
    expect(tooBig.data.error.message).toContain("10 MB");

    const rawDownload = await call(`/api/resources/${FILE_ID}/file`, { token: alice.access_token });
    expect(rawDownload.status).toBe(200);
    expect(rawDownload.response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(rawDownload.response.headers.get("content-disposition")).toContain("inline");
    expect(rawDownload.data.raw).toContain("Hello world");

    const attachment = await call(`/api/resources/${FILE_ID}/file?download=1`, { token: alice.access_token });
    expect(attachment.status).toBe(200);
    expect(attachment.response.headers.get("content-disposition")).toContain("attachment");

    // Bob has no such resource, so the route hides it.
    const bobDownload = await call(`/api/resources/${FILE_ID}/file`, { token: bob.access_token });
    expect(bobDownload.status).toBe(404);

    const unknown = await call("/api/resources/file-zzz-999/file", { token: alice.access_token });
    expect(unknown.status).toBe(404);
    expect(unknown.data.error.message).toContain("File not found");

    // Removing the file resource from the workspace deletes its stored object.
    const withoutFile = makeWorkspace("proj-files", "Files Project", "2026-01-03T00:00:00.000Z", [linkResource]);
    const updated = await call("/api/cloud/state", {
      method: "PUT",
      token: alice.access_token,
      body: { state: cloudState([withoutFile]), base_revision: 1 },
    });
    expect(updated.status).toBe(200);
    expect(fake.calls.some((entry) => entry === "DELETE /storage/v1/object/devpad-files")).toBe(true);
    expect(fake.objects.has(objectKey)).toBe(false);

    const afterDelete = await call(`/api/resources/${FILE_ID}/file`, { token: alice.access_token });
    expect(afterDelete.status).toBe(404);

    // Bob's workspace and folder stayed untouched by Alice's cleanup.
    expect(fake.objects.has(`${bob.user.id as string}/${FILE_ID}`)).toBe(false);
  });
});
