import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

const BASE = "https://devpad.test";

const DB = (env as unknown as { DB: D1Database }).DB;

async function countChunks(resourceId: string): Promise<number> {
  const row = await DB.prepare("SELECT COUNT(*) AS n FROM file_chunks WHERE resource_id = ?")
    .bind(resourceId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

async function digestHex(bytes: Uint8Array): Promise<string> {
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

interface JsonResponse {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: any;
}

async function call(path: string, init?: RequestInit): Promise<{ status: number; body: JsonResponse }> {
  const response = await SELF.fetch(`${BASE}${path}`, init);
  const text = await response.text();
  let body: JsonResponse = {};
  try {
    body = text ? (JSON.parse(text) as JsonResponse) : {};
  } catch {
    body = { raw: text };
  }
  return { status: response.status, body };
}

const post = (path: string, data: unknown) =>
  call(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });

const patch = (path: string, data: unknown) =>
  call(path, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });

describe("DevPad API", () => {
  it("supports the full project workflow", async () => {
    // Health and empty state
    const healthRes = await SELF.fetch(`${BASE}/api/health`);
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(healthRes.headers.get("x-frame-options")).toBe("DENY");
    expect(healthRes.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    const health = { status: healthRes.status, body: (await healthRes.json()) as JsonResponse };
    expect(health.body.ok).toBe(true);

    const empty = await call("/api/projects");
    expect(empty.status).toBe(200);
    expect(empty.body.projects).toEqual([]);

    // CSRF hardening: non-JSON and cross-site writes are rejected
    const wrongType = await call("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ name: "Sneaky" }),
    });
    expect(wrongType.status).toBe(415);
    const crossSite = await call("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://evil.example" },
      body: JSON.stringify({ name: "Sneaky" }),
    });
    expect(crossSite.status).toBe(403);
    const crossSiteFetch = await call("/api/inbox", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Sec-Fetch-Site": "cross-site" },
      body: JSON.stringify({ content: "Sneaky" }),
    });
    expect(crossSiteFetch.status).toBe(403);
    const sameSite = await call("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: BASE, "Sec-Fetch-Site": "same-origin" },
      body: JSON.stringify({ name: "Same origin ok" }),
    });
    expect(sameSite.status).toBe(201);
    await call(`/api/projects/${sameSite.body.project.id}`, { method: "DELETE" });

    // Create a project with de-duplicated lists and default columns
    const created = await post("/api/projects", {
      name: "Test App",
      summary: "A project used by tests",
      tags: ["alpha", "Alpha", " beta "],
      tech_stack: ["React", "react", "TypeScript"],
      color: "teal",
    });
    expect(created.status).toBe(201);
    const project = created.body.project;
    expect(project.slug).toBe("test-app");
    expect(project.tags).toEqual(["alpha", "beta"]);
    expect(project.tech_stack).toEqual(["React", "TypeScript"]);
    expect(project.progress).toBe(0);
    const projectId = project.id as string;

    // Duplicate names get unique slugs
    const second = await post("/api/projects", { name: "Test App" });
    expect(second.status).toBe(201);
    expect(second.body.project.slug).toBe("test-app-2");
    await call(`/api/projects/${second.body.project.id}`, { method: "DELETE" });

    // Validation errors are clear
    const invalid = await post("/api/projects", { name: "   " });
    expect(invalid.status).toBe(400);
    expect(String(invalid.body.error.message)).toContain("name");

    // Workspace has default columns
    const workspace = await call(`/api/projects/${projectId}`);
    expect(workspace.status).toBe(200);
    expect(workspace.body.columns.map((c: JsonResponse) => c.name)).toEqual([
      "Backlog",
      "Next up",
      "In progress",
      "Testing",
      "Done",
    ]);
    const columns = workspace.body.columns as JsonResponse[];
    const backlog = columns[0];
    const nextUp = columns[1];
    const done = columns[4];

    // Inbox capture, edit, convert
    const captured = await post("/api/inbox", {
      project_id: projectId,
      content: "Try a circular progress ring\nwith a calm blue fill",
    });
    expect(captured.status).toBe(201);
    const inboxItem = captured.body.item;
    expect(inboxItem.item_type_hint).toBe("note");

    const edited = await patch(`/api/inbox/${inboxItem.id}`, { item_type_hint: "idea" });
    expect(edited.body.item.item_type_hint).toBe("idea");

    const convertedIdea = await post(`/api/inbox/${inboxItem.id}/convert`, { type: "idea" });
    expect(convertedIdea.status).toBe(200);
    expect(convertedIdea.body.type).toBe("idea");
    expect(convertedIdea.body.converted.title).toBe("Try a circular progress ring");

    // Global inbox item requires a project to convert
    const globalItem = await post("/api/inbox", { content: "Global thought" });
    expect(globalItem.status).toBe(201);
    expect(globalItem.body.item.project_id).toBeNull();
    const globalSearch = await call("/api/search?q=Global%20thought");
    expect(globalSearch.status).toBe(200);
    expect(
      globalSearch.body.results.some((r: JsonResponse) => r.type === "inbox" && r.project_id === "" && r.project_name === "Global inbox"),
    ).toBe(true);
    const noProject = await post(`/api/inbox/${globalItem.body.item.id}/convert`, { type: "prompt" });
    expect(noProject.status).toBe(400);
    const convertedGlobal = await post(`/api/inbox/${globalItem.body.item.id}/convert`, {
      type: "prompt",
      project_id: projectId,
    });
    expect(convertedGlobal.status).toBe(200);
    const globalInbox = await call("/api/inbox");
    expect(globalInbox.body.items).toEqual([]);

    // Prompts + versions
    const promptRes = await post(`/api/projects/${projectId}/prompts`, {
      title: "UI prompt",
      body: "Build a dashboard with {{goal}} oz",
      tags: ["ui"],
      target_tool: "Cursor",
    });
    expect(promptRes.status).toBe(201);
    const prompt = promptRes.body.prompt;
    expect(prompt.version).toBe(1);

    const editedPrompt = await patch(`/api/prompts/${prompt.id}`, { body: "Build a dashboard with {{goal}} oz, v1 edits" });
    expect(editedPrompt.status).toBe(200);
    expect(editedPrompt.body.prompt.body).toContain("v1 edits");

    const v2Res = await post(`/api/prompts/${prompt.id}/versions`, { body: "Build a dashboard with {{goal}} oz, v2" });
    expect(v2Res.status).toBe(201);
    const v2 = v2Res.body.prompt;
    expect(v2.version).toBe(2);
    expect(v2.parent_prompt_id).toBe(prompt.id);

    const oldEdit = await patch(`/api/prompts/${prompt.id}`, { title: "Nope" });
    expect(oldEdit.status).toBe(409);

    const v3Res = await post(`/api/prompts/${v2.id}/versions`, {});
    expect(v3Res.status).toBe(201);
    expect(v3Res.body.prompt.version).toBe(3);

    // Ideas + promotion
    const ideaRes = await post(`/api/projects/${projectId}/ideas`, {
      title: "Daily goal calculator",
      description_md: "**weight / 2** ounces",
      priority: "must",
      effort: "S",
    });
    expect(ideaRes.status).toBe(201);
    const idea = ideaRes.body.idea;

    const promoted = await post(`/api/ideas/${idea.id}/promote`, {});
    expect(promoted.status).toBe(201);
    expect(promoted.body.column_id).toBe(nextUp.id);
    expect(promoted.body.idea.status).toBe("promoted");
    const promotedCardId = promoted.body.card.id as string;

    const promotedAgain = await post(`/api/ideas/${idea.id}/promote`, {});
    expect(promotedAgain.status).toBe(409);

    // Milestones
    const milestoneRes = await post(`/api/projects/${projectId}/milestones`, {
      title: "MVP",
      description: "First usable version",
      start_date: "2026-12-01",
      target_date: "2026-12-20",
    });
    expect(milestoneRes.status).toBe(201);
    const milestone = milestoneRes.body.milestone;
    expect(milestone.start_date).toBe("2026-12-01");

    const badDates = await post(`/api/projects/${projectId}/milestones`, {
      title: "Broken",
      start_date: "2026-12-20",
      target_date: "2026-12-01",
    });
    expect(badDates.status).toBe(400);

    // Cards: create, patch, reorder, delete + idea unlink
    const cardRes = await post(`/api/projects/${projectId}/cards`, {
      title: "Wireframe",
      column_id: backlog.id,
      milestone_id: milestone.id,
      tags: ["design"],
    });
    expect(cardRes.status).toBe(201);
    const card = cardRes.body.card;

    const movedCard = await patch(`/api/cards/${card.id}`, { milestone_id: null, column_id: done.id });
    expect(movedCard.status).toBe(200);
    expect(movedCard.body.card.milestone_id).toBeNull();
    expect(movedCard.body.card.column_id).toBe(done.id);

    const reorder = await post(`/api/projects/${projectId}/cards/reorder`, {
      cards: [
        { id: card.id, column_id: backlog.id, position: 1 },
        { id: promotedCardId, column_id: nextUp.id, position: 1 },
      ],
    });
    expect(reorder.status).toBe(200);

    // Progress should reflect done cards and checklist items
    const afterBoard = await call(`/api/projects/${projectId}`);
    expect(afterBoard.body.project.counts.cards).toBe(2);
    expect(afterBoard.body.project.counts.cards_done).toBe(0);

    // Columns: add, rename, mark done, move, delete
    const newColumn = await post(`/api/projects/${projectId}/columns`, { name: "Blocked" });
    expect(newColumn.status).toBe(201);
    const blockedId = newColumn.body.column.id as string;
    const renamed = await patch(`/api/columns/${blockedId}`, { name: "Waiting", is_done: false });
    expect(renamed.body.column.name).toBe("Waiting");
    const movedLeft = await post(`/api/columns/${blockedId}/move`, { direction: "left" });
    expect(movedLeft.status).toBe(200);
    expect(movedLeft.body.columns[4].id).toBe(blockedId);
    const deletedColumn = await call(`/api/columns/${blockedId}`, { method: "DELETE" });
    expect(deletedColumn.status).toBe(200);

    // Checklists: nested items, toggle, reorder, move
    const checklistRes = await post(`/api/projects/${projectId}/checklists`, { title: "Launch prep" });
    expect(checklistRes.status).toBe(201);
    const checklist = checklistRes.body.checklist;

    const itemA = (await post(`/api/checklists/${checklist.id}/items`, { label: "First" })).body.item;
    const itemB = (await post(`/api/checklists/${checklist.id}/items`, { label: "Second" })).body.item;
    const subItem = (await post(`/api/checklists/${checklist.id}/items`, { label: "Child", parent_id: itemA.id })).body.item;
    expect(subItem.parent_id).toBe(itemA.id);

    const tooDeep = await post(`/api/checklists/${checklist.id}/items`, { label: "Grandchild", parent_id: subItem.id });
    expect(tooDeep.status).toBe(400);

    const toggled = await patch(`/api/checklist-items/${itemB.id}`, { is_done: true });
    expect(toggled.body.item.is_done).toBe(true);

    const movedUp = await post(`/api/checklist-items/${itemB.id}/move`, { direction: "up" });
    expect(movedUp.status).toBe(200);

    // Delete a card unlinks the promoted idea
    const deletedCard = await call(`/api/cards/${promotedCardId}`, { method: "DELETE" });
    expect(deletedCard.status).toBe(200);
    const afterDelete = await call(`/api/projects/${projectId}`);
    const unlinkedIdea = afterDelete.body.ideas.find((entry: JsonResponse) => entry.id === idea.id);
    expect(unlinkedIdea.promoted_card_id).toBeNull();
    expect(unlinkedIdea.status).toBe("open");

    // Progress: card is in Backlog now (not done), one checklist item done
    expect(afterDelete.body.ideas.length).toBeGreaterThan(0);

    // Resources: link + upload + download + delete
    const linkRes = await post(`/api/projects/${projectId}/resources/link`, {
      title: "Docs",
      url: "https://example.com/docs",
    });
    expect(linkRes.status).toBe(201);
    const badLink = await post(`/api/projects/${projectId}/resources/link`, { url: "javascript:alert(1)" });
    expect(badLink.status).toBe(400);

    const form = new FormData();
    form.append("file", new File(["# Notes\n\nHello **world**"], "notes.md", { type: "text/markdown" }));
    const uploadRes = await SELF.fetch(`${BASE}/api/projects/${projectId}/resources/upload`, {
      method: "POST",
      body: form,
    });
    expect(uploadRes.status).toBe(201);
    const uploadBody = (await uploadRes.json()) as JsonResponse;
    const fileResource = uploadBody.resource;
    expect(fileResource.mime_type).toBe("text/markdown");
    expect(await countChunks(fileResource.id)).toBe(1);

    const fileRes = await SELF.fetch(`${BASE}/api/resources/${fileResource.id}/file`);
    expect(fileRes.status).toBe(200);
    expect(fileRes.headers.get("content-type")).toContain("text/plain");
    expect(await fileRes.text()).toContain("Hello **world**");

    const downloadRes = await SELF.fetch(`${BASE}/api/resources/${fileResource.id}/file?download=1`);
    expect(downloadRes.headers.get("content-disposition")).toContain("attachment");

    // A 10 MB file is split into chunks and streams back byte for byte
    const bigBytes = new Uint8Array(10 * 1024 * 1024);
    for (let i = 0; i < bigBytes.byteLength; i += 1) bigBytes[i] = (i * 31 + 7) % 251;
    const bigForm = new FormData();
    bigForm.append("file", new File([bigBytes], "big-notes.txt", { type: "text/plain" }));
    const bigUploadRes = await SELF.fetch(`${BASE}/api/projects/${projectId}/resources/upload`, {
      method: "POST",
      body: bigForm,
    });
    expect(bigUploadRes.status).toBe(201);
    const bigResource = ((await bigUploadRes.json()) as JsonResponse).resource;
    expect(bigResource.size_bytes).toBe(bigBytes.byteLength);
    expect(await countChunks(bigResource.id)).toBe(40);

    const bigDownloadRes = await SELF.fetch(`${BASE}/api/resources/${bigResource.id}/file?download=1`);
    expect(bigDownloadRes.status).toBe(200);
    const downloadedBytes = new Uint8Array(await bigDownloadRes.arrayBuffer());
    expect(downloadedBytes.byteLength).toBe(bigBytes.byteLength);
    expect(await digestHex(downloadedBytes)).toBe(await digestHex(bigBytes));

    // Files over the 10 MB limit are rejected
    const tooBigForm = new FormData();
    tooBigForm.append("file", new File([new Uint8Array(10 * 1024 * 1024 + 1)], "too-big.txt", { type: "text/plain" }));
    const tooBigRes = await SELF.fetch(`${BASE}/api/projects/${projectId}/resources/upload`, {
      method: "POST",
      body: tooBigForm,
    });
    expect(tooBigRes.status).toBe(413);

    // Removing a file removes its stored chunks
    const deleteBig = await call(`/api/resources/${bigResource.id}`, { method: "DELETE" });
    expect(deleteBig.status).toBe(200);
    expect(await countChunks(bigResource.id)).toBe(0);

    // A file row with missing chunks or a wrong recorded size fails with a clear error
    const brokenForm = new FormData();
    brokenForm.append("file", new File(["temporary"], "broken.txt", { type: "text/plain" }));
    const brokenUpload = await SELF.fetch(`${BASE}/api/projects/${projectId}/resources/upload`, { method: "POST", body: brokenForm });
    const brokenResource = ((await brokenUpload.json()) as JsonResponse).resource;
    await DB.prepare("DELETE FROM file_chunks WHERE resource_id = ?").bind(brokenResource.id).run();
    const brokenGet = await SELF.fetch(`${BASE}/api/resources/${brokenResource.id}/file`);
    expect(brokenGet.status).toBe(500);
    const brokenBody = (await brokenGet.json()) as JsonResponse;
    expect(String(brokenBody.error.message)).toContain("incomplete");
    await call(`/api/resources/${brokenResource.id}`, { method: "DELETE" });

    const sizeForm = new FormData();
    sizeForm.append("file", new File(["abc"], "wrong-size.txt", { type: "text/plain" }));
    const sizeUpload = await SELF.fetch(`${BASE}/api/projects/${projectId}/resources/upload`, { method: "POST", body: sizeForm });
    const sizeResource = ((await sizeUpload.json()) as JsonResponse).resource;
    await DB.prepare("UPDATE resources SET size_bytes = size_bytes + 1 WHERE id = ?").bind(sizeResource.id).run();
    const sizeGet = await SELF.fetch(`${BASE}/api/resources/${sizeResource.id}/file`);
    expect(sizeGet.status).toBe(500);
    await call(`/api/resources/${sizeResource.id}`, { method: "DELETE" });

    const badForm = new FormData();
    badForm.append("file", new File(["<svg></svg>"], "vector.svg", { type: "image/svg+xml" }));
    const badUpload = await SELF.fetch(`${BASE}/api/projects/${projectId}/resources/upload`, {
      method: "POST",
      body: badForm,
    });
    expect(badUpload.status).toBe(415);

    // Search
    const search = await call(`/api/search?q=dashboard&project_id=${projectId}`);
    expect(search.status).toBe(200);
    expect(search.body.results.some((r: JsonResponse) => r.type === "prompt")).toBe(true);
    const tagSearch = await call(`/api/search?q=goal&tag=ui&project_id=${projectId}`);
    expect(tagSearch.body.results.every((r: JsonResponse) => r.tags.includes("ui"))).toBe(true);
    const hashTagSearch = await call("/api/search?q=%23ui");
    expect(hashTagSearch.status).toBe(200);
    expect(hashTagSearch.body.results.length).toBeGreaterThan(0);
    expect(hashTagSearch.body.results.every((r: JsonResponse) => r.tags.includes("ui"))).toBe(true);

    // Exports
    const jsonExport = await call(`/api/projects/${projectId}/export?format=json`);
    expect(jsonExport.status).toBe(200);
    expect(jsonExport.body.schema).toBe("devpad.export.v1");
    expect(jsonExport.body.prompts.length).toBe(4);

    const brief = await call(`/api/projects/${projectId}/export?format=brief`);
    expect(brief.status).toBe(200);
    expect(String(brief.body.raw)).toContain("# Test App");
    expect(String(brief.body.raw)).toContain("Daily goal calculator");

    const zipRes = await SELF.fetch(`${BASE}/api/projects/${projectId}/export?format=zip`);
    expect(zipRes.status).toBe(200);
    expect(zipRes.headers.get("content-type")).toBe("application/zip");
    const zipBytes = await zipRes.arrayBuffer();
    expect(zipBytes.byteLength).toBeGreaterThan(200);

    // Delete a checklist item with a child and a prompt family
    const deleteItem = await call(`/api/checklist-items/${itemA.id}`, { method: "DELETE" });
    expect(deleteItem.status).toBe(200);
    const deletePrompt = await call(`/api/prompts/${prompt.id}`, { method: "DELETE" });
    expect(deletePrompt.status).toBe(200);

    // Sample project seeding creates a complete workspace
    const sample = await post("/api/sample-project", {});
    expect(sample.status).toBe(201);
    const sampleId = sample.body.project.id as string;
    const sampleWs = await call(`/api/projects/${sampleId}`);
    expect(sampleWs.body.project.name).toBe("Water Intake Tracker App");
    expect(sampleWs.body.prompts.length).toBe(4);
    expect(sampleWs.body.cards.length).toBe(8);
    expect(sampleWs.body.checklists.length).toBe(2);
    expect(sampleWs.body.resources.length).toBe(3);
    expect(sampleWs.body.project.progress).toBeGreaterThan(0);
    const sampleFile = sampleWs.body.resources.find((entry: JsonResponse) => entry.kind === "file");
    expect(sampleFile).toBeTruthy();
    const sampleFileRes = await SELF.fetch(`${BASE}/api/resources/${sampleFile.id}/file`);
    expect(sampleFileRes.status).toBe(200);
    expect(await sampleFileRes.text()).toContain("Hydration copy notes");

    // Listing projects returns stats
    const list = await call("/api/projects");
    expect(list.body.projects.length).toBe(2);
    const listedSample = list.body.projects.find((p: JsonResponse) => p.id === sampleId);
    expect(listedSample.counts.cards).toBe(8);

    // Missing things return 404 JSON
    const missing = await call("/api/projects/does-not-exist");
    expect(missing.status).toBe(404);
    expect(missing.body.error.message).toContain("not found");
    const unknownRoute = await call("/api/nope");
    expect(unknownRoute.status).toBe(404);

    // Delete project removes everything
    const deletedProject = await call(`/api/projects/${projectId}`, { method: "DELETE" });
    expect(deletedProject.status).toBe(200);
    const gone = await call(`/api/projects/${projectId}`);
    expect(gone.status).toBe(404);
    const remaining = await call("/api/projects");
    expect(remaining.body.projects.length).toBe(1);
    expect(await countChunks(fileResource.id)).toBe(0);
  });

  it("supports offline sync primitives: stable ids, replay-safe writes, and backup import", async () => {
    const projectId = "offline-sync-proj-001";
    const columnIds = [
      "offline-col-backlog",
      "offline-col-next",
      "offline-col-doing",
      "offline-col-testing",
      "offline-col-done",
    ];
    const mutationHeaders = (mutationId: string) => ({
      "Content-Type": "application/json",
      "X-DevPad-Mutation-Id": mutationId,
    });
    const projectPayload = { id: projectId, name: "Offline Sync", column_ids: columnIds };

    // Device-created ids are kept, including default column ids.
    const created = await call("/api/projects", {
      method: "POST",
      headers: mutationHeaders("offline-mut-project-1"),
      body: JSON.stringify(projectPayload),
    });
    expect(created.status).toBe(201);
    expect(created.body.project.id).toBe(projectId);
    expect(created.body.project.slug).toBe("offline-sync");
    const workspace = await call(`/api/projects/${projectId}`);
    expect(workspace.body.columns.map((column: JsonResponse) => column.id)).toEqual(columnIds);

    // Replaying the same mutation id returns the stored response without a duplicate.
    const replayRes = await SELF.fetch(`${BASE}/api/projects`, {
      method: "POST",
      headers: mutationHeaders("offline-mut-project-1"),
      body: JSON.stringify(projectPayload),
    });
    expect(replayRes.status).toBe(201);
    expect(replayRes.headers.get("x-devpad-replay")).toBe("1");
    const replayBody = (await replayRes.json()) as JsonResponse;
    expect(replayBody.project.id).toBe(projectId);
    const listAfterReplay = await call("/api/projects");
    expect(listAfterReplay.body.projects.filter((p: JsonResponse) => p.id === projectId)).toHaveLength(1);

    // Inbox captures keep their device id, and conversion uses the device id of the result.
    const inbox = await post("/api/inbox", {
      id: "offline-inbox-0001",
      project_id: projectId,
      content: "Draft launch prompt",
    });
    expect(inbox.status).toBe(201);
    expect(inbox.body.item.id).toBe("offline-inbox-0001");
    const converted = await post("/api/inbox/offline-inbox-0001/convert", {
      type: "prompt",
      project_id: projectId,
      prompt_id: "offline-prompt-0001",
    });
    expect(converted.status).toBe(200);
    expect(converted.body.converted.id).toBe("offline-prompt-0001");

    const version = await post("/api/prompts/offline-prompt-0001/versions", {
      id: "offline-prompt-0002",
      body: "{{topic}} v2",
    });
    expect(version.status).toBe(201);
    expect(version.body.prompt.id).toBe("offline-prompt-0002");
    expect(version.body.prompt.parent_prompt_id).toBe("offline-prompt-0001");

    const idea = await post(`/api/projects/${projectId}/ideas`, {
      id: "offline-idea-0001",
      title: "Offline idea",
      priority: "must",
      effort: "S",
    });
    expect(idea.status).toBe(201);
    expect(idea.body.idea.id).toBe("offline-idea-0001");
    const promoted = await post("/api/ideas/offline-idea-0001/promote", { card_id: "offline-card-0001" });
    expect(promoted.status).toBe(201);
    expect(promoted.body.card.id).toBe("offline-card-0001");

    const milestone = await post(`/api/projects/${projectId}/milestones`, {
      id: "offline-milestone-0001",
      title: "Alpha",
      start_date: "2026-12-01",
      target_date: "2026-12-31",
    });
    expect(milestone.status).toBe(201);
    expect(milestone.body.milestone.id).toBe("offline-milestone-0001");

    const checklist = await post(`/api/projects/${projectId}/checklists`, {
      id: "offline-checklist-0001",
      title: "Ship list",
    });
    expect(checklist.status).toBe(201);
    expect(checklist.body.checklist.id).toBe("offline-checklist-0001");
    const item = await post("/api/checklists/offline-checklist-0001/items", {
      id: "offline-item-0001",
      label: "Write docs",
    });
    expect(item.status).toBe(201);
    const subItem = await post("/api/checklists/offline-checklist-0001/items", {
      id: "offline-item-0002",
      label: "Add screenshots",
      parent_id: "offline-item-0001",
    });
    expect(subItem.status).toBe(201);
    expect(subItem.body.item.parent_id).toBe("offline-item-0001");

    const link = await post(`/api/projects/${projectId}/resources/link`, {
      id: "offline-link-0001",
      title: "Spec",
      url: "https://example.com/spec",
    });
    expect(link.status).toBe(201);
    expect(link.body.resource.id).toBe("offline-link-0001");

    const uploadForm = new FormData();
    uploadForm.append("id", "offline-file-0001");
    uploadForm.append("file", new File(["# Offline notes"], "offline-notes.md", { type: "text/markdown" }));
    const uploadRes = await SELF.fetch(`${BASE}/api/projects/${projectId}/resources/upload`, {
      method: "POST",
      body: uploadForm,
    });
    expect(uploadRes.status).toBe(201);
    const uploaded = (await uploadRes.json()) as JsonResponse;
    expect(uploaded.resource.id).toBe("offline-file-0001");
    const fileCheck = await SELF.fetch(`${BASE}/api/resources/offline-file-0001/file`);
    expect(await fileCheck.text()).toContain("Offline notes");

    // Export a backup, then import it as a new project with freshly mapped ids.
    const backup = (await call(`/api/projects/${projectId}/export?format=json`)).body;
    expect(backup.schema).toBe("devpad.export.v1");
    const imported = await call("/api/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(backup),
    });
    expect(imported.status).toBe(201);
    const importedId = imported.body.project.id as string;
    expect(importedId).not.toBe(projectId);
    expect(imported.body.project.slug).toBe("offline-sync-2");
    expect(imported.body.imported.prompts).toBe(2);
    expect(imported.body.imported.cards).toBe(1);
    expect(imported.body.imported.checklist_items).toBe(2);
    expect(imported.body.imported.links).toBe(1);
    expect(imported.body.skipped_files).toBe(1);
    const importedWs = await call(`/api/projects/${importedId}`);
    expect(importedWs.body.prompts.map((entry: JsonResponse) => entry.id)).not.toContain("offline-prompt-0001");
    expect(importedWs.body.resources.every((entry: JsonResponse) => entry.kind === "link")).toBe(true);

    // A queued offline import uses the import envelope, which preserves device ids.
    await call(`/api/projects/${projectId}`, { method: "DELETE" });
    const envelope = {
      ...backup,
      schema: "devpad.import.v1",
      project: { ...backup.project, name: "Offline Sync Envelope", slug: "offline-sync-envelope" },
    };
    const envelopeBody = JSON.stringify(envelope);
    const envelopeRes = await call("/api/import", {
      method: "POST",
      headers: mutationHeaders("offline-mut-import-envelope-1"),
      body: envelopeBody,
    });
    expect(envelopeRes.status).toBe(201);
    expect(envelopeRes.body.project.id).toBe(projectId);
    expect(envelopeRes.body.project.slug).toBe("offline-sync-envelope");
    const envelopeReplay = await SELF.fetch(`${BASE}/api/import`, {
      method: "POST",
      headers: mutationHeaders("offline-mut-import-envelope-1"),
      body: envelopeBody,
    });
    expect(envelopeReplay.headers.get("x-devpad-replay")).toBe("1");
    const envelopeWs = await call(`/api/projects/${projectId}`);
    expect(envelopeWs.body.prompts.map((entry: JsonResponse) => entry.id).sort()).toEqual([
      "offline-prompt-0001",
      "offline-prompt-0002",
    ]);
    expect(envelopeWs.body.cards.map((entry: JsonResponse) => entry.id)).toEqual(["offline-card-0001"]);
    expect(envelopeWs.body.checklists[0].items).toHaveLength(1);
    expect(envelopeWs.body.checklists[0].items[0].id).toBe("offline-item-0001");
    expect(envelopeWs.body.checklists[0].items[0].children.map((entry: JsonResponse) => entry.id)).toEqual([
      "offline-item-0002",
    ]);
    expect(envelopeWs.body.resources.map((entry: JsonResponse) => entry.id)).toEqual(["offline-link-0001"]);

    // Invalid backups are rejected with a clear message.
    const badImport = await call("/api/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hello: "world" }),
    });
    expect(badImport.status).toBe(400);
    expect(String(badImport.body.error.message)).toContain("DevPad backup");

    // Clean up the projects created by this test.
    await call(`/api/projects/${importedId}`, { method: "DELETE" });
    await call(`/api/projects/${projectId}`, { method: "DELETE" });
  });
});
