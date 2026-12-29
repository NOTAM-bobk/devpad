import { Hono } from "hono";
import { zipSync, strToU8 } from "fflate";
import { ApiError, notFound } from "../lib/http";
import { buildBrief, buildJsonExport, buildMarkdownFiles } from "../../shared/export";
import { getWorkspace } from "../lib/workspace";

const exporter = new Hono<{ Bindings: Env }>();

exporter.get("/projects/:id/export", async (c) => {
  const workspace = await getWorkspace(c.env.DB, c.req.param("id"));
  if (!workspace) throw notFound("Project");

  const format = c.req.query("format") ?? "json";
  const stamp = new Date().toISOString().slice(0, 10);
  const baseName = `devpad-${workspace.project.slug}-${stamp}`;

  if (format === "brief") {
    return c.body(buildBrief(workspace), 200, {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "no-store",
    });
  }

  if (format === "json") {
    const payload = JSON.stringify(buildJsonExport(workspace), null, 2);
    return c.body(payload, 200, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${baseName}.json"`,
      "Cache-Control": "no-store",
    });
  }

  if (format === "zip" || format === "markdown" || format === "md") {
    const files = buildMarkdownFiles(workspace);
    const entries: Record<string, Uint8Array> = {};
    for (const [name, content] of Object.entries(files)) entries[name] = strToU8(content);
    const zipped = zipSync(entries, { level: 6 });
    const body = zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength) as ArrayBuffer;
    return new Response(body, {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${baseName}.zip"`,
        "Cache-Control": "no-store",
      },
    });
  }

  throw new ApiError(400, "Unknown export format. Use json, zip, or brief.");
});

export default exporter;
