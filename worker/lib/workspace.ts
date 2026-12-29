// Workspace assembly: one read model for a project and its tabs, plus dashboard summaries.

import type {
  BoardColumn,
  Checklist,
  ChecklistItem,
  ChecklistItemNode,
  ChecklistWithItems,
  Idea,
  InboxItem,
  KanbanCard,
  Milestone,
  Project,
  ProjectCounts,
  ProjectSummary,
  Prompt,
  Resource,
  Workspace,
} from "../../shared/types";
import { all, one } from "./db";
import {
  mapCard,
  mapChecklist,
  mapChecklistItem,
  mapColumn,
  mapIdea,
  mapInboxItem,
  mapMilestone,
  mapProject,
  mapPrompt,
  mapResource,
  type CardRow,
  type ChecklistItemRow,
  type ChecklistRow,
  type ColumnRow,
  type IdeaRow,
  type InboxRow,
  type MilestoneRow,
  type ProjectRow,
  type PromptRow,
  type ResourceRow,
} from "./mappers";

export async function getProject(db: D1Database, projectId: string): Promise<Project | null> {
  const row = await one<ProjectRow>(db, "SELECT * FROM projects WHERE id = ?", projectId);
  return row ? mapProject(row) : null;
}

function buildItemTree(items: ChecklistItem[]): ChecklistItemNode[] {
  const nodes = new Map<string, ChecklistItemNode>();
  for (const item of items) nodes.set(item.id, { ...item, children: [] });
  const roots: ChecklistItemNode[] = [];
  for (const item of items) {
    const node = nodes.get(item.id);
    if (!node) continue;
    const parent = item.parent_id ? nodes.get(item.parent_id) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  const sortNodes = (list: ChecklistItemNode[]): void => {
    list.sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at));
    for (const node of list) sortNodes(node.children);
  };
  sortNodes(roots);
  return roots;
}

function flattenItems(nodes: ChecklistItemNode[]): ChecklistItemNode[] {
  const out: ChecklistItemNode[] = [];
  const visit = (list: ChecklistItemNode[]): void => {
    for (const node of list) {
      out.push(node);
      visit(node.children);
    }
  };
  visit(nodes);
  return out;
}

export interface SummaryInput {
  columns: BoardColumn[];
  inbox: InboxItem[];
  prompts: Prompt[];
  milestones: Milestone[];
  ideas: Idea[];
  cards: KanbanCard[];
  checklists: Checklist[];
  checklistItems: ChecklistItem[];
  resources: Resource[];
}

export function summarizeProject(project: Project, input: SummaryInput): ProjectSummary {
  const doneColumns = new Set(input.columns.filter((column) => column.is_done).map((column) => column.id));
  const cardsDone = input.cards.filter((card) => doneColumns.has(card.column_id)).length;
  const checklistDone = input.checklistItems.filter((item) => item.is_done).length;
  const counts: ProjectCounts = {
    prompts: input.prompts.filter((prompt) => prompt.parent_prompt_id === null).length,
    ideas: input.ideas.length,
    cards: input.cards.length,
    cards_done: cardsDone,
    checklist_items: input.checklistItems.length,
    checklist_done: checklistDone,
    inbox: input.inbox.length,
    resources: input.resources.length,
    milestones: input.milestones.length,
    checklists: input.checklists.length,
  };
  const total = counts.cards + counts.checklist_items;
  const done = counts.cards_done + counts.checklist_done;
  const progress = total === 0 ? 0 : Math.round((done / total) * 100);
  return { ...project, progress, counts };
}

export async function getWorkspace(db: D1Database, projectId: string): Promise<Workspace | null> {
  const projectRow = await one<ProjectRow>(db, "SELECT * FROM projects WHERE id = ?", projectId);
  if (!projectRow) return null;

  const [columnRows, inboxRows, promptRows, milestoneRows, ideaRows, cardRows, checklistRows, itemRows, resourceRows] =
    await Promise.all([
      all<ColumnRow>(db, "SELECT * FROM board_columns WHERE project_id = ? ORDER BY position, created_at", projectId),
      all<InboxRow>(db, "SELECT * FROM inbox_items WHERE project_id = ? ORDER BY created_at DESC", projectId),
      all<PromptRow>(db, "SELECT * FROM prompts WHERE project_id = ? ORDER BY updated_at DESC", projectId),
      all<MilestoneRow>(db, "SELECT * FROM milestones WHERE project_id = ? ORDER BY sort_order, created_at", projectId),
      all<IdeaRow>(
        db,
        `SELECT * FROM ideas WHERE project_id = ?
         ORDER BY CASE priority WHEN 'must' THEN 0 WHEN 'nice' THEN 1 ELSE 2 END, created_at DESC`,
        projectId,
      ),
      all<CardRow>(db, "SELECT * FROM kanban_cards WHERE project_id = ? ORDER BY position, created_at", projectId),
      all<ChecklistRow>(db, "SELECT * FROM checklists WHERE project_id = ? ORDER BY position, created_at", projectId),
      all<ChecklistItemRow>(
        db,
        `SELECT ci.* FROM checklist_items ci
         JOIN checklists c ON c.id = ci.checklist_id
         WHERE c.project_id = ?
         ORDER BY ci.sort_order, ci.created_at`,
        projectId,
      ),
      all<ResourceRow>(db, "SELECT * FROM resources WHERE project_id = ? ORDER BY created_at DESC", projectId),
    ]);

  const columns = columnRows.map(mapColumn);
  const inbox = inboxRows.map(mapInboxItem);
  const prompts = promptRows.map(mapPrompt);
  const milestones = milestoneRows.map(mapMilestone);
  const ideas = ideaRows.map(mapIdea);
  const cards = cardRows.map(mapCard);
  const checklists = checklistRows.map(mapChecklist);
  const checklistItems = itemRows.map(mapChecklistItem);
  const resources = resourceRows.map(mapResource);

  const itemTree = buildItemTree(checklistItems);
  const checklistsWithItems: ChecklistWithItems[] = checklists.map((checklist) => ({
    ...checklist,
    items: itemTree.filter((node) => node.checklist_id === checklist.id),
  }));

  const project = summarizeProject(mapProject(projectRow), {
    columns,
    inbox,
    prompts,
    milestones,
    ideas,
    cards,
    checklists,
    checklistItems,
    resources,
  });

  return {
    project,
    columns,
    inbox,
    prompts,
    milestones,
    ideas,
    cards,
    checklists: checklistsWithItems,
    resources,
  };
}

interface StatRow {
  project_id: string;
  total: number;
  done?: number;
}

export async function listProjectSummaries(db: D1Database): Promise<ProjectSummary[]> {
  const [projectRows, promptStats, ideaStats, cardStats, checkStats, inboxStats, resourceStats, milestoneStats, checklistStats] =
    await Promise.all([
      all<ProjectRow>(db, "SELECT * FROM projects ORDER BY updated_at DESC"),
      all<StatRow>(db, "SELECT project_id, COUNT(*) AS total FROM prompts WHERE parent_prompt_id IS NULL GROUP BY project_id"),
      all<StatRow>(db, "SELECT project_id, COUNT(*) AS total FROM ideas GROUP BY project_id"),
      all<StatRow>(
        db,
        `SELECT c.project_id AS project_id, COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN col.is_done = 1 THEN 1 ELSE 0 END), 0) AS done
         FROM kanban_cards c JOIN board_columns col ON col.id = c.column_id
         GROUP BY c.project_id`,
      ),
      all<StatRow>(
        db,
        `SELECT ck.project_id AS project_id, COUNT(ci.id) AS total,
                COALESCE(SUM(CASE WHEN ci.is_done = 1 THEN 1 ELSE 0 END), 0) AS done
         FROM checklists ck LEFT JOIN checklist_items ci ON ci.checklist_id = ck.id
         GROUP BY ck.project_id`,
      ),
      all<StatRow>(db, "SELECT project_id, COUNT(*) AS total FROM inbox_items WHERE project_id IS NOT NULL GROUP BY project_id"),
      all<StatRow>(db, "SELECT project_id, COUNT(*) AS total FROM resources GROUP BY project_id"),
      all<StatRow>(db, "SELECT project_id, COUNT(*) AS total FROM milestones GROUP BY project_id"),
      all<StatRow>(db, "SELECT project_id, COUNT(*) AS total FROM checklists GROUP BY project_id"),
    ]);

  const toMap = (rows: StatRow[]): Map<string, StatRow> => new Map(rows.map((row) => [row.project_id, row]));
  const promptMap = toMap(promptStats);
  const ideaMap = toMap(ideaStats);
  const cardMap = toMap(cardStats);
  const checkMap = toMap(checkStats);
  const inboxMap = toMap(inboxStats);
  const resourceMap = toMap(resourceStats);
  const milestoneMap = toMap(milestoneStats);
  const checklistMap = toMap(checklistStats);

  return projectRows.map((row) => {
    const project = mapProject(row);
    const cards = Number(cardMap.get(project.id)?.total ?? 0);
    const cardsDone = Number(cardMap.get(project.id)?.done ?? 0);
    const checklistItems = Number(checkMap.get(project.id)?.total ?? 0);
    const checklistDone = Number(checkMap.get(project.id)?.done ?? 0);
    const counts: ProjectCounts = {
      prompts: Number(promptMap.get(project.id)?.total ?? 0),
      ideas: Number(ideaMap.get(project.id)?.total ?? 0),
      cards,
      cards_done: cardsDone,
      checklist_items: checklistItems,
      checklist_done: checklistDone,
      inbox: Number(inboxMap.get(project.id)?.total ?? 0),
      resources: Number(resourceMap.get(project.id)?.total ?? 0),
      milestones: Number(milestoneMap.get(project.id)?.total ?? 0),
      checklists: Number(checklistMap.get(project.id)?.total ?? 0),
    };
    const total = counts.cards + counts.checklist_items;
    const done = counts.cards_done + counts.checklist_done;
    return { ...project, counts, progress: total === 0 ? 0 : Math.round((done / total) * 100) };
  });
}

export async function getProjectSummary(db: D1Database, projectId: string): Promise<ProjectSummary | null> {
  const workspace = await getWorkspace(db, projectId);
  return workspace ? workspace.project : null;
}

/** Flatten helper used where nested checklist items count toward totals. */
export const flattenChecklist = (nodes: ChecklistItemNode[]): ChecklistItemNode[] => flattenItems(nodes);
