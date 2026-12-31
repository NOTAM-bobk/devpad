// Local-first state for DevPad. Data lives in memory and is written through to
// IndexedDB so it survives reloads, closed tabs, and offline launches.

import type { CloudTombstones } from "../../../shared/cloud";
import type { InboxItem, ProjectSummary, Workspace } from "../../../shared/types";

export type OutboxMethod = "POST" | "PATCH" | "PUT" | "DELETE";

export interface UploadPayload {
  resourceId: string;
  projectId: string;
  filename: string;
  mime: string;
  blob: Blob;
}

export interface OutboxEntry {
  mutationId: string;
  method: OutboxMethod;
  path: string;
  body?: unknown;
  upload?: UploadPayload;
  createdAt: string;
}

export interface OfflineStatus {
  online: boolean;
  pending: number;
  syncing: boolean;
  lastSyncedAt: string | null;
  issues: string[];
  hydrated: boolean;
  storedProjects: number;
}

const DB_NAME = "devpad-offline";
const DB_VERSION = 1;
const KV_STORE = "kv";
const FILE_CACHE = "devpad-files-v1";

const emptyTombstones = (): CloudTombstones => ({ projects: {}, inbox: {} });

interface MemoryState {
  hydrated: boolean;
  projects: ProjectSummary[];
  inbox: InboxItem[];
  workspaces: Map<string, Workspace>;
  outbox: OutboxEntry[];
  issues: string[];
  lastSyncedAt: string | null;
  revision: number;
  tombstones: CloudTombstones;
}

const mem: MemoryState = {
  hydrated: false,
  projects: [],
  inbox: [],
  workspaces: new Map(),
  outbox: [],
  issues: [],
  lastSyncedAt: null,
  revision: 0,
  tombstones: emptyTombstones(),
};

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(KV_STORE)) db.createObjectStore(KV_STORE, { keyPath: "key" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
  return dbPromise;
}

function idbGetAll<T>(db: IDBDatabase, store: string): Promise<T[]> {
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(store, "readonly");
      const request = tx.objectStore(store).getAll();
      request.onsuccess = () => resolve((request.result ?? []) as T[]);
      request.onerror = () => reject(request.error ?? new Error("Could not read local data."));
    } catch (error) {
      reject(error);
    }
  });
}

async function idbSet(key: string, value: unknown): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve, reject) => {
    try {
      const tx = db.transaction(KV_STORE, "readwrite");
      tx.objectStore(KV_STORE).put({ key, value });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Could not save local data."));
      tx.onabort = () => reject(tx.error ?? new Error("Could not save local data."));
    } catch (error) {
      reject(error);
    }
  });
}

async function idbDelete(key: string): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve, reject) => {
    try {
      const tx = db.transaction(KV_STORE, "readwrite");
      tx.objectStore(KV_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Could not update local data."));
    } catch (error) {
      reject(error);
    }
  });
}

/* --------------------------------- Hydration -------------------------------- */

let hydratePromise: Promise<void> | null = null;

async function hydrate(): Promise<void> {
  try {
    const db = await openDb();
    if (db) {
      const rows = await idbGetAll<{ key: string; value: unknown }>(db, KV_STORE);
      for (const row of rows) {
        if (row.key === "projects" && Array.isArray(row.value)) mem.projects = row.value as ProjectSummary[];
        else if (row.key === "inbox" && Array.isArray(row.value)) mem.inbox = row.value as InboxItem[];
        else if (row.key === "outbox" && Array.isArray(row.value)) mem.outbox = row.value as OutboxEntry[];
        else if (row.key === "issues" && Array.isArray(row.value)) mem.issues = (row.value as unknown[]).filter((v): v is string => typeof v === "string");
        else if (row.key === "lastSyncedAt" && typeof row.value === "string") mem.lastSyncedAt = row.value;
        else if (row.key === "revision" && typeof row.value === "number") mem.revision = row.value;
        else if (row.key === "tombstones" && row.value && typeof row.value === "object") {
          const raw = row.value as Partial<CloudTombstones>;
          const clean = (value: unknown): Record<string, string> => {
            const out: Record<string, string> = {};
            if (value && typeof value === "object" && !Array.isArray(value)) {
              for (const [id, at] of Object.entries(value as Record<string, unknown>)) {
                if (typeof at === "string") out[id] = at;
              }
            }
            return out;
          };
          mem.tombstones = { projects: clean(raw.projects), inbox: clean(raw.inbox) };
        } else if (row.key.startsWith("workspace:") && row.value && typeof row.value === "object") {
          const ws = row.value as Workspace;
          if (ws.project?.id) mem.workspaces.set(ws.project.id, ws);
        }
      }
    }
  } catch (error) {
    console.warn("DevPad could not read its offline store.", error);
  }
  mem.hydrated = true;
  refreshStatusFromState();
}

export function ensureHydrated(): Promise<void> {
  if (mem.hydrated) return Promise.resolve();
  if (!hydratePromise) hydratePromise = hydrate();
  return hydratePromise;
}

/* ------------------------------- Serialization ------------------------------ */

let chain: Promise<unknown> = Promise.resolve();

/** Run a local read or write after hydration, one at a time. */
export function exclusive<T>(task: () => Promise<T> | T): Promise<T> {
  const run = chain.then(async () => {
    await ensureHydrated();
    return task();
  });
  chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export function state(): MemoryState {
  return mem;
}

/* --------------------------------- Persisting -------------------------------- */
export async function persistProjects(): Promise<void> {
  await idbSet("projects", mem.projects);
}

export async function persistInbox(): Promise<void> {
  await idbSet("inbox", mem.inbox);
}

export async function persistOutbox(): Promise<void> {
  await idbSet("outbox", mem.outbox);
}

export async function persistIssues(): Promise<void> {
  await idbSet("issues", mem.issues);
}

export async function persistLastSyncedAt(): Promise<void> {
  await idbSet("lastSyncedAt", mem.lastSyncedAt);
}

export async function persistRevision(): Promise<void> {
  await idbSet("revision", mem.revision);
}

export async function persistTombstones(): Promise<void> {
  await idbSet("tombstones", mem.tombstones);
}

export async function persistWorkspace(id: string): Promise<void> {
  const ws = mem.workspaces.get(id);
  if (ws) await idbSet(`workspace:${id}`, ws);
}

export async function deleteWorkspaceRecord(id: string): Promise<void> {
  await idbDelete(`workspace:${id}`);
}

/* ---------------------------------- Wipe ------------------------------------ */

/** Remove every local project, queued change, and cached file from this device. */
export async function wipeLocalData(): Promise<void> {
  mem.projects = [];
  mem.inbox = [];
  mem.workspaces = new Map();
  mem.outbox = [];
  mem.issues = [];
  mem.lastSyncedAt = null;
  mem.revision = 0;
  mem.tombstones = emptyTombstones();
  mem.hydrated = false;

  if (dbPromise) {
    const db = await dbPromise.catch(() => null);
    db?.close();
    dbPromise = null;
  }
  hydratePromise = null;
  chain = Promise.resolve();
  mutationEpoch += 1;

  if (typeof indexedDB !== "undefined") {
    await new Promise<void>((resolve) => {
      try {
        const request = indexedDB.deleteDatabase(DB_NAME);
        request.onsuccess = () => resolve();
        request.onerror = () => resolve();
        request.onblocked = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  if (typeof caches !== "undefined") {
    try {
      await caches.delete(FILE_CACHE);
    } catch {
      // best effort
    }
  }
  refreshStatusFromState();
}

/* ---------------------------------- Epoch ----------------------------------- */

let mutationEpoch = 0;

export function getEpoch(): number {
  return mutationEpoch;
}

export function bumpEpoch(): void {
  mutationEpoch += 1;
}

/* ---------------------------------- Status ---------------------------------- */

let status: OfflineStatus = {
  online: typeof navigator === "undefined" ? true : navigator.onLine,
  pending: 0,
  syncing: false,
  lastSyncedAt: null,
  issues: [],
  hydrated: false,
  storedProjects: 0,
};

const statusListeners = new Set<() => void>();

export function getStatus(): OfflineStatus {
  return status;
}

export function setStatus(patch: Partial<OfflineStatus>): void {
  let changed = false;
  for (const key of Object.keys(patch) as Array<keyof OfflineStatus>) {
    if (!Object.is(status[key], patch[key])) {
      changed = true;
      break;
    }
  }
  if (!changed) return;
  status = { ...status, ...patch };
  for (const listener of statusListeners) listener();
}

export function subscribeStatus(listener: () => void): () => void {
  statusListeners.add(listener);
  return () => statusListeners.delete(listener);
}

export function refreshStatusFromState(): void {
  setStatus({
    pending: mem.outbox.length,
    lastSyncedAt: mem.lastSyncedAt,
    issues: mem.issues.slice(-5),
    hydrated: mem.hydrated,
    storedProjects: mem.projects.length,
  });
}

export function statusForPatch(patch: Partial<OfflineStatus>): void {
  setStatus(patch);
}

export function notifySynced(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("devpad:synced"));
}

/** Test hook: clear in-memory state (IndexedDB is not touched). */
export function resetMemoryForTests(): void {
  mem.hydrated = false;
  mem.projects = [];
  mem.inbox = [];
  mem.workspaces = new Map();
  mem.outbox = [];
  mem.issues = [];
  mem.lastSyncedAt = null;
  mem.revision = 0;
  mem.tombstones = emptyTombstones();
  hydratePromise = null;
  dbPromise = null;
  chain = Promise.resolve();
  mutationEpoch = 0;
}
