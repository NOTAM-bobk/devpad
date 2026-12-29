import { Hono } from "hono";
import { z } from "zod";
import { MAX_UPLOAD_BYTES } from "../../shared/types";
import { one, run, touchProject } from "../lib/db";
import { ApiError, notFound, parseJson } from "../lib/http";
import { mapResource, type ResourceRow } from "../lib/mappers";
import { cleanFileName, isHttpUrl, newId, nowIso } from "../lib/util";
import { getProject } from "../lib/workspace";

const resources = new Hono<{ Bindings: Env }>();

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

const MAX_UPLOAD_MB = Math.round(MAX_UPLOAD_BYTES / (1024 * 1024));

function resolveFileType(fileName: string, declaredType: string): string | null {
  const dot = fileName.lastIndexOf(".");
  const ext = dot >= 0 ? fileName.slice(dot + 1).toLowerCase() : "";
  if (ext && EXT_TYPES[ext]) return EXT_TYPES[ext];
  if (declaredType.startsWith("text/")) return "text/plain";
  return null;
}

const linkSchema = z.object({
  title: z.string().trim().max(160, "Keep the title under 160 characters.").optional(),
  url: z.string().trim().min(1, "Paste a link to save.").max(2000, "That link is too long."),
});

const updateSchema = z.object({
  title: z.string().trim().min(1, "Give this resource a title.").max(160, "Keep the title under 160 characters.").optional(),
  url: z.string().trim().min(1, "Paste a link.").max(2000, "That link is too long.").optional(),
});

async function getResource(db: D1Database, id: string): Promise<ResourceRow | null> {
  return one<ResourceRow>(db, "SELECT * FROM resources WHERE id = ?", id);
}

resources.post("/projects/:projectId/resources/upload", async (c) => {
  const db = c.env.DB;
  const projectId = c.req.param("projectId");
  if (!(await getProject(db, projectId))) throw notFound("Project");
  if (!c.env.FILES) throw new ApiError(503, "File storage is not configured for this deployment.");

  let form: FormData;
  try {
    form = await c.req.raw.formData();
  } catch {
    throw new ApiError(400, "Send the file as multipart/form-data.");
  }
  const entry = form.get("file");
  if (!(entry instanceof File)) throw new ApiError(400, "Choose a file to upload.");
  if (entry.size === 0) throw new ApiError(400, "That file is empty.");
  if (entry.size > MAX_UPLOAD_BYTES) throw new ApiError(413, `Files are limited to ${MAX_UPLOAD_MB} MB.`);

  const title = cleanFileName(entry.name || "file");
  const mime = resolveFileType(title, entry.type || "");
  if (!mime) {
    throw new ApiError(415, "Unsupported file type. Upload an image, PDF, text, or code file.");
  }

  const id = newId();
  const key = `${projectId}/${id}`;
  const bytes = await entry.arrayBuffer();
  await c.env.FILES.put(key, bytes, { httpMetadata: { contentType: mime } });

  const timestamp = nowIso();
  await run(
    db,
    `INSERT INTO resources (id, project_id, kind, title, url_or_path, mime_type, size_bytes, created_at)
     VALUES (?, ?, 'file', ?, ?, ?, ?, ?)`,
    id,
    projectId,
    title,
    key,
    mime,
    bytes.byteLength,
    timestamp,
  );
  await touchProject(db, projectId, timestamp);
  const row = await getResource(db, id);
  return c.json({ resource: row ? mapResource(row) : null }, 201);
});

resources.post("/projects/:projectId/resources/link", async (c) => {
  const db = c.env.DB;
  const projectId = c.req.param("projectId");
  if (!(await getProject(db, projectId))) throw notFound("Project");
  const body = await parseJson(c.req.raw, linkSchema);
  if (!isHttpUrl(body.url)) throw new ApiError(400, "Links must start with http:// or https://.");
  const parsed = new URL(body.url);
  const title = body.title && body.title.length > 0 ? body.title : parsed.hostname.replace(/^www\./, "");

  const id = newId();
  const timestamp = nowIso();
  await run(
    db,
    `INSERT INTO resources (id, project_id, kind, title, url_or_path, mime_type, size_bytes, created_at)
     VALUES (?, ?, 'link', ?, ?, '', 0, ?)`,
    id,
    projectId,
    title,
    parsed.toString(),
    timestamp,
  );
  await touchProject(db, projectId, timestamp);
  const row = await getResource(db, id);
  return c.json({ resource: row ? mapResource(row) : null }, 201);
});

resources.patch("/resources/:id", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const existing = await getResource(db, id);
  if (!existing) throw notFound("Resource");
  const body = await parseJson(c.req.raw, updateSchema);

  const sets: string[] = [];
  const values: unknown[] = [];
  if (body.title !== undefined) {
    sets.push("title = ?");
    values.push(body.title);
  }
  if (body.url !== undefined) {
    if (existing.kind !== "link") throw new ApiError(400, "Only links have editable URLs.");
    if (!isHttpUrl(body.url)) throw new ApiError(400, "Links must start with http:// or https://.");
    sets.push("url_or_path = ?");
    values.push(new URL(body.url).toString());
  }
  if (sets.length > 0) {
    await run(db, `UPDATE resources SET ${sets.join(", ")} WHERE id = ?`, ...values, id);
    await touchProject(db, existing.project_id, nowIso());
  }
  const row = await getResource(db, id);
  return c.json({ resource: row ? mapResource(row) : null });
});

resources.delete("/resources/:id", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const existing = await getResource(db, id);
  if (!existing) throw notFound("Resource");

  await run(db, "DELETE FROM resources WHERE id = ?", id);
  if (existing.kind === "file" && c.env.FILES) {
    try {
      await c.env.FILES.delete(existing.url_or_path);
    } catch (error) {
      console.error(JSON.stringify({ message: "R2 delete failed", resourceId: id, error: String(error) }));
    }
  }
  await touchProject(db, existing.project_id, nowIso());
  return c.json({ ok: true });
});

resources.get("/resources/:id/file", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const row = await getResource(db, id);
  if (!row || row.kind !== "file") throw notFound("File");
  if (!c.env.FILES) throw new ApiError(503, "File storage is not configured for this deployment.");

  const object = await c.env.FILES.get(row.url_or_path);
  if (!object) throw notFound("File");

  const isImage = row.mime_type.startsWith("image/");
  const isPdf = row.mime_type === "application/pdf";
  const contentType = isImage || isPdf ? row.mime_type : "text/plain; charset=utf-8";
  const download = c.req.query("download") === "1";
  const asciiName = row.title.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "'");
  const encodedName = encodeURIComponent(row.title).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);

  const headers = new Headers({
    "Content-Type": contentType,
    "Content-Length": String(object.size),
    "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${asciiName}"; filename*=UTF-8''${encodedName}`,
    "Cache-Control": "private, max-age=3600",
    "X-Content-Type-Options": "nosniff",
  });

  return new Response(object.body, { headers });
});

export default resources;
