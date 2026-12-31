// Cloud workspace persistence: one JSONB document per user in Supabase
// Postgres. Saves use compare-and-swap on `revision`; when two devices write
// from the same base revision, the newer document is merged instead of
// overwriting unrelated projects.

import {
  cloudFileIds,
  emptyCloudState,
  MAX_CLOUD_STATE_BYTES,
  mergeCloudStates,
  normalizeCloudState,
  type CloudState,
} from "../../shared/cloud";
import { ApiError } from "./http";
import { supabaseServiceFetch } from "./supabase";

interface WorkspaceRow {
  user_id?: string;
  state: unknown;
  revision: number;
  updated_at: string | null;
}

export interface CloudWorkspace {
  state: CloudState;
  revision: number;
  updated_at: string | null;
}

export interface SaveResult extends CloudWorkspace {
  merged: boolean;
}

async function parseRows(response: Response): Promise<WorkspaceRow[]> {
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    console.error("Supabase workspace request failed", response.status, text.slice(0, 300));
    throw new ApiError(502, "Cloud storage did not answer. Try again in a moment.");
  }
  const data = (await response.json().catch(() => [])) as unknown;
  if (Array.isArray(data)) return data as WorkspaceRow[];
  return data && typeof data === "object" ? [data as WorkspaceRow] : [];
}

async function readRow(env: Env, userId: string): Promise<WorkspaceRow | null> {
  const response = await supabaseServiceFetch(
    env,
    `/rest/v1/user_workspaces?user_id=eq.${encodeURIComponent(userId)}&select=user_id,state,revision,updated_at`,
    { method: "GET" },
  );
  const rows = await parseRows(response);
  return rows[0] ?? null;
}

function toWorkspace(row: WorkspaceRow | null): CloudWorkspace {
  if (!row) return { state: emptyCloudState(), revision: 0, updated_at: null };
  return {
    state: normalizeCloudState(row.state),
    revision: Number(row.revision ?? 0),
    updated_at: row.updated_at ?? null,
  };
}

export async function getCloudWorkspace(env: Env, userId: string): Promise<CloudWorkspace> {
  return toWorkspace(await readRow(env, userId));
}

async function removeUnusedFiles(env: Env, userId: string, previous: CloudState, next: CloudState): Promise<void> {
  const before = cloudFileIds(previous);
  const after = cloudFileIds(next);
  const removed = [...before].filter((id) => !after.has(id));
  if (removed.length === 0) return;
  try {
    const response = await supabaseServiceFetch(env, "/storage/v1/object/devpad-files", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prefixes: removed.map((id) => `${userId}/${id}`) }),
    });
    if (!response.ok) {
      console.warn("Could not clean up removed files", response.status);
    }
  } catch (error) {
    console.warn("Could not clean up removed files", error instanceof Error ? error.message : String(error));
  }
}

export async function saveCloudWorkspace(
  env: Env,
  userId: string,
  rawState: unknown,
  baseRevision: number,
): Promise<SaveResult> {
  const incoming = normalizeCloudState(rawState);
  if (!Number.isInteger(baseRevision) || baseRevision < 0) {
    throw new ApiError(400, "Invalid input. base_revision: Use a non-negative whole number.");
  }

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const current = await readRow(env, userId);
    const now = new Date().toISOString();

    if (!current) {
      const response = await supabaseServiceFetch(env, "/rest/v1/user_workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json", Prefer: "return=representation" },
        body: JSON.stringify({ user_id: userId, state: incoming, revision: 1, updated_at: now }),
      });
      if (response.status === 409) continue;
      const rows = await parseRows(response);
      if (rows[0]) {
        return {
          state: normalizeCloudState(rows[0].state),
          revision: Number(rows[0].revision ?? 1),
          updated_at: rows[0].updated_at ?? now,
          merged: false,
        };
      }
      continue;
    }

    const currentRevision = Number(current.revision ?? 0);
    const currentState = normalizeCloudState(current.state);
    const conflict = currentRevision !== baseRevision;
    const nextState = conflict ? mergeCloudStates(currentState, incoming) : incoming;
    const nextRevision = currentRevision + 1;

    const response = await supabaseServiceFetch(
      env,
      `/rest/v1/user_workspaces?user_id=eq.${encodeURIComponent(userId)}&revision=eq.${currentRevision}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Prefer: "return=representation" },
        body: JSON.stringify({ state: nextState, revision: nextRevision, updated_at: now }),
      },
    );
    const rows = await parseRows(response);
    const saved = rows[0];
    if (!saved) continue;

    const savedState = normalizeCloudState(saved.state);
    await removeUnusedFiles(env, userId, currentState, savedState);
    return {
      state: savedState,
      revision: Number(saved.revision ?? nextRevision),
      updated_at: saved.updated_at ?? now,
      merged: conflict,
    };
  }

  throw new ApiError(409, "Another device is saving at the same time. Try syncing again.");
}

export function assertStateSize(state: unknown): void {
  let size = 0;
  try {
    size = JSON.stringify(state).length;
  } catch {
    throw new ApiError(400, "Workspace data is not valid JSON.");
  }
  if (size > MAX_CLOUD_STATE_BYTES) {
    throw new ApiError(413, "This workspace is larger than 8 MB and cannot sync. Remove large text or files and try again.");
  }
}
