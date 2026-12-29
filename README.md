# DevPad

**A free, open-source project development tracker for developers and vibe coders.**

[![CI](https://github.com/NOTAM-bobk/devpad/actions/workflows/ci.yml/badge.svg)](https://github.com/NOTAM-bobk/devpad/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-marigold.svg)](LICENSE)

DevPad keeps everything you need while building a side project in one workspace: a quick-capture inbox, a versioned prompt library, a Kanban board with a milestone timeline, a feature idea backlog, nested checklists, and project files. Capture a thought in one second. Turn it into an idea, prompt, card, or task in one click. Export the whole project as Markdown, JSON, or an AI-ready brief, and import a backup as a new project.

It runs as a single Cloudflare Worker with D1, and installs as a **local-first PWA**: after one visit, the app shell, your workspace, and stored files work without a connection. Offline edits queue on the device and sync automatically when you reconnect. One command deploys it to your own Cloudflare account. No servers to manage. No extra services to enable. No accounts for your users in V1.

> Built from the DevPad product requirements document (PRD) for a solo-first project tracker. See [Decisions from the PRD](#decisions-from-the-prd) for how the open questions were resolved.

---

## Screenshots

| Projects dashboard | Kanban board |
| --- | --- |
| ![Projects dashboard](docs/screenshots/dashboard.png) | ![Kanban board](docs/screenshots/board.png) |

| Milestone timeline | Feature ideas |
| --- | --- |
| ![Milestone timeline](docs/screenshots/timeline.png) | ![Feature ideas](docs/screenshots/ideas.png) |

| Prompt library | Checklists |
| --- | --- |
| ![Prompt library](docs/screenshots/prompts.png) | ![Checklists](docs/screenshots/checklists.png) |

| Files and resources | Dark theme |
| --- | --- |
| ![Files and resources](docs/screenshots/files.png) | ![Dark theme board](docs/screenshots/board-dark.png) |

| Mobile board | Mobile dashboard |
| --- | --- |
| ![Mobile board](docs/screenshots/mobile-board.png) | ![Mobile dashboard](docs/screenshots/mobile-dashboard.png) |

---

## Features

### Projects dashboard

- Create, edit, archive, restore, and delete projects. Each project has a summary, status (`idea`, `building`, `paused`, `shipped`, `archived`), tech stack, and tags.
- Project cards show live progress (board cards done + checklist items checked), status filter pills, tag filter, sort order, and a search box that opens global search.
- **Load sample project** seeds a complete demo project ("Water Intake Tracker App") so you can explore every feature in a few seconds.

### Inbox and quick capture

- Global inbox plus a per-project inbox for loose notes.
- **Quick capture** from anywhere with `Ctrl/⌘ K` (sidebar button, desktop shortcut, or the mobile `+` button). Pick a project or leave it in the global inbox.
- Convert any capture with one click into an **Idea**, **Prompt**, **Board card**, or **Checklist item**. The item type hint is detected from the text and can be edited.

### Prompt library

- Store prompts with title, body, tags, and target tool (for example Claude Code, Cursor, v0).
- **Versioning**: edit in place or "Save as new version". Browse old versions, view them, and copy any version.
- `{{variable}}` placeholders are detected. **Fill & copy** opens a small form for the values, then copies the finished prompt.
- One-click copy, Markdown preview with syntax highlighting, tag filter, and search.

### Roadmap: Kanban board and timeline

- **Board** with drag and drop (mouse, touch, and keyboard) built on dnd-kit.
- **Customizable columns**: add, rename, reorder, delete, and mark a column as the "done" column. New projects start with Backlog, Next up, In progress, Testing, and Done.
- Cards have Markdown description, tags, and an optional milestone. Add cards inline, edit them in a dialog, delete them.
- **Timeline** view: milestones with start and target dates on a Gantt-style progress chart. Milestones show dates, description, completion progress, and assigned cards. Reorder milestones, add or edit them, and assign cards from the card dialog.

### Feature ideas

- Priority (`must`, `nice`, `later`), effort (`S`, `M`, `L`), and status (`open`, `on the board`, `done`, `dropped`).
- Filter by status and priority.
- **Promote to board** creates a Kanban card in one click and links the idea to it.

### Checklists

- Multiple named checklists per project.
- Nested sub-tasks, inline add, rename, reorder, delete, and collapse.
- Live progress for every checklist rolls up into the project progress bar.

### Files and resources

- Upload images, PDFs, text, and code files up to **10 MB**. Files are split into 256 KiB chunks and stored in your Cloudflare D1 database, so no R2 bucket or payment method is needed. Uploads count against your D1 storage and row limits: a 10 MB file uses 40 chunk rows plus one resource row, so move very large file collections to object storage if you outgrow D1.
- Preview images, PDFs, and text or code files in the app. Markdown files render as formatted Markdown. Download any file.
- Save external links with a title and notes.
- Rename, delete, and drag files onto the drop zone to upload.

### Search

- Global search (`/` or the sidebar Search link) across projects, prompts, ideas, cards, checklist items, and inbox notes (including the global inbox), with snippets and highlighted matches.
- Filter by project and by tag. Type `#tag` in the search box as a shortcut for the tag filter.

### Export and import

- **Markdown bundle (.zip)**: one file per section plus the project overview. Good for docs repos and LLM context.
- **JSON backup**: the full project workspace with a schema version, UUIDs, and ISO timestamps.
- **AI brief**: a compact Markdown summary of the project for pasting into an AI assistant.
- Exports are built in the browser from the on-device workspace copy, so they work offline and always match what you see.
- **Import backup** (dashboard): choose a DevPad JSON backup to add it as a new project with fresh ids and a unique slug. Cards, prompts and versions, ideas, checklists and sub-tasks, inbox notes, and links are restored. Uploaded file bytes are not part of a JSON backup, so file entries are skipped and reported; links and all text are kept.

### Offline-first PWA

- **Install it as an app** from Chrome or Edge (the **Install app** button appears when the browser offers installation), or from Safari on iPhone and iPad via Share → Add to Home Screen. The manifest includes maskable icons and app shortcuts for Inbox and Search.
- **The app shell is precached** by a custom service worker (`pwa/sw-template.js`): pages, scripts, styles, and fonts load offline, and every client-side route falls back to the cached shell.
- **Your workspace lives on the device.** Projects, inbox, prompts, cards, ideas, checklists, and links are cached in IndexedDB, so every project opens and searches offline. Stored files (up to 40 per sync, 10 MB each) are prefetched into Cache Storage once you have visited online; previews and downloads then work offline too.
- **Offline writes are local-first.** Creating, editing, reordering, deleting, uploading files, converting inbox items, and importing backups all work with no connection. Each change is queued in a durable outbox and replayed to the Worker in order when you reconnect. Device-generated ids keep records stable across sync, and a per-mutation id makes retries safe: a request that arrives twice returns the stored result instead of applying twice.
- **Offline search and export.** Search runs against the on-device workspace, and Markdown zip, JSON backup, and AI brief exports are generated offline.
- **Sync feedback.** A banner shows offline, syncing, waiting, and rejected states. The sidebar (desktop) or header status icon (mobile) opens the **Offline & sync** panel with connection state, pending count, last sync time, saved projects, an install button, and details for any change the server rejected. **Saved on this device** means everything on the device matches the server; queued edits show **waiting to sync** until they are replayed.
- **How to test offline:** load the deployed app online once, wait for the status to read **Saved on this device**, then turn off network access (or use DevTools → Network → Offline) and reload. Open projects, edit, upload a small file, search, export, then reconnect and press **Sync now** (or wait for the automatic sync on reconnect/focus).
- **Limits:** the offline cache is per browser and per origin; clearing site data removes the local copy (the server copy stays). Use one device at a time for editing; there is no field-level conflict merge yet. The sample-project loader needs a connection because it generates seed data on the server.

### Experience

- Light, dark, and system themes. The choice is saved in the browser.
- Responsive layout: sidebar on desktop, bottom navigation and a floating capture button on mobile.
- Accessible primitives from Radix UI, visible focus rings, keyboard-friendly drag and drop, labeled controls, and reduced-motion support.
- Friendly empty states, optimistic updates, and toast feedback everywhere.

---

## Tech stack

| Layer | Choice |
| --- | --- |
| UI | React 19, Vite 8, TypeScript 7, Tailwind CSS v4 |
| Components | Radix UI primitives, lucide-react, sonner (toasts), TanStack Query v5 (data and optimistic updates) |
| Drag and drop | dnd-kit (`@dnd-kit/core`, `@dnd-kit/sortable`) |
| Markdown | react-markdown, remark-gfm, rehype-highlight |
| Routing | React Router 7 |
| API | Hono on Cloudflare Workers, zod validation |
| Storage | Cloudflare D1 (SQLite) for data and uploads (files stored as 256 KiB BLOB chunks) |
| Offline | Web App Manifest, custom service worker (Vite plugin precache), IndexedDB local store, Cache Storage for file bytes, ordered outbox sync |
| Export | fflate (zip), shared builders used by both the Worker and the browser |
| Tooling | Cloudflare Vite plugin, `cf` CLI, Vitest with `@cloudflare/vitest-plugin` (API tests run inside workerd against a real D1 binding) |
| Fonts | Bricolage Grotesque, Instrument Sans, JetBrains Mono (self-hosted via Fontsource) |

---

## Quick start

Requirements: Node.js 22.19 or newer (Node 24 LTS recommended) and npm.

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. `npm run dev` starts the Cloudflare Vite plugin through `cf dev`. It runs the Worker, the SPA, and a local D1 simulator in one process. Local state is stored in `.cloudflare/state`.

Useful scripts:

| Script | What it does |
| --- | --- |
| `npm run dev` | Start the local dev server on port 3000 |
| `npm run build` | Production build to `dist/` (client assets plus Worker bundle) |
| `npm run deploy:dry` | Full build and deploy validation without uploading |
| `npm run deploy` | Build and deploy to Cloudflare |
| `npm run typecheck` | Generate Worker types and run `tsc --noEmit` |
| `npm test` | Run the API integration test in workerd |
| `npm run types` | Regenerate `.cloudflare/types/index.d.ts` from `cloudflare.config.ts` |
| `npm run preview` | Serve the built client with `vite preview` |

---

## Deploy to Cloudflare

DevPad deploys as one Worker named `devpad` that serves the SPA and the `/api/*` routes. The D1 binding is declared in [`cloudflare.config.ts`](cloudflare.config.ts). No R2 bucket is needed: uploaded files are stored in D1.

1. Log in to Cloudflare, or set an API token:

   ```bash
   npx cf auth login
   # or
   export CLOUDFLARE_API_TOKEN=...   # token that can deploy Workers and create D1 databases
   ```

2. Build and deploy:

   ```bash
   npm run deploy
   ```

   `cf deploy` runs the production build, uploads assets and the Worker, and provisions missing resources automatically (`--provision` is on by default):
   - D1 database: `devpad-db`, bound as `DB`
   - Worker: `devpad`, served at `https://devpad.<your-subdomain>.workers.dev`

3. Open the printed URL. The first API request creates the tables (`worker/schema.ts`), so there is no separate migration step. `migrations/0001_init.sql` is a reference copy of the schema for manual use.

Check a deploy without uploading anything:

```bash
npm run deploy:dry
```

### Deploy from Cloudflare Workers Builds

Connect the repository in the Cloudflare dashboard and keep the default commands:

- Build command: `npx cf build`
- Deploy command: `npx cf deploy --prebuilt`

The first deploy creates the `devpad-db` D1 database if it does not exist. No R2 bucket is needed because uploaded files are stored in D1.

### Deploy from GitHub Actions (optional)

Add a repository secret named `CLOUDFLARE_API_TOKEN`, then add a deploy workflow or step that runs `npm ci && npm run deploy` on `main`. `npm run deploy:dry` works without credentials and is a good pull request check.

### Local Cloudflare bindings

`cloudflare.config.ts` uses the `cf` CLI config format (`import { bindings, defineConfig } from "cf/config"`). `npm run typecheck` and `npm run types` generate `.cloudflare/types/index.d.ts`, so the `Env` type is derived from the same config. Generated types are not committed.

---

## How it works

```text
Browser (React SPA + service worker)
   │  writes → local store (IndexedDB) → outbox → replay when online
   │  reads  → cache-first when offline, Worker when online
   ▼
Cloudflare Worker (Hono)
   ├── /api/*            JSON API, zod validation, export + import builders,
   │                     replay-safe writes (X-DevPad-Mutation-Id)
   └── env.DB  (D1)      projects, board, prompts, ideas, checklists, links,
                         uploaded files (256 KiB BLOB chunks), mutations
Static assets (dist/client) are served by the same Worker; unknown paths fall
back to index.html so client-side routes work on refresh.
```

- `cloudflare.config.ts` sends `/api/*` to the Worker first and serves everything else as static assets with single-page-application fallback.
- `src/lib/api.ts` is local-first: every read and write goes through the in-browser engine in `src/lib/offline/` (`local-api.ts` applies the change to IndexedDB and returns the matching HTTP request). When online, `sync.ts` replays queued requests in order and refreshes the cache from the Worker; when offline, the same UI keeps working without special cases.
- Mutations carry an optional client-generated id for new records (accepted by the create/convert/promote/upload routes) and an `X-DevPad-Mutation-Id` header. The Worker stores successful JSON responses in the `mutations` table and replays them on retries; network and 5xx failures keep the queue, while permanent 4xx rejections are removed and shown in the sync panel so one bad edit cannot block the rest.
- The service worker (`pwa/sw-template.js`, emitted as `/sw.js` by a small plugin in `vite.config.ts`) precaches the built shell and hashed assets, serves navigations network-first with a cached shell fallback, serves stored files from Cache Storage first, and ignores other `/api/*` requests so the app's local-first layer handles them. Registration and the install prompt live in `src/lib/pwa.ts` and only register in production builds.
- The Worker applies the schema lazily once per isolate (`ensureSchema`) so fresh deployments and fresh local states just work.
- Deletes clean up related data and stored file chunks through SQL foreign keys (`ON DELETE CASCADE`) plus explicit deletes, so removing a file or a project leaves nothing behind.
- Progress is computed on the server: board cards in columns marked "done" plus checked checklist items, over the total of active cards and checklist items.

---

## Data model and MCP readiness

Every record uses a UUID text id and ISO-8601 UTC timestamps (`created_at`, `updated_at`). The JSON API and exports use snake_case keys. These properties make the data easy to wrap in an MCP server or sync tool later without schema changes.

| Table | Key fields |
| --- | --- |
| `projects` | `name`, `slug` (unique), `summary`, `status`, `tech_stack`, `tags`, `color` |
| `board_columns` | `project_id`, `name`, `position`, `is_done` |
| `inbox_items` | `project_id` (nullable for global inbox), `content`, `item_type_hint` |
| `prompts` | `project_id`, `title`, `body`, `tags`, `target_tool`, `version`, `parent_prompt_id` |
| `milestones` | `project_id`, `title`, `description`, `start_date`, `target_date`, `sort_order` |
| `ideas` | `project_id`, `title`, `description_md`, `priority`, `effort`, `status`, `promoted_card_id` |
| `kanban_cards` | `project_id`, `column_id`, `milestone_id`, `title`, `description_md`, `position`, `tags` |
| `checklists` | `project_id`, `title`, `position` |
| `checklist_items` | `checklist_id`, `parent_id` (nullable for sub-tasks), `label`, `is_done`, `sort_order` |
| `resources` | `project_id`, `kind` (`file` or `link`), `title`, `url_or_path`, `mime_type`, `size_bytes` |
| `file_chunks` | `resource_id`, `idx`, `data` (BLOB; uploaded files in 256 KiB chunks) |
| `mutations` | `id` (client mutation id), `status`, `response` (cached JSON), `created_at` for replay-safe offline writes |

Lists such as tags and tech stack are stored as JSON arrays in text columns.

---

## API overview

All routes live under `/api`. Errors use `{ "error": { "message": "..." } }`.

| Method and path | Purpose |
| --- | --- |
| `GET /api/health` | Health check |
| `GET /api/projects` | List project summaries with counts and progress |
| `POST /api/projects` | Create a project with default board columns |
| `POST /api/sample-project` | Create the demo project with sample data and files |
| `GET /api/projects/:id` | Full workspace: project, columns, cards, milestones, ideas, prompts, checklists, inbox, resources, counts |
| `PATCH /api/projects/:id` | Update, archive, or restore a project |
| `DELETE /api/projects/:id` | Delete a project and its files |
| `GET /api/inbox` | Global inbox items |
| `POST /api/inbox` | Quick capture (optional `project_id`) |
| `PATCH /api/inbox/:id` | Edit a capture |
| `DELETE /api/inbox/:id` | Delete a capture |
| `POST /api/inbox/:id/convert` | Convert to `idea`, `prompt`, `card`, or `checklist` (optional result ids such as `prompt_id`, `card_id`, `idea_id`, `new_checklist_id`, `checklist_item_id`) |
| `POST /api/projects/:projectId/prompts` | Create a prompt |
| `PATCH /api/prompts/:id` | Edit a prompt |
| `POST /api/prompts/:id/versions` | Save a new version of a prompt |
| `DELETE /api/prompts/:id` | Delete a prompt and all of its versions |
| `POST /api/projects/:projectId/columns` | Add a board column |
| `PATCH /api/columns/:id` | Rename a column or change its done flag |
| `POST /api/columns/:id/move` | Move a column left or right |
| `DELETE /api/columns/:id` | Delete a column (cards move to another column) |
| `POST /api/projects/:projectId/milestones` | Add a milestone |
| `PATCH /api/milestones/:id` | Edit a milestone |
| `DELETE /api/milestones/:id` | Delete a milestone (cards stay, unassigned) |
| `PUT /api/projects/:projectId/milestones/order` | Reorder milestones |
| `POST /api/projects/:projectId/cards` | Create a card |
| `PATCH /api/cards/:id` | Edit a card |
| `DELETE /api/cards/:id` | Delete a card |
| `POST /api/projects/:projectId/cards/reorder` | Move or reorder cards across columns |
| `POST /api/projects/:projectId/ideas` | Create an idea |
| `PATCH /api/ideas/:id` | Edit an idea |
| `POST /api/ideas/:id/promote` | Promote an idea to a board card |
| `DELETE /api/ideas/:id` | Delete an idea |
| `POST /api/projects/:projectId/checklists` | Create a checklist |
| `PATCH /api/checklists/:id` | Rename a checklist |
| `DELETE /api/checklists/:id` | Delete a checklist |
| `POST /api/checklists/:id/items` | Add an item or sub-task (`parent_id`) |
| `PATCH /api/checklist-items/:id` | Rename or check an item |
| `DELETE /api/checklist-items/:id` | Delete an item and its sub-tasks |
| `POST /api/checklist-items/:id/move` | Reorder an item or change its parent |
| `POST /api/projects/:projectId/resources/upload` | Upload a file (multipart `file`, max 10 MB) |
| `POST /api/projects/:projectId/resources/link` | Add an external link |
| `PATCH /api/resources/:id` | Rename a resource or edit a link |
| `DELETE /api/resources/:id` | Delete a resource and its stored file |
| `GET /api/resources/:id/file` | Serve a stored file (`?download=1` forces download) |
| `GET /api/search?q=&project_id=&tag=` | Search across all entity types |
| `GET /api/projects/:id/export?format=json\|zip\|brief` | JSON backup, Markdown zip, or AI brief |
| `POST /api/import` | Import a JSON backup (`devpad.export.v1` or `devpad.import.v1`) as a new project |

Offline and API clients can send an optional client-supplied `id` when creating projects, columns, milestones, cards, prompts (and versions), prompt families, ideas, checklists, checklist items, inbox items, links, conversions, promotions, and uploads (multipart field `id`). Mutating requests may send `X-DevPad-Mutation-Id: <8–80 chars>`; a repeated id returns the stored response with `X-DevPad-Replay: 1` instead of writing twice.

---

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl/⌘ K` | Open quick capture |
| `/` | Open search (when not typing in a field) |
| `?` | Open the keyboard shortcut list (when not typing in a field) |
| `Enter` | Add an item in inline composers (cards, tasks, inbox) |
| `Esc` | Close dialogs and popovers |
| `Tab`, arrows, `Space` | Move cards and checklist items with the keyboard on their drag handles or reorder buttons |

---

## Testing

```bash
npm run typecheck
npm test
npm run build
```

`tests/api.test.ts` runs a full workflow inside workerd with a real local D1 binding: create a project, capture and convert inbox items, save prompt versions, manage board columns, cards, and milestones, promote an idea, nest and reorder checklist items, upload, preview, and download files, search, export JSON, Markdown zip, and the AI brief, then delete the project. It uploads and downloads a 10 MB file to cover the chunked storage, checks that larger files are rejected, checks that deleting a file or project removes its stored chunks, and checks that a file with missing or mismatched stored data returns a clear error instead of a broken download. It also checks that non-JSON and cross-site writes are rejected (415 and 403), that the API sends baseline security headers, and that search covers the global inbox and `#tag` filters.

The second test covers offline sync primitives: device-supplied ids for projects, columns, inbox conversions, prompt versions, ideas, promoted cards, milestones, checklists, nested items, links, and uploads; replaying the same `X-DevPad-Mutation-Id` returns the stored response without a duplicate; JSON export → import as a new project with remapped ids, unique slug, and skipped file entries; and envelope import (used by queued offline imports) preserves ids, nested checklist item ids, prompt version parents, and card/idea links.

For the offline/PWA flow itself, test in a production build (`npm run build && npm run preview`, or the deployed site) because the service worker is only registered in production. Load online once, wait for **Saved on this device**, then use DevTools offline mode: reload, edit, upload, search, export, reconnect, and press **Sync now**.

---

## Project structure

```text
cloudflare.config.ts        Worker, assets, and D1 binding (cf config)
worker/
  index.ts                  Hono app, CSRF guard, replay-safe mutation middleware, route mounting
  schema.ts                 D1 schema and lazy ensureSchema
  routes/                   projects, inbox, prompts, roadmap, ideas,
                            checklists, resources, search, export, import
  lib/                      db helpers, file chunk store, mappers, validation,
                            sample project data
shared/
  types.ts                  Types shared by the Worker and the SPA
  export.ts                 JSON, Markdown zip, and AI brief builders (Worker + browser)
  import.ts                 Backup parser/normalizer with id remapping (Worker + browser)
pwa/sw-template.js         Service worker source (precache list injected at build time)
public/                     Favicon, PWA manifest and icons, static headers (_headers)
src/
  pages/                    Dashboard, project workspace tabs, global inbox, search
  components/               Layout, board, timeline, dialogs, prompt viewer,
                            OfflineCenter, ShortcutsDialog, UI kit
  lib/                      Local-first API client, queries, optimistic mutations, utilities
  lib/offline/              IndexedDB store, local API engine, sync engine, file cache
  lib/pwa.ts                Service worker registration and install prompt state
  hooks/                    Theme, debounced value, offline/PWA hooks, blob URLs
tests/api.test.ts           End-to-end API and sync-primitive tests in workerd
migrations/0001_init.sql    Reference schema
docs/                       Product requirements (PRD.pdf) and UI screenshots
.github/workflows/ci.yml    Typecheck, test, build on push and pull request
```

---

## Security and V1 scope

- **Zero-auth single user.** This is the V1 decision from the PRD. Anyone who can reach the deployed URL can read and write data. For personal use, keep the URL private or put Cloudflare Access in front of it. Start a new project or add authentication before you open it to a team or the public.
- Writes are protected against cross-site requests: JSON routes require `Content-Type: application/json` (uploads use multipart), and mutating requests with a cross-site `Sec-Fetch-Site` header get `403`. When `Sec-Fetch-Site` is absent (older clients), a present `Origin` is compared with the request host (and `X-Forwarded-Host`) instead. Non-browser clients that send neither header still work. The service worker never handles non-GET requests.
- API responses send `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, and `Permissions-Policy` headers. `public/_headers` adds the same baseline headers to static assets on Cloudflare.
- Uploads are limited to 10 MB. Files are stored as 256 KiB chunks in D1 and served with `X-Content-Type-Options: nosniff`; only images and PDFs are served with their own content type, everything else is served as plain text.
- There is no telemetry, no analytics, and no third-party runtime service. Fonts and assets are self-hosted.
- Offline data lives in the browser's IndexedDB and Cache Storage for this origin. The service worker only precaches first-party build assets and stored files from `/api/resources/:id/file`; it does not cache other API responses or cross-origin requests. Purging site data signs the device out of its local copy without affecting the server copy.

---

## Decisions from the PRD

| Open question | Decision |
| --- | --- |
| Authentication in V1 | Zero-auth, single-user, as the PRD recommends for V1. The schema has no user table yet; add auth and `user_id` columns when teams arrive. |
| License | MIT |
| Default board columns | Backlog, Next up, In progress, Testing, Done. Fully editable. |
| Upload limit | 10 MB per file (images, PDF, text, code, Markdown). |
| Exports | JSON backup, Markdown zip, and a copy-ready AI brief. |
| Hosting | Cloudflare Workers + D1 in one deployable unit. Uploaded files are stored as BLOB chunks in D1, so no R2 bucket or payment method is needed. DevPad targets Cloudflare, so the optional Docker Compose path from the PRD is not included. |
| Environment variables | None required. `.env.example` lists the one optional variable for non-interactive deploys. |

---

## Roadmap ideas

- Authentication and shared workspaces
- An MCP server that exposes projects, prompts, and cards to AI coding tools
- File attachments on cards and prompts
- Recurring reminders and due dates
- Conflict resolution and background sync for edits made on two devices at once
- Full-workspace backup (all projects in one file), beyond per-project JSON import

---

## License

[MIT](LICENSE) © 2026 Christopher Columbus

Built with React, Hono, and Cloudflare Workers and D1.
