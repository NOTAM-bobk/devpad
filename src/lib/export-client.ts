// Exports are built from the on-device workspace copy, so they work offline and
// always match what the user sees. The same shared builders power the Worker API.

import { buildBrief, buildJsonExport, buildMarkdownFiles } from "../../shared/export";
import type { Workspace } from "../../shared/types";
import { api } from "./api";
import { downloadBlob } from "./offline/files";

async function loadWorkspace(projectId: string): Promise<Workspace> {
  return api.get<Workspace>(`/api/projects/${projectId}`);
}

function baseName(ws: Workspace): string {
  const stamp = new Date().toISOString().slice(0, 10);
  return `devpad-${ws.project.slug}-${stamp}`;
}

export async function getProjectBrief(projectId: string): Promise<string> {
  const ws = await loadWorkspace(projectId);
  return buildBrief(ws);
}

export async function downloadProjectExport(projectId: string, format: "json" | "zip"): Promise<void> {
  const ws = await loadWorkspace(projectId);
  const name = baseName(ws);
  if (format === "json") {
    const payload = JSON.stringify(buildJsonExport(ws), null, 2);
    downloadBlob(new Blob([payload], { type: "application/json;charset=utf-8" }), `${name}.json`);
    return;
  }
  const { strToU8, zipSync } = await import("fflate");
  const files = buildMarkdownFiles(ws);
  const entries: Record<string, Uint8Array> = {};
  for (const [fileName, content] of Object.entries(files)) entries[fileName] = strToU8(content);
  const zipped = zipSync(entries, { level: 6 });
  const body = zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength) as ArrayBuffer;
  downloadBlob(new Blob([body], { type: "application/zip" }), `${name}.zip`);
}
