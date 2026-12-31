// Shared shape of the per-user cloud workspace document. The whole workspace
// is stored as one JSONB row in Supabase so every feature (projects, prompts,
// cards, checklists, notes, links, tombstones) syncs together.

import type { InboxItem, ProjectSummary, Workspace } from "./types";

export const MAX_CLOUD_STATE_BYTES = 8 * 1024 * 1024;
export const MAX_CLOUD_PROJECTS = 500;
export const MAX_CLOUD_INBOX_ITEMS = 2000;

export interface CloudTombstones {
  projects: Record<string, string>;
  inbox: Record<string, string>;
}

export interface CloudState {
  projects: ProjectSummary[];
  inbox: InboxItem[];
  workspaces: Record<string, Workspace>;
  tombstones: CloudTombstones;
}

export interface CloudStateResponse {
  state: CloudState;
  revision: number;
  updated_at: string | null;
  merged?: boolean;
}

export function emptyCloudState(): CloudState {
  return {
    projects: [],
    inbox: [],
    workspaces: {},
    tombstones: { projects: {}, inbox: {} },
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function readTombstones(value: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isRecord(value)) return out;
  let count = 0;
  for (const [id, at] of Object.entries(value)) {
    if (count >= 2000) break;
    if (typeof id !== "string" || id.length === 0 || typeof at !== "string" || Number.isNaN(Date.parse(at))) continue;
    out[id] = at;
    count += 1;
  }
  return out;
}

/** Coerce untrusted JSON into a safe cloud state. Drops entries that cannot be opened. */
export function normalizeCloudState(input: unknown): CloudState {
  const base = emptyCloudState();
  if (!isRecord(input)) return base;

  const workspaces: Record<string, Workspace> = {};
  if (isRecord(input.workspaces)) {
    for (const [id, value] of Object.entries(input.workspaces)) {
      if (Object.keys(workspaces).length >= MAX_CLOUD_PROJECTS) break;
      if (!isRecord(value) || !isRecord(value.project)) continue;
      if (typeof value.project.id !== "string" || value.project.id !== id) continue;
      workspaces[id] = value as unknown as Workspace;
    }
  }

  const projects = Object.values(workspaces).map((workspace) => workspace.project);
  const inbox: InboxItem[] = [];
  if (Array.isArray(input.inbox)) {
    for (const item of input.inbox) {
      if (inbox.length >= MAX_CLOUD_INBOX_ITEMS) break;
      if (!isRecord(item) || typeof item.id !== "string" || typeof item.content !== "string") continue;
      inbox.push(item as unknown as InboxItem);
    }
  }

  const tombstones = isRecord(input.tombstones)
    ? {
        projects: readTombstones(input.tombstones.projects),
        inbox: readTombstones(input.tombstones.inbox),
      }
    : { projects: {}, inbox: {} };

  return { projects, inbox, workspaces, tombstones };
}

/** Return a problem description when the payload does not look like cloud state. */
export function cloudStateShapeError(input: unknown): string | null {
  if (!isRecord(input)) return "Workspace data must be an object.";
  if (!isRecord(input.workspaces)) return "Workspace data must include a workspaces map.";
  if (input.projects !== undefined && !Array.isArray(input.projects)) return "projects must be an array.";
  if (input.inbox !== undefined && !Array.isArray(input.inbox)) return "inbox must be an array.";
  if (input.tombstones !== undefined && !isRecord(input.tombstones)) return "tombstones must be an object.";
  return null;
}

function newerTimestamp(a: string | undefined, b: string | undefined): string | undefined {
  if (!a) return b;
  if (!b) return a;
  return b > a ? b : a;
}

function mergeTombstones(a: Record<string, string>, b: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = { ...a };
  for (const [id, at] of Object.entries(b)) out[id] = newerTimestamp(out[id], at) ?? at;
  return out;
}

/**
 * Merge two workspace copies. Projects and workspaces are last-write-wins by
 * their own updated_at, and deletions win only when the tombstone is newer
 * than the surviving edit. Different projects edited on two devices both stay.
 */
export function mergeCloudStates(currentInput: unknown, incomingInput: unknown): CloudState {
  const current = normalizeCloudState(currentInput);
  const incoming = normalizeCloudState(incomingInput);
  const projectTombstones = mergeTombstones(current.tombstones.projects, incoming.tombstones.projects);
  const inboxTombstones = mergeTombstones(current.tombstones.inbox, incoming.tombstones.inbox);

  const workspaces: Record<string, Workspace> = {};
  const ids = new Set([...Object.keys(current.workspaces), ...Object.keys(incoming.workspaces)]);
  for (const id of ids) {
    const a = current.workspaces[id];
    const b = incoming.workspaces[id];
    let chosen: Workspace | undefined;
    if (a && b) {
      const aUpdated = a.project.updated_at ?? "";
      const bUpdated = b.project.updated_at ?? "";
      chosen = bUpdated > aUpdated ? b : a;
    } else {
      chosen = a ?? b;
    }
    if (!chosen) continue;
    const deletedAt = projectTombstones[id];
    if (deletedAt && deletedAt >= (chosen.project.updated_at ?? "")) continue;
    workspaces[id] = chosen;
  }

  const inboxById = new Map<string, InboxItem>();
  for (const item of [...current.inbox, ...incoming.inbox]) {
    const existing = inboxById.get(item.id);
    if (!existing || item.created_at > existing.created_at) inboxById.set(item.id, item);
  }
  const inbox = [...inboxById.values()]
    .filter((item) => {
      const deletedAt = inboxTombstones[item.id];
      return !deletedAt || deletedAt < item.created_at;
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  return {
    projects: Object.values(workspaces).map((workspace) => workspace.project),
    inbox,
    workspaces,
    tombstones: { projects: projectTombstones, inbox: inboxTombstones },
  };
}

export function hasCloudData(state: CloudState): boolean {
  return Object.keys(state.workspaces).length > 0 || state.inbox.length > 0;
}

export function cloudFileIds(state: CloudState): Set<string> {
  const ids = new Set<string>();
  for (const workspace of Object.values(state.workspaces)) {
    for (const resource of workspace.resources ?? []) {
      if (resource.kind === "file") ids.add(resource.id);
    }
  }
  return ids;
}

/** Validate the byte size of a serialized state before storing it. */
export function cloudStateTooLarge(state: unknown): boolean {
  try {
    return JSON.stringify(state).length > MAX_CLOUD_STATE_BYTES;
  } catch {
    return true;
  }
}
