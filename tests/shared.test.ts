import { describe, expect, it } from "vitest";
import {
  normalizeUsername,
  PASSWORD_MIN,
  usernameToEmail,
  validatePassword,
  validateUsername,
} from "../shared/auth";
import {
  cloudFileIds,
  cloudStateShapeError,
  cloudStateTooLarge,
  emptyCloudState,
  hasCloudData,
  mergeCloudStates,
  normalizeCloudState,
  type CloudState,
} from "../shared/cloud";
import { buildSampleProject } from "../shared/sample";
import type { ProjectSummary, Resource, Workspace } from "../shared/types";

function project(id: string, name: string, updatedAt: string): ProjectSummary {
  return {
    id,
    name,
    slug: id,
    summary: "",
    status: "building",
    tech_stack: [],
    tags: [],
    color: "teal",
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: updatedAt,
    progress: 0,
    counts: {
      prompts: 0,
      ideas: 0,
      cards: 0,
      cards_done: 0,
      checklist_items: 0,
      checklist_done: 0,
      inbox: 0,
      resources: 0,
      milestones: 0,
      checklists: 0,
    },
  };
}

function workspace(id: string, name: string, updatedAt: string, resources: Resource[] = []): Workspace {
  return {
    project: project(id, name, updatedAt),
    columns: [],
    inbox: [],
    prompts: [],
    milestones: [],
    ideas: [],
    cards: [],
    checklists: [],
    resources,
  };
}

function stateWith(workspaces: Workspace[], extra: Partial<CloudState> = {}): CloudState {
  return {
    projects: workspaces.map((entry) => entry.project),
    inbox: [],
    workspaces: Object.fromEntries(workspaces.map((entry) => [entry.project.id, entry])),
    tombstones: { projects: {}, inbox: {} },
    ...extra,
  };
}

describe("account rules", () => {
  it("normalizes and validates usernames", () => {
    expect(normalizeUsername("  Alice_99 ")).toBe("alice_99");
    expect(validateUsername("alice_99")).toBeNull();
    expect(validateUsername("ab")).toContain("3 to 24");
    expect(validateUsername("_alice")).toContain("3 to 24");
    expect(validateUsername("alice-99")).toContain("3 to 24");
    expect(validateUsername("alice 99")).toContain("3 to 24");
    expect(validateUsername("a".repeat(25))).toContain("3 to 24");
    expect(validateUsername("")).toContain("Enter a username");
  });

  it("validates passwords and maps usernames to synthetic emails", () => {
    expect(PASSWORD_MIN).toBe(8);
    expect(validatePassword("")).toContain("Enter a password");
    expect(validatePassword("short")).toContain("at least 8");
    expect(validatePassword("        ")).not.toBeNull();
    expect(validatePassword("password123")).toBeNull();
    expect(validatePassword("x".repeat(73))).toContain("72");
    expect(usernameToEmail("alice_99")).toBe("alice_99@users.devpad.local");
  });
});

describe("cloud state", () => {
  it("normalizes untrusted documents and drops broken workspaces", () => {
    expect(normalizeCloudState(null)).toEqual(emptyCloudState());
    const good = workspace("proj-good", "Good", "2026-01-02T00:00:00.000Z");
    const normalized = normalizeCloudState({
      projects: "ignored",
      workspaces: {
        "proj-good": good,
        "proj-mismatch": workspace("other-id", "Wrong key", "2026-01-02T00:00:00.000Z"),
        "proj-broken": { nope: true },
      },
      inbox: [{ id: "inbox-1", content: "Hello", project_id: null, item_type_hint: "note", created_at: "2026-01-01T00:00:00.000Z" }, { id: "bad" }],
      tombstones: { projects: { "proj-good": "2026-01-03T00:00:00.000Z", bad: "not-a-date" }, inbox: {} },
    });
    expect(Object.keys(normalized.workspaces)).toEqual(["proj-good"]);
    expect(normalized.projects.map((entry) => entry.id)).toEqual(["proj-good"]);
    expect(normalized.inbox).toHaveLength(1);
    expect(normalized.tombstones.projects).toEqual({ "proj-good": "2026-01-03T00:00:00.000Z" });
  });

  it("reports shape problems and oversized states", () => {
    expect(cloudStateShapeError(null)).toContain("object");
    expect(cloudStateShapeError({ workspaces: [] })).toContain("workspaces map");
    expect(cloudStateShapeError({ workspaces: {}, inbox: "nope" })).toContain("inbox");
    expect(cloudStateShapeError({ workspaces: {}, projects: [], inbox: [], tombstones: {} })).toBeNull();
    expect(cloudStateTooLarge({ workspaces: {}, blob: "x".repeat(8 * 1024 * 1024 + 1) })).toBe(true);
    expect(cloudStateTooLarge({ workspaces: {} })).toBe(false);
  });

  it("merges disjoint projects, picks the newest edit, and applies tombstones", () => {
    const a = workspace("proj-a", "A old", "2026-01-02T00:00:00.000Z");
    const aNewer = workspace("proj-a", "A newer", "2026-01-05T00:00:00.000Z");
    const b = workspace("proj-b", "B", "2026-01-03T00:00:00.000Z");
    const merged = mergeCloudStates(stateWith([a]), stateWith([aNewer, b]));
    expect(Object.keys(merged.workspaces).sort()).toEqual(["proj-a", "proj-b"]);
    expect(merged.workspaces["proj-a"].project.name).toBe("A newer");
    expect(merged.projects).toHaveLength(2);

    const deleted = mergeCloudStates(
      stateWith([a], { tombstones: { projects: {}, inbox: {} } }),
      stateWith([], { tombstones: { projects: { "proj-a": "2026-01-06T00:00:00.000Z" }, inbox: {} } }),
    );
    expect(deleted.workspaces["proj-a"]).toBeUndefined();

    const editedAfterDelete = mergeCloudStates(
      stateWith([aNewer], { tombstones: { projects: { "proj-a": "2026-01-04T00:00:00.000Z" }, inbox: {} } }),
      stateWith([], { tombstones: { projects: {}, inbox: {} } }),
    );
    expect(editedAfterDelete.workspaces["proj-a"]?.project.name).toBe("A newer");

    const deleteOlderThanEdit = mergeCloudStates(
      stateWith([aNewer]),
      stateWith([], { tombstones: { projects: { "proj-a": "2026-01-03T00:00:00.000Z" }, inbox: {} } }),
    );
    expect(deleteOlderThanEdit.workspaces["proj-a"]).toBeDefined();
  });

  it("unions inbox items and removes tombstoned captures", () => {
    const item = (id: string, content: string, createdAt: string) => ({
      id,
      project_id: null,
      content,
      item_type_hint: "note" as const,
      created_at: createdAt,
    });
    const current = stateWith([], {
      inbox: [item("inbox-1", "keep", "2026-01-02T00:00:00.000Z"), item("inbox-2", "delete me", "2026-01-02T00:00:00.000Z")],
    });
    const incoming = stateWith([], {
      inbox: [item("inbox-3", "new", "2026-01-03T00:00:00.000Z")],
      tombstones: { projects: {}, inbox: { "inbox-2": "2026-01-04T00:00:00.000Z" } },
    });
    const merged = mergeCloudStates(current, incoming);
    expect(merged.inbox.map((entry) => entry.id)).toEqual(["inbox-3", "inbox-1"]);
    expect(hasCloudData(merged)).toBe(true);
    expect(hasCloudData(emptyCloudState())).toBe(false);
  });

  it("lists only file resource ids", () => {
    const resources: Resource[] = [
      {
        id: "file-123456",
        project_id: "proj-a",
        kind: "file",
        title: "notes.md",
        url_or_path: "proj-a/file-123456",
        mime_type: "text/markdown",
        size_bytes: 10,
        created_at: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "link-123456",
        project_id: "proj-a",
        kind: "link",
        title: "Docs",
        url_or_path: "https://example.com",
        mime_type: "",
        size_bytes: 0,
        created_at: "2026-01-01T00:00:00.000Z",
      },
    ];
    expect([...cloudFileIds(stateWith([workspace("proj-a", "A", "2026-01-02T00:00:00.000Z", resources)]))]).toEqual(["file-123456"]);
  });
});

describe("sample project", () => {
  it("builds the full walkthrough workspace in memory", () => {
    const sample = buildSampleProject();
    const ws = sample.workspace;
    expect(ws.project.name).toBe("Water Intake Tracker App");
    expect(ws.prompts).toHaveLength(4);
    expect(ws.cards).toHaveLength(8);
    expect(ws.checklists).toHaveLength(2);
    expect(ws.resources).toHaveLength(3);
    expect(ws.ideas).toHaveLength(5);
    expect(ws.milestones).toHaveLength(4);
    expect(ws.inbox).toHaveLength(3);
    expect(ws.checklists[0].items.some((item) => item.children.length > 0)).toBe(true);
    expect(sample.file.resource.kind).toBe("file");
    expect(sample.file.resource.id).toBe(ws.resources[0].id);
    expect(new TextDecoder().decode(sample.file.bytes)).toContain("Hydration copy notes");
    expect(sample.file.resource.size_bytes).toBe(sample.file.bytes.byteLength);
  });
});
