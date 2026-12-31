import { Hono } from "hono";
import { MAX_UPLOAD_BYTES } from "../../shared/types";
import { getCloudWorkspace } from "../lib/cloud";
import { ApiError, isClientId, notFound } from "../lib/http";
import { supabaseServiceFetch } from "../lib/supabase";

type Authed = { Bindings: Env; Variables: { userId: string } };

const files = new Hono<Authed>();

const BUCKET = "devpad-files";
const MAX_UPLOAD_MB = Math.round(MAX_UPLOAD_BYTES / (1024 * 1024));

function objectPath(userId: string, id: string): string {
  return `${encodeURIComponent(userId)}/${encodeURIComponent(id)}`;
}

files.post("/files/:id", async (c) => {
  const id = c.req.param("id");
  if (!isClientId(id)) throw new ApiError(400, "Use a valid file id.");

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

  const bytes = new Uint8Array(await entry.arrayBuffer());
  const response = await supabaseServiceFetch(
    c.env,
    `/storage/v1/object/${BUCKET}/${objectPath(c.get("userId"), id)}`,
    {
      method: "POST",
      headers: {
        "Content-Type": entry.type || "application/octet-stream",
        "x-upsert": "true",
        "cache-control": "3600",
      },
      body: bytes,
    },
  );
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error("Supabase storage upload failed", response.status, detail.slice(0, 300));
    throw new ApiError(502, "Could not save the file to cloud storage. Try again.");
  }
  return c.json({ ok: true }, 201);
});

files.get("/resources/:id/file", async (c) => {
  const id = c.req.param("id");
  if (!isClientId(id)) throw notFound("File");
  const userId = c.get("userId");
  const cloud = await getCloudWorkspace(c.env, userId);
  let resource: { id: string; kind: string; title: string; mime_type: string; size_bytes: number } | null = null;
  for (const workspace of Object.values(cloud.state.workspaces)) {
    const found = workspace.resources?.find((entry) => entry.id === id);
    if (found) {
      resource = found;
      break;
    }
  }
  if (!resource || resource.kind !== "file") throw notFound("File");

  const response = await supabaseServiceFetch(
    c.env,
    `/storage/v1/object/${BUCKET}/${objectPath(userId, id)}`,
    { method: "GET" },
  );
  if (response.status === 404) throw notFound("File");
  if (!response.ok || !response.body) {
    console.error("Supabase storage download failed", response.status);
    throw new ApiError(502, "Could not load the file from cloud storage. Try again.");
  }

  const isImage = resource.mime_type.startsWith("image/");
  const isPdf = resource.mime_type === "application/pdf";
  const contentType = isImage || isPdf ? resource.mime_type : "text/plain; charset=utf-8";
  const download = c.req.query("download") === "1";
  const asciiName = resource.title.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "'");
  const encodedName = encodeURIComponent(resource.title).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);

  const headers = new Headers({
    "Content-Type": contentType,
    "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${asciiName}"; filename*=UTF-8''${encodedName}`,
    "Cache-Control": "private, max-age=3600",
    "X-Content-Type-Options": "nosniff",
  });
  const length = response.headers.get("content-length");
  if (length) headers.set("Content-Length", length);

  return new Response(response.body, { status: 200, headers });
});

export default files;
