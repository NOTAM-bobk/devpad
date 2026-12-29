// Builds portable Markdown and JSON exports from a workspace.

import { PRIORITY_LABELS, STATUS_LABELS, type ChecklistItemNode, type Prompt, type Workspace } from "../../shared/types";

const isoDay = (iso: string): string => iso.slice(0, 10);

const formatDay = (day: string | null): string => (day ? day : "No date");

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

function fenceFor(text: string): string {
  // Use a longer fence when the content itself contains backtick fences.
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((match) => match.length));
  return "`".repeat(Math.max(3, longest + 1));
}

function fenced(text: string, lang = "text"): string {
  const fence = fenceFor(text);
  return `${fence}${lang}\n${text}\n${fence}`;
}

function versionFamily(root: Prompt, all: Prompt[]): Prompt[] {
  return all
    .filter((prompt) => prompt.id === root.id || prompt.parent_prompt_id === root.id)
    .sort((a, b) => b.version - a.version);
}

function promptFamilies(prompts: Prompt[]): Array<{ latest: Prompt; versions: Prompt[] }> {
  const roots = prompts.filter((prompt) => prompt.parent_prompt_id === null);
  const covered = new Set(roots.map((root) => root.id));
  // Defensive: a prompt whose parent is missing still counts as its own family.
  for (const prompt of prompts) {
    if (prompt.parent_prompt_id && !covered.has(prompt.parent_prompt_id)) {
      const root = prompts.find((entry) => entry.id === prompt.parent_prompt_id);
      if (!root) roots.push(prompt);
    }
  }
  return roots
    .map((root) => {
      const versions = versionFamily(root, prompts);
      const latest = versions.reduce((best, entry) => (entry.version > best.version ? entry : best), versions[0]);
      return { latest, versions };
    })
    .sort((a, b) => b.latest.updated_at.localeCompare(a.latest.updated_at));
}

function renderProjectHeader(ws: Workspace): string {
  const p = ws.project;
  const lines: string[] = [`# ${p.name}`, ""];
  if (p.summary) lines.push(p.summary, "");
  lines.push(`- **Status:** ${STATUS_LABELS[p.status]}`);
  lines.push(`- **Progress:** ${p.progress}% (${p.counts.cards_done + p.counts.checklist_done} of ${p.counts.cards + p.counts.checklist_items} tasks done)`);
  if (p.tech_stack.length > 0) lines.push(`- **Tech stack:** ${p.tech_stack.join(", ")}`);
  if (p.tags.length > 0) lines.push(`- **Tags:** ${p.tags.join(", ")}`);
  lines.push(`- **Created:** ${isoDay(p.created_at)}`);
  lines.push(`- **Last updated:** ${isoDay(p.updated_at)}`);
  lines.push("");
  return lines.join("\n");
}

function renderPrompts(ws: Workspace): string {
  const families = promptFamilies(ws.prompts);
  const lines: string[] = ["# Prompts", ""];
  if (families.length === 0) {
    lines.push("_No prompts saved yet._", "");
    return lines.join("\n");
  }
  for (const { latest, versions } of families) {
    lines.push(`## ${latest.title}`, "");
    const meta: string[] = [`Version ${latest.version}`];
    if (latest.target_tool) meta.push(`Tool: ${latest.target_tool}`);
    if (latest.tags.length > 0) meta.push(`Tags: ${latest.tags.join(", ")}`);
    lines.push(`_${meta.join(" · ")}_`, "");
    lines.push(fenced(latest.body, "text"), "");
    const older = versions.filter((version) => version.id !== latest.id);
    if (older.length > 0) {
      lines.push("### Earlier versions", "");
      for (const version of older) {
        lines.push(`#### ${version.title} — v${version.version} (${isoDay(version.updated_at)})`, "");
        lines.push(fenced(version.body, "text"), "");
      }
    }
  }
  return lines.join("\n");
}

function renderRoadmap(ws: Workspace): string {
  const lines: string[] = ["# Roadmap", ""];
  const columns = ws.columns;
  const doneIds = new Set(columns.filter((column) => column.is_done).map((column) => column.id));

  lines.push("## Board", "");
  for (const column of columns) {
    const cards = ws.cards.filter((card) => card.column_id === column.id);
    lines.push(`### ${column.name}${column.is_done ? " (done)" : ""} — ${cards.length}`, "");
    if (cards.length === 0) {
      lines.push("_Empty_", "");
      continue;
    }
    for (const card of cards) {
      lines.push(`- ${doneIds.has(card.column_id) ? "[x]" : "[ ]"} **${card.title}**${card.tags.length > 0 ? ` (${card.tags.join(", ")})` : ""}`);
      if (card.description_md.trim()) {
        for (const line of card.description_md.trim().split(/\r?\n/)) lines.push(`  ${line}`);
      }
    }
    lines.push("");
  }

  lines.push("## Milestones", "");
  if (ws.milestones.length === 0) {
    lines.push("_No milestones yet._", "");
  } else {
    for (const milestone of ws.milestones) {
      const cards = ws.cards.filter((card) => card.milestone_id === milestone.id);
      lines.push(`### ${milestone.title} (${formatDay(milestone.start_date)} → ${formatDay(milestone.target_date)})`, "");
      if (milestone.description) lines.push(milestone.description, "");
      if (cards.length === 0) {
        lines.push("_No cards assigned._", "");
      } else {
        for (const card of cards) {
          lines.push(`- ${doneIds.has(card.column_id) ? "[x]" : "[ ]"} ${card.title}`);
        }
        lines.push("");
      }
    }
  }

  const unscheduled = ws.cards.filter((card) => !card.milestone_id);
  if (unscheduled.length > 0) {
    lines.push("### Unscheduled", "");
    for (const card of unscheduled) {
      lines.push(`- ${doneIds.has(card.column_id) ? "[x]" : "[ ]"} ${card.title}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

function renderIdeas(ws: Workspace): string {
  const lines: string[] = ["# Feature ideas", ""];
  if (ws.ideas.length === 0) {
    lines.push("_No ideas yet._", "");
    return lines.join("\n");
  }
  for (const idea of ws.ideas) {
    lines.push(`## ${idea.title}`, "");
    lines.push(`_${PRIORITY_LABELS[idea.priority]} · Effort ${idea.effort} · ${idea.status}_`, "");
    if (idea.description_md.trim()) lines.push(idea.description_md.trim(), "");
  }
  return lines.join("\n");
}

function renderItems(items: ChecklistItemNode[], depth = 0): string[] {
  const lines: string[] = [];
  for (const item of items) {
    lines.push(`${"  ".repeat(depth)}- [${item.is_done ? "x" : " "}] ${item.label}`);
    if (item.children.length > 0) lines.push(...renderItems(item.children, depth + 1));
  }
  return lines;
}

function renderChecklists(ws: Workspace): string {
  const lines: string[] = ["# Checklists", ""];
  if (ws.checklists.length === 0) {
    lines.push("_No checklists yet._", "");
    return lines.join("\n");
  }
  for (const checklist of ws.checklists) {
    const countAll = (nodes: ChecklistItemNode[]): { total: number; done: number } =>
      nodes.reduce(
        (acc, node) => {
          const child = countAll(node.children);
          return { total: acc.total + 1 + child.total, done: acc.done + (node.is_done ? 1 : 0) + child.done };
        },
        { total: 0, done: 0 },
      );
    const stats = countAll(checklist.items);
    const pct = stats.total === 0 ? 0 : Math.round((stats.done / stats.total) * 100);
    lines.push(`## ${checklist.title} (${stats.done}/${stats.total} · ${pct}%)`, "");
    if (checklist.items.length === 0) lines.push("_No tasks yet._");
    else lines.push(...renderItems(checklist.items));
    lines.push("");
  }
  return lines.join("\n");
}

function renderFiles(ws: Workspace): string {
  const lines: string[] = ["# Files and links", ""];
  if (ws.resources.length === 0) {
    lines.push("_No files or links yet._", "");
    return lines.join("\n");
  }
  for (const resource of ws.resources) {
    if (resource.kind === "link") lines.push(`- **${resource.title}** — ${resource.url_or_path}`);
    else lines.push(`- **${resource.title}** — uploaded file (${resource.mime_type || "unknown type"}, ${resource.size_bytes} bytes)`);
  }
  lines.push("");
  return lines.join("\n");
}

function renderInbox(ws: Workspace): string {
  const lines: string[] = ["# Inbox", ""];
  if (ws.inbox.length === 0) {
    lines.push("_Inbox is empty._", "");
    return lines.join("\n");
  }
  for (const item of ws.inbox) {
    lines.push(`- _[${item.item_type_hint}]_ ${oneLine(item.content)}`);
  }
  lines.push("");
  return lines.join("\n");
}

/** Files for the Markdown bundle (.zip). */
export function buildMarkdownFiles(ws: Workspace): Record<string, string> {
  return {
    "README.md": renderProjectHeader(ws),
    "prompts.md": renderPrompts(ws),
    "roadmap.md": renderRoadmap(ws),
    "ideas.md": renderIdeas(ws),
    "checklists.md": renderChecklists(ws),
    "files.md": renderFiles(ws),
    "inbox.md": renderInbox(ws),
  };
}

/** A single Markdown brief that can be pasted into an AI coding session. */
export function buildBrief(ws: Workspace): string {
  return [
    renderProjectHeader(ws),
    "---",
    "",
    renderPrompts(ws),
    "---",
    "",
    renderRoadmap(ws),
    "---",
    "",
    renderIdeas(ws),
    "---",
    "",
    renderChecklists(ws),
    "---",
    "",
    renderFiles(ws),
    "---",
    "",
    renderInbox(ws),
  ].join("\n");
}

/** Structured export for backups and future AI/MCP ingestion. */
export function buildJsonExport(ws: Workspace): Record<string, unknown> {
  const promptGroups = promptFamilies(ws.prompts);
  return {
    schema: "devpad.export.v1",
    exported_at: new Date().toISOString(),
    project: ws.project,
    columns: ws.columns,
    milestones: ws.milestones,
    cards: ws.cards,
    ideas: ws.ideas,
    prompts: promptGroups.flatMap((group) => group.versions),
    checklists: ws.checklists,
    inbox: ws.inbox,
    resources: ws.resources,
  };
}

