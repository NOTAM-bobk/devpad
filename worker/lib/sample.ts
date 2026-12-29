// Seeds the walkthrough project from the PRD: "Water Intake Tracker App".

import { DEFAULT_COLUMNS } from "../../shared/types";
import { uniqueSlug } from "./slug";
import { newId } from "./util";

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
  "Write SQLite migrations for a hydration tracker on Cloudflare D1.",
  "",
  "Tables:",
  "- logs (id, user_id, ounces, logged_at)",
  "- goals (id, user_id, daily_goal_oz, created_at)",
  "",
  "Use TEXT ids (UUID) and ISO-8601 timestamps. Add an index on logs(user_id, logged_at).",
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

export async function createSampleProject(db: D1Database, files: R2Bucket | undefined): Promise<string> {
  const now = Date.now();
  const at = (days: number, hours = 0): string => new Date(now + days * DAY + hours * HOUR).toISOString();
  const day = (days: number): string => new Date(now + days * DAY).toISOString().slice(0, 10);

  const projectId = newId();
  const slug = await uniqueSlug(db, "Water Intake Tracker App");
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

  const stmts: D1PreparedStatement[] = [];

  stmts.push(
    db
      .prepare(
        `INSERT INTO projects (id, name, slug, summary, status, tech_stack, tags, color, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        projectId,
        "Water Intake Tracker App",
        slug,
        "Simple mobile-first web app to log daily hydration, one glass at a time.",
        "building",
        JSON.stringify(["React", "Vite", "Tailwind CSS", "Cloudflare Workers", "D1"]),
        JSON.stringify(["health", "mobile-first", "side-project"]),
        "teal",
        createdAt,
        updatedAt,
      ),
  );

  const columnDefs: Array<[string, string, number, boolean]> = [
    [col.backlog, DEFAULT_COLUMNS[0].name, 1, DEFAULT_COLUMNS[0].is_done],
    [col.next, DEFAULT_COLUMNS[1].name, 2, DEFAULT_COLUMNS[1].is_done],
    [col.progress, DEFAULT_COLUMNS[2].name, 3, DEFAULT_COLUMNS[2].is_done],
    [col.testing, DEFAULT_COLUMNS[3].name, 4, DEFAULT_COLUMNS[3].is_done],
    [col.done, DEFAULT_COLUMNS[4].name, 5, DEFAULT_COLUMNS[4].is_done],
  ];
  for (const [id, name, position, isDone] of columnDefs) {
    stmts.push(
      db
        .prepare("INSERT INTO board_columns (id, project_id, name, position, is_done, created_at) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(id, projectId, name, position, isDone ? 1 : 0, createdAt),
    );
  }

  const inboxSeed: Array<[string, string, string, string]> = [
    [
      newId(),
      "Try a circular progress ring that fills blue with each glass logged.",
      "idea",
      at(0, -2),
    ],
    [
      newId(),
      "Prompt draft: design a calm hydration dashboard with one large ring and a quick-add glass button. Keep the copy short and encouraging.",
      "prompt",
      at(0, -5),
    ],
    [
      newId(),
      "https://developer.mozilla.org/en-US/docs/Web/API/Notifications_API — use this for the reminder notification",
      "link",
      at(-1),
    ],
  ];
  for (const [id, content, hint, ts] of inboxSeed) {
    stmts.push(
      db
        .prepare("INSERT INTO inbox_items (id, project_id, content, item_type_hint, created_at) VALUES (?, ?, ?, ?, ?)")
        .bind(id, projectId, content, hint, ts),
    );
  }

  const promptSeed: Array<[string, string, string, string[], string, number, string | null, string, string]> = [
    [promptUiRoot, "Hydration dashboard UI", uiPromptV1, ["ui", "v1"], "Cursor", 1, null, at(-6), at(-6)],
    [promptUiV2, "Hydration dashboard UI", uiPromptV2, ["ui", "v1"], "Cursor", 2, promptUiRoot, at(-6), at(0, -3)],
    [promptSchema, "D1 schema for hydration logs", schemaPrompt, ["database", "d1"], "Claude", 1, null, at(-5), at(-4)],
    [promptCoach, "Friendly coach system prompt", coachPrompt, ["system", "copy"], "Claude", 1, null, at(-4), at(-4)],
  ];
  for (const [id, title, body, tags, tool, version, parent, created, updated] of promptSeed) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO prompts (id, project_id, title, body, tags, target_tool, version, parent_prompt_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, projectId, title, body, JSON.stringify(tags), tool, version, parent, created, updated),
    );
  }

  const milestoneSeed: Array<[string, string, string, string | null, string | null, number]> = [
    [msMvp, "MVP", "Core logging loop: goal, ring, and daily history.", day(-10), day(5), 1],
    [msV11, "V1.1", "Reminders, streaks, and Apple Health export.", day(7), day(21), 2],
    [msPolish, "Polish", "Empty states, motion, and an accessibility pass.", day(22), day(30), 3],
    [msLaunch, "Launch", "Ship on Product Hunt and r/SideProject.", day(31), day(38), 4],
  ];
  for (const [id, title, description, start, target, order] of milestoneSeed) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO milestones (id, project_id, title, description, start_date, target_date, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, projectId, title, description, start, target, order, createdAt, updatedAt),
    );
  }

  const goalDescription = [
    "Ask for weight and activity level, then suggest a daily ounce goal. Keep the formula simple:",
    "",
    "- Baseline: **weight (lb) ÷ 2** ounces",
    "- Add 12 oz per 30 minutes of exercise",
    "",
    "Show the result as an editable number so people can override it.",
  ].join("\n");

  const ideaSeed: Array<[string, string, string, string, string, string, string | null, string]> = [
    [
      newId(),
      "Daily Goal Calculator",
      goalDescription,
      "must",
      "S",
      "promoted",
      cardGoal,
      at(-3),
    ],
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
    [
      newId(),
      "Pick the accent palette",
      "Settled on a calm blue for the ring with one warm accent on the log button.",
      "must",
      "S",
      "done",
      null,
      at(-7),
    ],
  ];
  for (const [id, title, description, priority, effort, status, promoted, ts] of ideaSeed) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO ideas (id, project_id, title, description_md, priority, effort, status, promoted_card_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, projectId, title, description, priority, effort, status, promoted, ts, ts),
    );
  }

  const cardSeed: Array<[string, string, string, string, string, number, string[], string]> = [
    [
      cardScaffold,
      "Set up project scaffold",
      "Vite + React + TypeScript, Tailwind CSS, and a Worker with a D1 database.",
      col.done,
      msMvp,
      1,
      ["setup"],
      at(-9),
    ],
    [
      cardCounter,
      "Build daily ounce counter UI",
      "The ring, the glass button, and today's total.",
      col.done,
      msMvp,
      2,
      ["ui"],
      at(-8),
    ],
    [cardGoal, "Daily goal calculator", goalDescription, col.progress, msMvp, 1, ["logic"], at(-3)],
    [
      cardSmallScreens,
      "Test on small screens (320px)",
      "Check the ring, button, and log list on the narrowest phones.",
      col.testing,
      msMvp,
      1,
      ["qa"],
      at(-1),
    ],
    [
      cardStreak,
      "Streak logic",
      "Count consecutive goal days and handle time zones.",
      col.backlog,
      msV11,
      1,
      ["logic"],
      at(-2),
    ],
    [
      cardReminders,
      "Reminder notifications",
      "Ask for permission, then schedule one evening nudge.",
      col.backlog,
      msV11,
      2,
      ["notifications"],
      at(-1),
    ],
    [
      cardHealth,
      "Apple Health export",
      "Bridge completed days into Apple Health as dietary water.",
      col.backlog,
      msV11,
      3,
      ["integration"],
      at(-1, -8),
    ],
    [
      cardDarkMode,
      "Dark mode polish",
      "Tune ring contrast and button states for the dark theme.",
      col.backlog,
      msPolish,
      4,
      ["ui"],
      at(0, -10),
    ],
  ];
  for (const [id, title, description, columnId, milestoneId, position, tags, ts] of cardSeed) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO kanban_cards (id, project_id, column_id, milestone_id, title, description_md, position, tags, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, projectId, columnId, milestoneId, title, description, position, JSON.stringify(tags), ts, ts),
    );
  }

  stmts.push(
    db
      .prepare("INSERT INTO checklists (id, project_id, title, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(listLaunch, projectId, "Launch prep", 1, createdAt, updatedAt),
    db
      .prepare("INSERT INTO checklists (id, project_id, title, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(listBugBash, projectId, "Bug bash", 2, createdAt, updatedAt),
  );

  const launchSetup = newId();
  const launchCounter = newId();
  const launchReminder = newId();
  const launchDeploy = newId();
  const subPermission = newId();
  const subNudge = newId();
  const bugSlow = newId();
  const bugRing = newId();
  const bugEmpty = newId();

  const itemSeed: Array<[string, string, string | null, string, boolean, number]> = [
    [launchSetup, "Set up local D1 database", null, listLaunch, true, 1],
    [launchCounter, "Build daily ounce counter UI", null, listLaunch, true, 2],
    [launchReminder, "Add reminder notification", null, listLaunch, false, 3],
    [subPermission, "Request notification permission", launchReminder, listLaunch, false, 1],
    [subNudge, "Schedule the 9am nudge", launchReminder, listLaunch, false, 2],
    [launchDeploy, "Write README and deploy to Cloudflare", null, listLaunch, false, 4],
    [bugSlow, "Logging a glass on a slow connection still feels instant", null, listBugBash, false, 1],
    [bugRing, "Check the ring on a 320px screen", null, listBugBash, false, 2],
    [bugEmpty, "Test the empty state for a brand-new day", null, listBugBash, false, 3],
  ];
  for (const [id, label, parentId, checklistId, isDone, order] of itemSeed) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO checklist_items (id, checklist_id, parent_id, label, is_done, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, checklistId, parentId, label, isDone ? 1 : 0, order, createdAt, updatedAt),
    );
  }

  const linkResources: Array<[string, string]> = [
    ["Cloudflare D1 docs", "https://developers.cloudflare.com/d1/"],
    ["MDN: Notifications API", "https://developer.mozilla.org/en-US/docs/Web/API/Notifications_API"],
  ];
  for (const [title, url] of linkResources) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO resources (id, project_id, kind, title, url_or_path, mime_type, size_bytes, created_at)
           VALUES (?, ?, 'link', ?, ?, '', 0, ?)`,
        )
        .bind(newId(), projectId, title, url, at(0, -1)),
    );
  }

  // Seed one text file in R2 so file preview and download can be tried right away.
  if (files) {
    try {
      const resourceId = newId();
      const key = `${projectId}/${resourceId}`;
      const bytes = new TextEncoder().encode(notes);
      await files.put(key, bytes, { httpMetadata: { contentType: "text/markdown; charset=utf-8" } });
      stmts.push(
        db
          .prepare(
            `INSERT INTO resources (id, project_id, kind, title, url_or_path, mime_type, size_bytes, created_at)
             VALUES (?, ?, 'file', ?, ?, ?, ?, ?)`,
          )
          .bind(resourceId, projectId, "hydration-copy-notes.md", key, "text/markdown", bytes.byteLength, at(0, -2)),
      );
    } catch (error) {
      console.error(JSON.stringify({ message: "Sample file upload skipped", error: String(error) }));
    }
  }

  await db.batch(stmts);
  return projectId;
}
