// Sync engine: replays the offline outbox in order and refreshes the on-device
// cache from the Worker when a connection is available.

import type { InboxItem, ProjectSummary, Workspace } from "../../../shared/types";
import { prefetchResourceFiles, pruneCachedResources } from "./files";
import { handleLocalRequest } from "./local-api";
import {
  deleteWorkspaceRecord,
  ensureHydrated,
  exclusive,
  getEpoch,
  notifySynced,
  persistInbox,
  persistIssues,
  persistLastSyncedAt,
  persistOutbox,
  persistProjects,
  persistWorkspace,
  refreshStatusFromState,
  setStatus,
  state,
  type OutboxEntry,
} from "./store";

/* ---------------------------------- Reads ----------------------------------- */

export async function localGet<T>(path: string): Promise<T> {
  const result = await handleLocalRequest("GET", path);
  return result.data as T;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Apply a successful online GET response to the local cache, unless an edit happened since. */
export async function applyServerGet(path: string, data: unknown, epochAtStart: number): Promise<void> {
  await exclusive(async () => {
    if (getEpoch() !== epochAtStart || state().outbox.length > 0) return;
    const st = state();
    const pathname = new URL(path, "http://devpad.local").pathname;

    if (pathname === "/api/projects" && isRecord(data) && Array.isArray(data.projects)) {
      st.projects = data.projects as ProjectSummary[];
      await persistProjects();
      refreshStatusFromState();
      return;
    }
    if (pathname === "/api/inbox" && isRecord(data) && Array.isArray(data.items)) {
      st.inbox = data.items as InboxItem[];
      await persistInbox();
      return;
    }
    const match = /^\/api\/projects\/([^/]+)$/.exec(pathname);
    if (match && isRecord(data) && isRecord(data.project) && typeof data.project.id === "string") {
      const ws = data as unknown as Workspace;
      const id = decodeURIComponent(match[1]);
      if (ws.project.id !== id) return;
      st.workspaces.set(id, ws);
      const index = st.projects.findIndex((project) => project.id === id);
      if (index >= 0) st.projects[index] = ws.project;
      else st.projects.push(ws.project);
      await Promise.all([persistWorkspace(id), persistProjects()]);
      const fileIds = ws.resources.filter((resource) => resource.kind === "file").map((resource) => resource.id);
      void prefetchResourceFiles(fileIds);
    }
  });
}

/* ---------------------------------- Outbox ---------------------------------- */

function describeEntry(entry: OutboxEntry): string {
  if (entry.upload) return `Upload "${entry.upload.filename}"`;
  return `Change (${entry.method} ${entry.path})`;
}

async function sendEntry(entry: OutboxEntry): Promise<{ ok: boolean; status: number; message?: string }> {
  const headers: Record<string, string> = { "X-DevPad-Mutation-Id": entry.mutationId };
  let body: BodyInit | undefined;
  if (entry.upload) {
    const { blob, filename, mime, resourceId } = entry.upload;
    const form = new FormData();
    form.append("id", resourceId);
    form.append("file", new File([blob], filename, { type: mime }), filename);
    body = form;
  } else if (entry.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(entry.body);
  }

  let response: Response;
  try {
    response = await fetch(entry.path, { method: entry.method, headers, body });
  } catch {
    return { ok: false, status: 0 };
  }
  if (response.ok) return { ok: true, status: response.status };

  let message = `The server answered ${response.status}.`;
  try {
    const data = (await response.json()) as { error?: { message?: string } };
    if (data?.error?.message) message = data.error.message;
  } catch {
    // keep the generic message
  }
  return { ok: false, status: response.status, message };
}

async function removeOutboxEntry(mutationId: string, issue?: string): Promise<void> {
  await exclusive(async () => {
    const st = state();
    st.outbox = st.outbox.filter((entry) => entry.mutationId !== mutationId);
    if (issue) {
      st.issues = [...st.issues.slice(-4), issue];
      await persistIssues();
    }
    await persistOutbox();
    refreshStatusFromState();
  });
}

async function finishSyncCycle(): Promise<void> {
  await exclusive(async () => {
    state().lastSyncedAt = new Date().toISOString();
    await persistLastSyncedAt();
    refreshStatusFromState();
  });
  await refreshOnlineCache();
  refreshStatusFromState();
  notifySynced();
}

let flushing: Promise<void> | null = null;
let refreshPromise: Promise<void> | null = null;

/**
 * Send queued changes to the Worker, oldest first.
 * Network failures and server errors keep the queue; permanent 4xx rejections
 * are removed and reported in the sync status panel so one bad edit cannot
 * block the rest of the queue.
 */
export function flushOutbox(): Promise<void> {
  if (flushing) return flushing;
  if (!navigator.onLine) {
    void ensureHydrated().then(refreshStatusFromState);
    return Promise.resolve();
  }

  let blocked = false;
  const run = (async () => {
    await ensureHydrated();
    if (state().outbox.length === 0) return;
    setStatus({ syncing: true });
    let removedAny = false;
    try {
      for (;;) {
        const entry = state().outbox[0];
        if (!entry) break;
        if (!navigator.onLine) break;
        const result = await sendEntry(entry);
        if (result.ok) {
          await removeOutboxEntry(entry.mutationId);
          removedAny = true;
          continue;
        }
        if (
          result.status === 0 ||
          result.status === 401 ||
          result.status === 403 ||
          result.status === 408 ||
          result.status === 429 ||
          result.status >= 500
        ) {
          blocked = true;
          break;
        }
        await removeOutboxEntry(
          entry.mutationId,
          `${describeEntry(entry)} could not be saved on the server: ${result.message ?? "the server rejected it."}`,
        );
        removedAny = true;
      }
    } finally {
      setStatus({ syncing: false });
      refreshStatusFromState();
    }
    if (removedAny && state().outbox.length === 0) {
      await finishSyncCycle();
    }
  })()
    .catch((error: unknown) => {
      blocked = true;
      console.error("DevPad sync failed", error);
    })
    .finally(() => {
      flushing = null;
      setStatus({ syncing: false });
      refreshStatusFromState();
      if (!blocked && navigator.onLine && state().outbox.length > 0) void flushOutbox();
    });
  flushing = run;
  return run;
}

/* --------------------------------- Refresh ---------------------------------- */

async function fetchJson<T>(path: string): Promise<T> {
  const response = await fetch(path, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`GET ${path} failed (${response.status}).`);
  return (await response.json()) as T;
}

/**
 * Pull a complete copy of the workspace into IndexedDB so every project can be
 * opened without a connection. Skipped while edits are waiting to sync.
 */
export function refreshOnlineCache(): Promise<void> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    await ensureHydrated();
    if (!navigator.onLine || state().outbox.length > 0) return;
    const epochAtStart = getEpoch();
    try {
      const projectsRes = await fetchJson<{ projects: ProjectSummary[] }>("/api/projects");
      const inboxRes = await fetchJson<{ items: InboxItem[] }>("/api/inbox");
      const workspaces = new Map<string, Workspace>();
      for (const project of projectsRes.projects) {
        const ws = await fetchJson<Workspace>(`/api/projects/${project.id}`);
        workspaces.set(project.id, ws);
      }
      if (getEpoch() !== epochAtStart || state().outbox.length > 0 || !navigator.onLine) return;

      await exclusive(async () => {
        if (getEpoch() !== epochAtStart || state().outbox.length > 0) return;
        const st = state();
        const staleIds = [...st.workspaces.keys()].filter((id) => !workspaces.has(id));
        st.projects = projectsRes.projects;
        st.inbox = inboxRes.items;
        st.workspaces = workspaces;
        st.lastSyncedAt = new Date().toISOString();
        await Promise.all([
          persistProjects(),
          persistInbox(),
          persistLastSyncedAt(),
          ...Array.from(workspaces.keys()).map((id) => persistWorkspace(id)),
          ...staleIds.map((id) => deleteWorkspaceRecord(id)),
        ]);
        refreshStatusFromState();
      });

      notifySynced();
      const fileIds = [...workspaces.values()].flatMap((ws) =>
        ws.resources.filter((resource) => resource.kind === "file").map((resource) => resource.id),
      );
      void prefetchResourceFiles(fileIds);
      void pruneCachedResources(fileIds);
    } catch {
      // Keep the local copy when the network or the server is unavailable.
    }
  })().finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
}

/* ----------------------------------- Init ----------------------------------- */

let initialized = false;

export async function initOffline(): Promise<void> {
  if (initialized) return;
  initialized = true;
  setStatus({ online: navigator.onLine });
  await ensureHydrated();
  refreshStatusFromState();
  setStatus({ online: navigator.onLine });

  window.addEventListener("online", () => {
    setStatus({ online: true });
    if (state().outbox.length > 0) void flushOutbox();
    else void refreshOnlineCache();
  });
  window.addEventListener("offline", () => setStatus({ online: false }));
  window.addEventListener("devpad:sync-now", () => {
    if (navigator.onLine) void flushOutbox();
  });

  let lastRefreshKick = 0;
  const kick = (): void => {
    if (!navigator.onLine || document.hidden) return;
    if (state().outbox.length > 0) {
      void flushOutbox();
      return;
    }
    // Keep the offline copy fresh while the installed app is open online.
    const lastSyncedAt = state().lastSyncedAt;
    const last = lastSyncedAt ? Date.parse(lastSyncedAt) : 0;
    if (Date.now() - last > 5 * 60_000 && Date.now() - lastRefreshKick > 60_000) {
      lastRefreshKick = Date.now();
      void refreshOnlineCache();
    }
  };
  window.addEventListener("focus", kick);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") kick();
  });
  window.setInterval(kick, 20_000);

  if (navigator.onLine) {
    if (state().outbox.length > 0) void flushOutbox();
    else void refreshOnlineCache();
  }
}

export async function clearSyncIssues(): Promise<void> {
  await exclusive(async () => {
    const st = state();
    st.issues = [];
    await persistIssues();
    refreshStatusFromState();
  });
}
