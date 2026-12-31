// Sync engine: keeps the on-device store as the working copy and syncs it to
// the signed-in user's cloud workspace. Queued changes go up as a full snapshot
// with compare-and-swap on the revision; the server merges concurrent edits.

import {
  cloudFileIds,
  hasCloudData,
  normalizeCloudState,
  type CloudState,
  type CloudStateResponse,
} from "../../../shared/cloud";
import type { Workspace } from "../../../shared/types";
import { AuthRequestError, authedFetch, readApiError } from "../auth/session";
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
  persistRevision,
  persistTombstones,
  persistWorkspace,
  refreshStatusFromState,
  setStatus,
  state,
  type OutboxEntry,
  type UploadPayload,
} from "./store";

/* ---------------------------------- Reads ----------------------------------- */

export async function localGet<T>(path: string): Promise<T> {
  const result = await handleLocalRequest("GET", path);
  return result.data as T;
}

function buildCloudState(): CloudState {
  const st = state();
  const workspaces: Record<string, Workspace> = {};
  for (const [id, ws] of st.workspaces) workspaces[id] = ws;
  return {
    projects: Object.values(workspaces).map((ws) => ws.project),
    inbox: st.inbox,
    workspaces,
    tombstones: st.tombstones,
  };
}

function prefetchAndPrune(cloud: CloudState): void {
  const fileIds = Object.values(cloud.workspaces).flatMap((ws) =>
    ws.resources.filter((resource) => resource.kind === "file").map((resource) => resource.id),
  );
  void prefetchResourceFiles(fileIds);
  void pruneCachedResources(fileIds);
}

/** Replace the local copy with a server snapshot and persist it. */
async function applyCloudResponse(data: CloudStateResponse): Promise<void> {
  const remote = normalizeCloudState(data.state);
  await exclusive(async () => {
    const st = state();
    const staleIds = [...st.workspaces.keys()].filter((id) => !remote.workspaces[id]);
    const now = new Date().toISOString();
    st.projects = Object.values(remote.workspaces)
      .map((ws) => ws.project)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    st.inbox = remote.inbox;
    st.workspaces = new Map(Object.entries(remote.workspaces));
    st.tombstones = remote.tombstones;
    st.revision = data.revision;
    st.lastSyncedAt = now;
    await Promise.all([
      persistProjects(),
      persistInbox(),
      persistTombstones(),
      persistRevision(),
      persistLastSyncedAt(),
      ...Object.keys(remote.workspaces).map((id) => persistWorkspace(id)),
      ...staleIds.map((id) => deleteWorkspaceRecord(id)),
    ]);
    refreshStatusFromState();
  });
  prefetchAndPrune(remote);
  notifySynced();
}

async function addIssue(message: string): Promise<void> {
  await exclusive(async () => {
    const st = state();
    if (st.issues[st.issues.length - 1] === message) return;
    st.issues = [...st.issues.slice(-4), message];
    await persistIssues();
    refreshStatusFromState();
  });
}

/* ---------------------------------- Outbox ---------------------------------- */

async function uploadQueuedFile(upload: UploadPayload): Promise<void> {
  const form = new FormData();
  form.append("file", new File([upload.blob], upload.filename, { type: upload.mime }), upload.filename);
  let response: Response;
  try {
    response = await authedFetch(`/api/files/${encodeURIComponent(upload.resourceId)}`, {
      method: "POST",
      body: form,
    });
  } catch (error) {
    if (error instanceof AuthRequestError) throw error;
    throw new AuthRequestError(0, "Cannot reach the server. Check your connection and try again.");
  }
  if (!response.ok) {
    const fallback =
      response.status === 413
        ? `"${upload.filename}" is too large for the cloud workspace.`
        : `Could not upload "${upload.filename}" (${response.status}).`;
    throw new AuthRequestError(response.status, await readApiError(response, fallback));
  }
}

export function describeEntry(entry: OutboxEntry): string {
  if (entry.upload) return `Upload "${entry.upload.filename}"`;
  return `Change (${entry.method} ${entry.path})`;
}

let flushing: Promise<void> | null = null;

/**
 * Push queued files and the workspace snapshot to the server, then apply the
 * server's canonical (possibly merged) state. Network failures keep the queue
 * for the next connection; permanent rejections are reported in the sync panel.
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
    try {
      for (let round = 0; round < 25; round += 1) {
        const queue = [...state().outbox];
        if (queue.length === 0) break;
        if (!navigator.onLine) {
          blocked = true;
          break;
        }
        const epochAtStart = getEpoch();
        const sentIds = new Set(queue.map((entry) => entry.mutationId));

        try {
          // Files deleted locally before this sync never need to reach storage.
          const liveFileIds = cloudFileIds(buildCloudState());
          for (const entry of queue) {
            if (entry.upload && liveFileIds.has(entry.upload.resourceId)) await uploadQueuedFile(entry.upload);
          }
        } catch (error) {
          blocked = true;
          if (error instanceof AuthRequestError) {
            if (error.status === 400 || error.status === 413) await addIssue(error.message);
            else if (error.status !== 401 && error.status !== 403 && error.status < 500 && error.status !== 0) {
              await addIssue(error.message);
            }
          } else {
            console.error("DevPad upload failed", error);
          }
          break;
        }

        const payload = JSON.stringify({ state: buildCloudState(), base_revision: state().revision });
        if (payload.length > 8_500_000) {
          await addIssue("This workspace is too large to save to the cloud. Remove a project or some files and try again.");
          blocked = true;
          break;
        }

        let response: Response;
        try {
          response = await authedFetch("/api/cloud/state", {
            method: "PUT",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: payload,
          });
        } catch (error) {
          blocked = true;
          if (!(error instanceof AuthRequestError) || error.status !== 0) {
            if (!(error instanceof AuthRequestError) || error.status !== 401) {
              console.warn("DevPad could not save to the cloud", error);
            }
          }
          break;
        }

        if (!response.ok) {
          blocked = true;
          if (response.status === 400 || response.status === 413 || response.status === 422) {
            await addIssue(await readApiError(response));
          }
          break;
        }

        let data: CloudStateResponse;
        try {
          data = (await response.json()) as CloudStateResponse;
        } catch {
          blocked = true;
          break;
        }
        const remote = normalizeCloudState(data.state);

        let applied = false;
        await exclusive(async () => {
          const st = state();
          // Remove only the entries included in this snapshot; edits made while
          // the request was in flight stay queued for the next round.
          st.outbox = st.outbox.filter((entry) => !sentIds.has(entry.mutationId));
          await persistOutbox();
          if (getEpoch() === epochAtStart && st.outbox.length === 0) {
            const staleIds = [...st.workspaces.keys()].filter((id) => !remote.workspaces[id]);
            st.projects = Object.values(remote.workspaces)
              .map((ws) => ws.project)
              .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
            st.inbox = remote.inbox;
            st.workspaces = new Map(Object.entries(remote.workspaces));
            st.tombstones = remote.tombstones;
            st.revision = data.revision;
            st.lastSyncedAt = new Date().toISOString();
            await Promise.all([
              persistProjects(),
              persistInbox(),
              persistTombstones(),
              persistRevision(),
              persistLastSyncedAt(),
              ...Object.keys(remote.workspaces).map((id) => persistWorkspace(id)),
              ...staleIds.map((id) => deleteWorkspaceRecord(id)),
            ]);
            applied = true;
          }
          refreshStatusFromState();
        });

        if (applied) {
          prefetchAndPrune(remote);
          notifySynced();
        }
        if (state().outbox.length === 0) break;
        // New edits arrived mid-request. Send a fresh snapshot; keeping the old
        // base revision makes the server merge anything we have not seen yet.
      }
    } finally {
      setStatus({ syncing: false });
      refreshStatusFromState();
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

let refreshPromise: Promise<void> | null = null;

async function pushLocalMerge(snapshot: CloudState, baseRevision: number, epochAtStart: number): Promise<void> {
  let response: Response;
  try {
    response = await authedFetch("/api/cloud/state", {
      method: "PUT",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ state: snapshot, base_revision: baseRevision }),
    });
  } catch {
    return;
  }
  if (!response.ok) return;
  let data: CloudStateResponse;
  try {
    data = (await response.json()) as CloudStateResponse;
  } catch {
    return;
  }
  if (getEpoch() !== epochAtStart || state().outbox.length > 0) return;
  await applyCloudResponse(data);
}

/**
 * Pull the signed-in user's cloud workspace into IndexedDB. Local data that
 * was created before an account existed (revision 0) is merged into the
 * account on the first sync instead of being discarded.
 */
export function refreshOnlineCache(): Promise<void> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    await ensureHydrated();
    if (!navigator.onLine) return;
    if (state().outbox.length > 0) {
      await flushOutbox();
      return;
    }
    const epochAtStart = getEpoch();
    const baseRevision = state().revision;

    let data: CloudStateResponse;
    try {
      const response = await authedFetch("/api/cloud/state", { headers: { Accept: "application/json" } });
      if (!response.ok) return;
      data = (await response.json()) as CloudStateResponse;
    } catch (error) {
      if (!(error instanceof AuthRequestError && error.status === 401)) {
        console.warn("DevPad could not check the cloud workspace", error);
      }
      return;
    }
    if (!navigator.onLine || getEpoch() !== epochAtStart || state().outbox.length > 0) return;

    const remote = normalizeCloudState(data.state);
    const local = buildCloudState();

    if (baseRevision === 0 && hasCloudData(local)) {
      await pushLocalMerge(local, 0, epochAtStart);
      return;
    }
    // A missing or reset cloud row must not wipe a populated device copy.
    if (data.revision < baseRevision && hasCloudData(local)) {
      await pushLocalMerge(local, 0, epochAtStart);
      return;
    }
    if (data.revision !== baseRevision) {
      await applyCloudResponse(data);
      return;
    }
    await exclusive(async () => {
      state().lastSyncedAt = new Date().toISOString();
      await persistLastSyncedAt();
      refreshStatusFromState();
    });
    prefetchAndPrune(remote);
  })()
    .catch((error: unknown) => {
      console.error("DevPad cloud refresh failed", error);
    })
    .finally(() => {
      refreshPromise = null;
    });
  return refreshPromise;
}

async function syncNow(): Promise<void> {
  if (!navigator.onLine) return;
  if (state().outbox.length > 0) await flushOutbox();
  else await refreshOnlineCache();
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
    void syncNow();
  });
  window.addEventListener("offline", () => setStatus({ online: false }));
  window.addEventListener("devpad:sync-now", () => {
    void syncNow();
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

  if (navigator.onLine) void syncNow();
}

export async function clearSyncIssues(): Promise<void> {
  await exclusive(async () => {
    const st = state();
    st.issues = [];
    await persistIssues();
    refreshStatusFromState();
  });
}

