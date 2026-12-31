// Builds the walkthrough project from the PRD ("Water Intake Tracker App") in
// memory, so it can be added offline and synced later like any other project.

import {
  DEFAULT_COLUMNS,
  type BoardColumn,
  type ChecklistItemNode,
  type ChecklistWithItems,
  type Idea,
  type InboxItem,
  type KanbanCard,
  type Milestone,
  type ProjectSummary,
  type Prompt,
  type Resource,
  type Workspace,
} from "./types";

const DAY = 86_400_000;
const HOUR = 3_600_000;

const notes = [
  "# Hydration copy notes",
  "",
  "Short lines that fit under the ring on a 390px screen.",
  "",
  '- "One glass at a time."',
  '- "Halfway there — keep going."',
  '- "Goal hit. Nice work today."',
  '- "No logs yet. Start with one glass."',
  "",
  "Tone: warm, brief, never guilt-tripping.",
  "",
].join("\n");

const uiPromptV1 = [
  "You are helping build a mobile-first hydration tracker called Water Intake Tracker.",
  "",
  "## Task",
  "Build a single-screen dashboard with:",
  "- A circular progress ring that fills as glasses are logged (goal: {{daily_goal_oz}} oz).",
  '- One large "Log a glass" button (8 oz) under the ring.',
  "- Today's total and a simple list of logs.",
  "",
  "## Output",
  "Return one React component in TypeScript. Do not add a router.",
].join("\n");

const uiPromptV2 = [
  "You are helping build a mobile-first hydration tracker called Water Intake Tracker.",
  "",
  "## Task",
  "Build a single-screen dashboard with:",
  "- A circular progress ring that fills as glasses are logged (goal: {{daily_goal_oz}} oz).",
  '- One large "Log a glass" button (8 oz) under the ring.',
  "- A streak counter and today's log list.",
  "",
  "## Style",
  "- Use Tailwind CSS with a calm blue accent ({{accent_color}}).",
  "- Mobile-first at 390px wide. Large tap targets, no clutter.",
  "- Empty state shows a single hint: “Start with one glass.”",
  "",
  "## Output",
  "Return one React component in TypeScript. Do not add a router.",
].join("\n");

const schemaPrompt = [
  "Write Postgres migrations for a hydration tracker with Supabase Row Level Security.",
  "",
  "Tables:",
  "- logs (id, user_id, ounces, logged_at)",
  "- goals (id, user_id, daily_goal_oz, created_at)",
  "",
  "Use UUID ids, timestamptz columns, and an index on logs(user_id, logged_at).",
  "Explain each table in one sentence.",
].join("\n");

const coachPrompt = [
  "You are a supportive hydration coach inside a small water-tracking app.",
  "",
  "Rules:",
  "- Celebrate progress, never shame missed days.",
  "- Reply in at most two short sentences.",
  "- Suggest the next glass when the user is behind their daily goal of {{daily_goal_oz}} oz.",
].join("\n");

export interface SampleFile {
  resource: Resource;
  title: string;
  mime: string;
  bytes: Uint8Array;
}

export interface SampleProject {
  workspace: Workspace;
  file: SampleFile;
}

export function buildSampleProject(): SampleProject {
  const newId = (): string => crypto.randomUUID();
  const now = Date.now();
  const at = (days: number, hours = 0): string => new Date(now + days * DAY + hours * HOUR).toISOString();
  const day = (days: number): string => new Date(now + days * DAY).toISOString().slice(0, 10);

  const projectId = newId();
  const createdAt = at(-12);
  const updatedAt = at(0, -3);

  const col = { backlog: newId(), next: newId(), progress: newId(), testing: newId(), done: newId() };
  const promptUiRoot = newId();
  const promptUiV2 = newId();
  const promptSchema = newId();
  const promptCoach = newId();
  const msMvp = newId();
  const msV11 = newId();
  const msPolish = newId();
  const msLaunch = newId();
  const cardScaffold = newId();
  const cardCounter = newId();
  const cardGoal = newId();
  const cardStreak = newId();
  const cardReminders = newId();
  const cardHealth = newId();
  const cardSmallScreens = newId();
  const cardDarkMode = newId();
  const listLaunch = newId();
  const listBugBash = newId();

  const project: ProjectSummary = {
    id: projectId,
    name: "Water Intake Tracker App",
    slug: "water-intake-tracker-app",
    summary: "Simple mobile-first web app to log daily hydration, one glass at a time.",
    status: "building",
    tech_stack: ["React", "Vite", "Tailwind CSS", "Supabase"],
    tags: ["health", "mobile-first", "side-project"],
    color: "teal",
    created_at: createdAt,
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

  const columnEntries: Array<[string, number, boolean]> = [
    [col.backlog, 1, DEFAULT_COLUMNS[0].is_done],
    [col.next, 2, DEFAULT_COLUMNS[1].is_done],
    [col.progress, 3, DEFAULT_COLUMNS[2].is_done],
    [col.testing, 4, DEFAULT_COLUMNS[3].is_done],
    [col.done, 5, DEFAULT_COLUMNS[4].is_done],
  ];
  const columns: BoardColumn[] = columnEntries.map(([id, position, isDone], index) => ({
    id,
    project_id: projectId,
    name: DEFAULT_COLUMNS[index].name,
    position,
    is_done: isDone,
    created_at: createdAt,
  }));

  const inbox: InboxItem[] = [
    {
      id: newId(),
      project_id: projectId,
      content: "Try a circular progress ring that fills blue with each glass logged.",
      item_type_hint: "idea",
      created_at: at(0, -2),
    },
    {
      id: newId(),
      project_id: projectId,
      content:
        "Prompt draft: design a calm hydration dashboard with one large ring and a quick-add glass button. Keep the copy short and encouraging.",
      item_type_hint: "prompt",
      created_at: at(0, -5),
    },
    {
      id: newId(),
      project_id: projectId,
      content: "https://developer.mozilla.org/en-US/docs/Web/API/Notifications_API — use this for the reminder notification",
      item_type_hint: "link",
      created_at: at(-1),
    },
  ];

  const promptSeed: Array<[string, string, string, string[], string, number, string | null, string, string]> = [
    [promptUiRoot, "Hydration dashboard UI", uiPromptV1, ["ui", "v1"], "Cursor", 1, null, at(-6), at(-6)],
    [promptUiV2, "Hydration dashboard UI", uiPromptV2, ["ui", "v1"], "Cursor", 2, promptUiRoot, at(-6), at(0, -3)],
    [promptSchema, "Postgres schema for hydration logs", schemaPrompt, ["database", "postgres"], "Claude", 1, null, at(-5), at(-4)],
    [promptCoach, "Friendly coach system prompt", coachPrompt, ["system", "copy"], "Claude", 1, null, at(-4), at(-4)],
  ];
  const prompts: Prompt[] = promptSeed.map(([id, title, body, tags, tool, version, parent, created, updated]) => ({
    id,
    project_id: projectId,
    title,
    body,
    tags,
    target_tool: tool,
    version,
    parent_prompt_id: parent,
    created_at: created,
    updated_at: updated,
  }));

  const milestoneSeed: Array<[string, string, string, string | null, string | null, number]> = [
    [msMvp, "MVP", "Core logging loop: goal, ring, and daily history.", day(-10), day(5), 1],
    [msV11, "V1.1", "Reminders, streaks, and Apple Health export.", day(7), day(21), 2],
    [msPolish, "Polish", "Empty states, motion, and an accessibility pass.", day(22), day(30), 3],
    [msLaunch, "Launch", "Ship on Product Hunt and r/SideProject.", day(31), day(38), 4],
  ];
  const milestones: Milestone[] = milestoneSeed.map(([id, title, description, start, target, order]) => ({
    id,
    project_id: projectId,
    title,
    description,
    start_date: start,
    target_date: target,
    sort_order: order,
    created_at: createdAt,
    updated_at: updatedAt,
  }));

  const goalDescription = [
    "Ask for weight and activity level, then suggest a daily ounce goal. Keep the formula simple:",
    "",
    "- Baseline: **weight (lb) ÷ 2** ounces",
    "- Add 12 oz per 30 minutes of exercise",
    "",
    "Show the result as an editable number so people can override it.",
  ].join("\n");

  const ideaSeed: Array<[string, string, string, string, string, string, string | null, string]> = [
    [newId(), "Daily Goal Calculator", goalDescription, "must", "S", "promoted", cardGoal, at(-3)],
    [
      newId(),
      "Streak Counter",
      "Count consecutive days that hit the goal. Show a small flame next to the ring.\n\nEdge cases: travel across time zones, and days with no logs.",
      "nice",
      "M",
      "open",
      null,
      at(-2),
    ],
    [
      newId(),
      "Reminder notification copy",
      'Short, friendly push copy for the evening nudge. Example: "Two glasses to go — you\'re close."',
      "nice",
      "S",
      "open",
      null,
      at(-2, -6),
    ],
    [
      newId(),
      "Apple Health Export",
      "Write completed days to Apple Health as dietary water. Needs a native wrapper or a HealthKit bridge.",
      "later",
      "L",
      "open",
      null,
      at(-1),
    ],
    [newId(), "Pick the accent palette", "Settled on a calm blue for the ring with one warm accent on the log button.", "must", "S", "done", null, at(-7)],
  ];
  const ideas: Idea[] = ideaSeed.map(([id, title, description, priority, effort, status, promoted, ts]) => ({
    id,
    project_id: projectId,
    title,
    description_md: description,
    priority: priority as Idea["priority"],
    effort: effort as Idea["effort"],
    status: status as Idea["status"],
    promoted_card_id: promoted,
    created_at: ts,
    updated_at: ts,
  }));

  const cardSeed: Array<[string, string, string, string, string, number, string[], string]> = [
    [cardScaffold, "Set up project scaffold", "Vite + React + TypeScript, Tailwind CSS, and a cloud workspace.", col.done, msMvp, 1, ["setup"], at(-9)],
    [cardCounter, "Build daily ounce counter UI", "The ring, the glass button, and today's total.", col.done, msMvp, 2, ["ui"], at(-8)],
    [cardGoal, "Daily goal calculator", goalDescription, col.progress, msMvp, 1, ["logic"], at(-3)],
    [cardSmallScreens, "Test on small screens (320px)", "Check the ring, button, and log list on the narrowest phones.", col.testing, msMvp, 1, ["qa"], at(-1)],
    [cardStreak, "Streak logic", "Count consecutive goal days and handle time zones.", col.backlog, msV11, 1, ["logic"], at(-2)],
    [cardReminders, "Reminder notifications", "Ask for permission, then schedule one evening nudge.", col.backlog, msV11, 2, ["notifications"], at(-1)],
    [cardHealth, "Apple Health export", "Bridge completed days into Apple Health as dietary water.", col.backlog, msV11, 3, ["integration"], at(-1, -8)],
    [cardDarkMode, "Dark mode polish", "Tune ring contrast and button states for the dark theme.", col.backlog, msPolish, 4, ["ui"], at(0, -10)],
  ];
  const cards: KanbanCard[] = cardSeed.map(([id, title, description, columnId, milestoneId, position, tags, ts]) => ({
    id,
    project_id: projectId,
    column_id: columnId,
    milestone_id: milestoneId,
    title,
    description_md: description,
    position,
    tags,
    created_at: ts,
    updated_at: ts,
  }));

  const item = (
    id: string,
    checklistId: string,
    parentId: string | null,
    label: string,
    isDone: boolean,
    sortOrder: number,
    children: ChecklistItemNode[] = [],
  ): ChecklistItemNode => ({
    id,
    checklist_id: checklistId,
    parent_id: parentId,
    label,
    is_done: isDone,
    sort_order: sortOrder,
    created_at: createdAt,
    updated_at: updatedAt,
    children,
  });

  const launchSetup = newId();
  const launchCounter = newId();
  const launchReminder = newId();
  const launchDeploy = newId();
  const subPermission = newId();
  const subNudge = newId();
  const bugSlow = newId();
  const bugRing = newId();
  const bugEmpty = newId();

  const checklists: ChecklistWithItems[] = [
    {
      id: listLaunch,
      project_id: projectId,
      title: "Launch prep",
      position: 1,
      created_at: createdAt,
      updated_at: updatedAt,
      items: [
        item(launchSetup, listLaunch, null, "Set up the local project", true, 1),
        item(launchCounter, listLaunch, null, "Build daily ounce counter UI", true, 2),
        item(launchReminder, listLaunch, null, "Add reminder notification", false, 3, [
          item(subPermission, listLaunch, launchReminder, "Request notification permission", false, 1),
          item(subNudge, listLaunch, launchReminder, "Schedule the 9am nudge", false, 2),
        ]),
        item(launchDeploy, listLaunch, null, "Write README and deploy to Cloudflare", false, 4),
      ],
    },
    {
      id: listBugBash,
      project_id: projectId,
      title: "Bug bash",
      position: 2,
      created_at: createdAt,
      updated_at: updatedAt,
      items: [
        item(bugSlow, listBugBash, null, "Logging a glass on a slow connection still feels instant", false, 1),
        item(bugRing, listBugBash, null, "Check the ring on a 320px screen", false, 2),
        item(bugEmpty, listBugBash, null, "Test the empty state for a brand-new day", false, 3),
      ],
    },
  ];

  const fileId = newId();
  const fileTitle = "hydration-copy-notes.md";
  const fileMime = "text/markdown";
  const bytes = new TextEncoder().encode(notes);
  const fileResource: Resource = {
    id: fileId,
    project_id: projectId,
    kind: "file",
    title: fileTitle,
    url_or_path: `${projectId}/${fileId}`,
    mime_type: fileMime,
    size_bytes: bytes.byteLength,
    created_at: at(0, -2),
  };

  const resources: Resource[] = [
    fileResource,
    {
      id: newId(),
      project_id: projectId,
      kind: "link",
      title: "Supabase docs",
      url_or_path: "https://supabase.com/docs",
      mime_type: "",
      size_bytes: 0,
      created_at: at(0, -1),
    },
    {
      id: newId(),
      project_id: projectId,
      kind: "link",
      title: "MDN: Notifications API",
      url_or_path: "https://developer.mozilla.org/en-US/docs/Web/API/Notifications_API",
      mime_type: "",
      size_bytes: 0,
      created_at: at(0, -1),
    },
  ];

  return {
    workspace: {
      project,
      columns,
      inbox,
      prompts,
      milestones,
      ideas,
      cards,
      checklists,
      resources,
    },
    file: {
      resource: fileResource,
      title: fileTitle,
      mime: fileMime,
      bytes,
    },
  };
}
