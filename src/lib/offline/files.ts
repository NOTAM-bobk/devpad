// File bytes for offline use live in the Cache Storage bucket `devpad-files-v1`.
// The service worker reads the same bucket, and the page can read and write it
// directly. Resource contents never change after upload (only rename/delete),
// so a cached response stays valid until it is removed.

import { AuthRequestError, authedFetch } from "../auth/session";

const FILE_CACHE = "devpad-files-v1";

export function resourcePath(id: string): string {
  return `/api/resources/${id}/file`;
}

function absolute(path: string): string {
  return new URL(path, window.location.origin).toString();
}

export async function cacheResourceBlob(id: string, blob: Blob, mime: string): Promise<boolean> {
  if (typeof caches === "undefined") return false;
  try {
    const cache = await caches.open(FILE_CACHE);
    const response = new Response(blob, {
      headers: {
        "Content-Type": mime || "application/octet-stream",
        "X-DevPad-Cached": "1",
      },
    });
    await cache.put(new Request(absolute(resourcePath(id))), response);
    return true;
  } catch {
    return false;
  }
}

export async function getCachedResourceBlob(id: string): Promise<Blob | null> {
  if (typeof caches === "undefined") return null;
  try {
    const cache = await caches.open(FILE_CACHE);
    const match = await cache.match(new Request(absolute(resourcePath(id))), { ignoreVary: true });
    if (!match) return null;
    return await match.blob();
  } catch {
    return null;
  }
}

/** Read a file from the local cache, or fetch it once and keep a copy. */
export async function getResourceBlob(id: string): Promise<Blob> {
  const cached = await getCachedResourceBlob(id);
  if (cached) return cached;
  let response: Response;
  try {
    response = await authedFetch(resourcePath(id));
  } catch (caught) {
    if (caught instanceof AuthRequestError) {
      const error = new Error(caught.message) as Error & { status?: number };
      error.status = caught.status;
      throw error;
    }
    throw caught;
  }
  if (!response.ok) {
    let message = `Could not load the file (${response.status}).`;
    try {
      const data = (await response.json()) as { error?: { message?: string } };
      if (data?.error?.message) message = data.error.message;
    } catch {
      // keep the generic message
    }
    const error = new Error(message) as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  const blob = await response.blob();
  const type = response.headers.get("content-type") ?? blob.type ?? "application/octet-stream";
  await cacheResourceBlob(id, blob, type);
  return blob;
}

export async function removeCachedResource(id: string): Promise<void> {
  if (typeof caches === "undefined") return;
  try {
    const cache = await caches.open(FILE_CACHE);
    await cache.delete(new Request(absolute(resourcePath(id))));
  } catch {
    // cache cleanup is best-effort
  }
}

export async function hasCachedResource(id: string): Promise<boolean> {
  if (typeof caches === "undefined") return false;
  try {
    const cache = await caches.open(FILE_CACHE);
    return Boolean(await cache.match(new Request(absolute(resourcePath(id))), { ignoreVary: true }));
  } catch {
    return false;
  }
}

/**
 * Download file bytes ahead of time so a project is usable offline. Best effort:
 * failures and quota limits never block normal use.
 */
export async function prefetchResourceFiles(ids: string[], limit = 40): Promise<void> {
  if (!navigator.onLine || ids.length === 0) return;
  // Already-cached files are skipped, so more files are picked up on each
  // refresh cycle until every file in the workspace is available offline.
  let remaining = limit;
  const queue = [...new Set(ids)];
  const worker = async (): Promise<void> => {
    for (;;) {
      if (remaining <= 0) return;
      const id = queue.shift();
      if (!id) return;
      if (await hasCachedResource(id)) continue;
      remaining -= 1;
      try {
        const response = await authedFetch(resourcePath(id));
        if (!response.ok) continue;
        const blob = await response.blob();
        const type = response.headers.get("content-type") ?? blob.type ?? "application/octet-stream";
        await cacheResourceBlob(id, blob, type);
      } catch {
        // skip files that cannot be cached (offline, quota, or missing)
      }
    }
  };
  await Promise.all([worker(), worker()]);
}

/** Remove cached file bytes for resources that no longer exist on the server. */
export async function pruneCachedResources(validIds: Iterable<string>): Promise<void> {
  if (typeof caches === "undefined") return;
  const valid = new Set(validIds);
  try {
    const cache = await caches.open(FILE_CACHE);
    const keys = await cache.keys();
    await Promise.all(
      keys.map((key) => {
        const match = /^\/api\/resources\/([^/]+)\/file$/.exec(new URL(key.url).pathname);
        if (match && !valid.has(decodeURIComponent(match[1]))) return cache.delete(key);
        return undefined;
      }),
    );
  } catch {
    // cache cleanup is best-effort
  }
}

/** Save a Blob to the user's downloads using an object URL. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 15_000);
}

export async function downloadResourceFile(resource: { id: string; title: string }): Promise<void> {
  const blob = await getResourceBlob(resource.id);
  downloadBlob(blob, resource.title);
}

/** Approximate bytes stored for DevPad files, when the browser can report it. */
export async function cachedFileCount(): Promise<number> {
  if (typeof caches === "undefined") return 0;
  try {
    const cache = await caches.open(FILE_CACHE);
    const keys = await cache.keys();
    return keys.length;
  } catch {
    return 0;
  }
}

/**
 * Validate and normalize an uploaded file name and type the same way the Worker
 * does. Returns null when the type is not supported.
 */
const EXT_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  pdf: "application/pdf",
  md: "text/markdown",
  markdown: "text/markdown",
  txt: "text/plain",
  csv: "text/csv",
  json: "application/json",
  yaml: "text/yaml",
  yml: "text/yaml",
  toml: "text/plain",
  ini: "text/plain",
  xml: "text/plain",
  html: "text/plain",
  htm: "text/plain",
  css: "text/plain",
  scss: "text/plain",
  js: "text/plain",
  mjs: "text/plain",
  cjs: "text/plain",
  jsx: "text/plain",
  ts: "text/plain",
  tsx: "text/plain",
  py: "text/plain",
  rb: "text/plain",
  go: "text/plain",
  rs: "text/plain",
  java: "text/plain",
  kt: "text/plain",
  c: "text/plain",
  h: "text/plain",
  cpp: "text/plain",
  hpp: "text/plain",
  cs: "text/plain",
  php: "text/plain",
  sh: "text/plain",
  bash: "text/plain",
  zsh: "text/plain",
  sql: "text/plain",
  graphql: "text/plain",
  gql: "text/plain",
  vue: "text/plain",
  svelte: "text/plain",
  astro: "text/plain",
  gitignore: "text/plain",
  editorconfig: "text/plain",
  log: "text/plain",
};

export function cleanLocalFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "file";
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return cleaned.slice(0, 180) || "file";
}

export function resolveLocalFileType(fileName: string, declaredType: string): string | null {
  const dot = fileName.lastIndexOf(".");
  const ext = dot >= 0 ? fileName.slice(dot + 1).toLowerCase() : "";
  if (ext && EXT_TYPES[ext]) return EXT_TYPES[ext];
  if (declaredType.startsWith("text/")) return "text/plain";
  return null;
}
