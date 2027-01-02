# DevPad

**A free, open-source project development tracker for developers and vibe coders.**

[![CI](https://github.com/NOTAM-bobk/devpad/actions/workflows/ci.yml/badge.svg)](https://github.com/NOTAM-bobk/devpad/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-marigold.svg)](LICENSE)

DevPad keeps everything you need while building a side project in one workspace: a quick-capture inbox, a versioned prompt library, a Kanban board with a milestone timeline, a feature idea backlog, nested checklists, and project files. Capture a thought in one second. Turn it into an idea, prompt, card, or task in one click. Export the whole project as Markdown, JSON, or an AI-ready brief, and import a backup as a new project.

It runs as a single Cloudflare Worker with a Supabase backend. People sign in with a **username and password**, and their projects, prompts, cards, checklists, notes, links, and files are saved to their account. DevPad is also a **local-first PWA**: after one visit, the app shell, workspace, and stored files work without a connection. Offline edits queue on the device and sync automatically when you reconnect.

> Built from the DevPad product requirements document (PRD) for a solo-first project tracker. See [Decisions from the PRD](#decisions-from-the-prd) for how the open questions were resolved.

---

## Screenshots

| Sign in / create account | Projects dashboard |
| --- | --- |
| ![Sign in to DevPad](docs/screenshots/auth.png) | ![Projects dashboard](docs/screenshots/dashboard.png) |

| Kanban board | Milestone timeline |
| --- | --- |
| ![Kanban board](docs/screenshots/board.png) | ![Milestone timeline](docs/screenshots/timeline.png) |

| Prompt library | Checklists |
| --- | --- |
| ![Prompt library](docs/screenshots/prompts.png) | ![Checklists](docs/screenshots/checklists.png) |

| Files and resources | Feature ideas |
| --- | --- |
| ![Files and resources](docs/screenshots/files.png) | ![Feature ideas](docs/screenshots/ideas.png) |

| Dark theme | Mobile dashboard |
| --- | --- |
| ![Dark theme board](docs/screenshots/board-dark.png) | ![Mobile dashboard](docs/screenshots/mobile-dashboard.png) |

---

## Features

### Accounts and cloud sync

- **Username and password sign-in.** Create an account from the sign-in screen. Usernames are 3–24 characters (lowercase letters, numbers, underscores); passwords are 8–72 characters.
- **Every project lives in your account.** Projects, inbox captures, prompts and versions, board columns, cards, milestones, ideas, checklists, nested tasks, links, and files all sync to the signed-in user's private cloud workspace.
- **Private by account.** Supabase Row Level Security scopes the profile, workspace row, and stored files to their owner. The browser talks only to the DevPad Worker; Supabase keys stay on the server.
- **Multiple devices.** Sign in from another browser and your workspace is pulled down. Concurrent edits are merged: different projects edited on two devices both stay, newer project edits win, and deleted projects or inbox captures stay deleted through tombstones. Deleted files are removed from cloud storage.
- **Sign out clears the device.** Waiting changes sync first. Then the on-device copy and cached files are removed. Signing in as another account on the same browser starts from that account's cloud workspace.
- **Devices with old local data** (from before accounts existed) keep those projects and merge them into the first account that signs in.

### Projects dashboard

- Create, edit, archive, restore, and delete projects. Each project has a summary, status (`idea`, `building`, `paused`, `shipped`, `archived`), tech stack, and tags.
- Project cards show task counts (board cards done + checklist items checked), with status filter tabs, tag filter, and sort order. Search lives in the header and opens the search popup from any page.
- Import backup and Load sample project live in the header's 3-dot menu. Every project card has its own 3-dot menu for open, edit, export, archive, and delete.
- **Load sample project** seeds the full demo project ("Water Intake Tracker App"), including its notes file. It works offline and syncs like any other project.

### Inbox and quick capture

- Global inbox plus a per-project inbox for loose notes.
- **Quick capture** from anywhere with `Ctrl/⌘ K` (Capture button in the header, keyboard shortcut, or the floating mobile button). Pick a project or leave it in the global inbox.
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
- Nested sub-tasks, inline add, rename, reorder, delete, and collapse. Task actions (add sub-task, move up, move down, delete) live in a 3-dot menu on each row.
- Task counts roll up into the project stats strip.

### Files and resources

- Upload images, PDFs, text, and code files up to **10 MB** into the private `devpad-files` bucket in Supabase Storage. File bytes are cached in the browser for offline preview and download.
- Preview images, PDFs, and text or code files in the app. Markdown files render as formatted Markdown. Download any file.
- Save external links with a title and notes.
- Rename, delete, and drop files onto the drop zone to upload.

### Search

- Search opens as a rounded popup over the current page. Press `/`, click the Search field in the header, or use the Search button on mobile.
- It searches projects, prompts, ideas, cards, checklist items, and inbox notes (including the global inbox), with snippets and highlighted matches.
- Use `↑` and `↓` to move through results and `Enter` to open one. Filter by project and by tag from the filter row at the top of the popup.

### Export and import

- Project exports and the AI brief live in the project's 3-dot menu.
- **Markdown bundle (.zip)**: one file per section plus the project overview.
- **JSON backup**: the full project workspace with a schema version, UUIDs, and ISO timestamps.
- **AI brief**: a compact Markdown summary of the project for pasting into an AI assistant.
- Exports are built in the browser from the on-device workspace copy, so they work offline and always match what you see.
- **Import backup** (dashboard header's 3-dot menu): choose a DevPad JSON backup to add it as a new project with fresh ids and a unique slug. Cards, prompts and versions, ideas, checklists and sub-tasks, inbox notes, and links are restored. Uploaded file bytes are not part of a JSON backup, so file entries are skipped and reported; links and all text are kept.

### Offline-first PWA

- **Install it as an app** from Chrome or Edge (**Install app** appears in the header or the sync panel when the browser offers installation), or from Safari on iPhone and iPad via Share → Add to Home Screen. The manifest includes maskable icons and app shortcuts for Inbox and Search.
- **The app shell is precached** by a custom service worker (`pwa/sw-template.js`): pages, scripts, styles, and fonts load offline, and every client-side route falls back to the cached shell.
- **Your workspace lives on the device too.** Projects, inbox, prompts, cards, ideas, checklists, and links are stored in IndexedDB, so every project opens and searches offline. Stored files (up to 40 per sync, 10 MB each) are prefetched into Cache Storage once you have visited online.
- **Offline writes are local-first.** Creating, editing, reordering, deleting, uploading files, converting inbox items, and importing backups all work with no connection. Each change marks the workspace dirty and queues uploads in a durable outbox. When you reconnect, DevPad uploads waiting files and sends the workspace snapshot with its base revision.
- **Conflict handling.** If the cloud workspace changed since this device last synced, the Worker merges the two copies (last-write-wins per project by `updated_at`, union of inbox items, tombstones for deletes) and returns the merged state. The device then keeps the old revision if it has newer local edits, so the next save triggers another merge instead of overwriting remote work.
- **Sync feedback.** A banner shows offline, syncing, waiting, and rejected states. The sync status icon in the header opens the **Sync & account** panel with the signed-in username, sign out, connection state, pending count, last sync time, saved projects, an install button, and details for any change the cloud rejected. **Saved to cloud** means the device matches the server.
- **How to test offline:** sign in online once, wait for the status to show **Saved to cloud**, then turn off network access (or use DevTools → Network → Offline) and reload. Open projects, edit, upload a small file, search, export, then reconnect and press **Sync now** (or wait for the automatic sync on reconnect/focus). A signed-in session stays valid offline until its refresh token expires or you sign out.
- **Limits:** the offline cache is per browser and per origin. Signing out removes it from this device. Cloud workspace snapshots are capped at 8 MB of JSON, files at 10 MB each; very large workspaces get a clear message in the sync panel.

### Experience

- Light, dark, and system themes. The choice is saved in the browser.
- Responsive layout: sticky top navigation on desktop, a pill bottom navigation and a floating capture button on mobile. The account menu holds theme and sign-out controls.
- Motion with a purpose: popups and menus scale in, pages and card grids ease in, cards lift on hover, buttons press in, and checked tasks pop. All motion turns off with reduced-motion settings.
- Rarely used actions live in 3-dot menus so primary actions and content stay easy to read.
- Accessible primitives from [shadcn/ui](https://ui.shadcn.com/) (Radix UI), visible focus rings, keyboard-friendly drag and drop, labeled controls, and reduced-motion support.

---

## Tech stack

| Layer | Choice |
| --- | --- |
| UI | React 19, Vite 8, TypeScript 7, Tailwind CSS v4 |
| Components | [shadcn/ui](https://ui.shadcn.com/) on Radix UI primitives, lucide-react, sonner (toasts), TanStack Query v5 |
| Drag and drop | dnd-kit (`@dnd-kit/core`, `@dnd-kit/sortable`) |
| Markdown | react-markdown, remark-gfm, rehype-highlight |
| Routing | React Router 7 |
| API | Hono on Cloudflare Workers, zod validation |
| Accounts and cloud data | Supabase Auth (Admin API + password grant), Postgres (`profiles`, `user_workspaces`), private Storage bucket `devpad-files` |
| Offline | Web App Manifest, custom service worker (Vite plugin precache), IndexedDB local store, Cache Storage for file bytes, outbox + snapshot sync |
| Export / import | fflate (zip), client-side builders shared with the Worker types |
| Tooling | Cloudflare Vite plugin, `cf` CLI, Vitest with `@cloudflare/vitest-plugin` (Worker tests inside workerd with a mocked Supabase upstream) |
| Fonts | Geist and Geist Mono (self-hosted via Fontsource) |

---

## Quick start

Requirements: Node.js 22.19 or newer (Node 24 LTS recommended) and npm, plus a Supabase project with the migration applied.

```bash
npm install
cp .env.example .env.local   # fill in SUPABASE_URL and keys (see below)
npm run dev
```

Open <http://localhost:3000>. `npm run dev` runs the Worker and SPA through `cf dev`. The Worker reads Supabase settings from the local `.dev.vars` / environment (use `.env.local` or export the variables when starting `cf dev`).

### Supabase setup

1. Create a Supabase project.
2. Apply [`supabase/migrations/0001_init.sql`](supabase/migrations/0001_init.sql) with the Supabase CLI (`supabase db push`) or paste it into the SQL editor. It creates:
   - `public.profiles` and `public.user_workspaces`, with Row Level Security and owner-only policies;
   - a trigger on `auth.users` that inserts a profile and an empty workspace for each new account;
   - a private storage bucket `devpad-files` with a 10 MB object limit and owner-folder storage policies.
3. Copy the project URL, the anon (or publishable) key, and the service role (or secret) key.
4. Set `SUPABASE_URL` in [`cloudflare.config.ts`](cloudflare.config.ts) to your project URL.
5. For local dev, put `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` in `.env.local` (gitignored; load it with `set -a; . ./.env.local; set +a` before `npm run dev`).

### Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Start the local dev server on port 3000 |
| `npm run build` | Production build to `.cloudflare/output` (client assets plus Worker bundle) |
| `npm run deploy:dry` | Full build and deploy validation without uploading |
| `npm run deploy` | Build and deploy to Cloudflare |
| `npm run typecheck` | Generate Worker types and run `tsc --noEmit` |
| `npm test` | Run unit and Worker API tests in workerd |
| `npm run types` | Regenerate `.cloudflare/types/index.d.ts` from `cloudflare.config.ts` |
| `npm run preview` | Serve the built client with `vite preview` |

---

## Deploy to Cloudflare

DevPad deploys as one Worker named `devpad` that serves the SPA and the `/api/*` routes. Supabase holds accounts, workspace rows, and files; no D1 database or R2 bucket is used.

1. Log in to Cloudflare, or set an API token (Workers Scripts: Edit):

   ```bash
   npx cf auth login
   # or
   export CLOUDFLARE_API_TOKEN=...
   ```

2. Store the Supabase keys as Worker secrets. They are never shipped to the browser and never go in the repository:

   ```bash
   npx cf workers secrets update SUPABASE_ANON_KEY --text "<anon or publishable key>" --type secret_text --worker devpad
   npx cf workers secrets update SUPABASE_SERVICE_ROLE_KEY --text "<service role or secret key>" --type secret_text --worker devpad
   ```

3. Build and deploy:

   ```bash
   npm run deploy
   ```

   `cf deploy` runs the production build, uploads assets and the Worker, and keeps existing Worker secrets. Check a deploy without uploading anything with `npm run deploy:dry`.

4. Open the printed URL, create an account, and add a project.

### Deploy from Cloudflare Workers Builds

Connect the repository in the Cloudflare dashboard and keep the default commands:

- Build command: `npx cf build`
- Deploy command: `npx cf deploy --prebuilt`

Add `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` as Worker secrets in the Cloudflare dashboard before the first deploy. If the Worker uses a different Supabase project, update `SUPABASE_URL` in `cloudflare.config.ts`.

### Local Cloudflare bindings

`cloudflare.config.ts` uses the `cf` CLI config format (`import { bindings, defineConfig } from "cf/config"`). `SUPABASE_URL` is a plain text binding; the two keys use `bindings.secret()`. `npm run typecheck` and `npm run types` generate `.cloudflare/types/index.d.ts` so the `Env` type comes from the same config.

---

## How it works

```text
Browser (React SPA + service worker)
   │  writes → local store (IndexedDB) + outbox → snapshot when online
   │  reads  → local store; file bytes from Cache Storage or Worker
   ▼
Cloudflare Worker (Hono)
   ├── /api/auth/*         register / login / refresh / logout (username + password)
   ├── /api/cloud/state    GET + PUT workspace snapshot with revision compare-and-swap
   ├── /api/files/:id      upload file bytes (multipart, max 10 MB)
   ├── /api/resources/:id/file  fetch stored file bytes for signed-in owners
   └── bearer guard        verifies Supabase access token (60 s isolate cache)
          │
          ▼
Supabase
   ├── Auth                synthetic email <username>@users.devpad.local, confirmed via Admin API
   ├── Postgres            public.profiles + public.user_workspaces (JSONB state, revision, RLS)
   └── Storage             private bucket devpad-files, objects at <user_id>/<resource_id>, RLS
```

- **Usernames, not emails.** On registration the Worker normalizes the username, checks the `profiles` table, creates an Auth user through the Admin API with a synthetic email and `user_metadata.username`, then signs in with the password grant to return a normal Supabase session. Login maps the username to the same synthetic email. The browser stores only the session tokens in `localStorage` and sends them as `Authorization: Bearer …` to the Worker.
- **One workspace document per user.** The entire workspace (projects and all nested records, global inbox, tombstones) is stored as one JSONB row in `public.user_workspaces`. Saves send the full snapshot with `base_revision`. The Worker reads the current row, merges if the revision differs, writes with a `PATCH … ?revision=eq.<current>` compare-and-swap, retries on a lost race, and deletes storage objects for files that disappeared. An 8 MB state cap returns a clear 413 message.
- **Local-first reads and writes.** Every UI read and write goes through the in-browser engine in `src/lib/offline/`. `local-api.ts` applies changes to IndexedDB and returns the matching API shape. `sync.ts` uploads queued files, pushes one snapshot for the whole outbox, applies the canonical state returned by the server when no newer local edits arrived, and pulls the cloud state on startup, reconnect, and focus.
- **Tokens.** Access tokens are verified through Supabase `/auth/v1/user` and cached for 60 seconds per isolate. Sign-out clears the cache entry immediately. Refresh token rotation happens server-side; an invalid refresh clears the browser session and local copy.
- **Service worker.** `pwa/sw-template.js` (emitted as `/sw.js` by a Vite plugin) precaches the built shell and hashed assets, serves navigations network-first with a cached shell fallback, serves stored files from Cache Storage first, and ignores other `/api/*` requests. File cache entries are removed when files are deleted or the user signs out.
- **Progress** is computed in the local engine and stored with each project summary: board cards in columns marked "done" plus checked checklist items, over the total of active cards and checklist items.

---

## API overview

All routes live under `/api`. Errors use `{ "error": { "message": "...", "code"?: "..." } }`. Everything except `/api/health` and `/api/auth/*` requires `Authorization: Bearer <Supabase access token>`.

| Method and path | Purpose |
| --- | --- |
| `GET /api/health` | Health check (public) |
| `POST /api/auth/register` | Create an account from `{ username, password }`; returns a session |
| `POST /api/auth/login` | Sign in with `{ username, password }`; returns a session |
| `POST /api/auth/refresh` | Exchange `{ refresh_token }` for a fresh session |
| `POST /api/auth/logout` | Revoke the current access token in Supabase Auth |
| `GET /api/cloud/state` | Full cloud workspace snapshot plus `revision` and `updated_at` |
| `PUT /api/cloud/state` | Save `{ state, base_revision }`; merges on conflict, returns canonical state |
| `POST /api/files/:id` | Upload multipart field `file` (max 10 MB) into the user's storage folder |
| `GET /api/resources/:id/file` | Download or preview a file (`?download=1` forces attachment) |

Project-level features (prompts, cards, checklists, export/import, search) run in the browser against the local workspace and sync through the single cloud state route. A session response has the shape `{ access_token, refresh_token, expires_at, user: { id, username } }`.

Mutating `/api/*` requests with a cross-site `Sec-Fetch-Site` header or foreign `Origin` get `403`. JSON routes require `Content-Type: application/json`; uploads use multipart. Responses send `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, and `Permissions-Policy` headers.

---

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl/⌘ K` | Open quick capture |
| `/` | Open the search popup (when not typing in a field) |
| `?` | Open the keyboard shortcut list (when not typing in a field) |
| `Enter` | Add an item in inline composers (cards, tasks, inbox) |
| `Esc` | Close dialogs and popovers |
| `Tab`, arrows, `Space` | Move cards with the keyboard on their drag handles; checklist rows reorder from their 3-dot menu |

---

## Testing

```bash
npm run typecheck
npm test
npm run build
```

`tests/shared.test.ts` covers account validation, cloud state normalization, conflict merge rules (newest edit, tombstones, inbox union), and the sample workspace. `tests/api.test.ts` runs inside workerd against the Worker with an in-memory fake of Supabase Auth, PostgREST, and Storage. It checks security headers, CSRF and auth guards, registration/login/refresh/logout, duplicate usernames, per-user workspace isolation, compare-and-swap conflict merges, oversized payload rejection, file upload/download limits, cross-user file hiding, and storage cleanup when a file resource is removed.

For the offline/PWA and account flows, use a production build (`npm run build && npm run preview`, or the deployed site) because the service worker only registers in production. Sign in online once, wait for **Saved to cloud**, then use DevTools offline mode: reload, edit, upload, search, export, reconnect, and press **Sync now**. Sign out and back in with another browser to confirm the workspace follows the account.

---

## Project structure

```text
cloudflare.config.ts        Worker, assets, Supabase URL + secret bindings (cf config)
worker/
  index.ts                  Hono app, security headers, CSRF guard, bearer guard, route mounting
  routes/                   auth, cloud (state), files (upload/download)
  lib/                      Supabase Auth/REST/Storage helpers, cloud workspace CAS + merge, HTTP helpers
shared/
  types.ts                  Types shared by the Worker and the SPA
  auth.ts                   Username/password rules and synthetic email mapping
  cloud.ts                  Cloud state shape, normalization, merge rules, limits
  sample.ts                 In-memory sample workspace builder
  export.ts / import.ts     JSON, Markdown zip, AI brief builders and backup parser
supabase/migrations/0001_init.sql   Tables, trigger, RLS policies, private storage bucket
pwa/sw-template.js          Service worker source (precache list injected at build time)
public/                     Favicon, PWA manifest and icons, static headers (_headers)
src/
  pages/                    Dashboard, project workspace tabs, global inbox
  components/               AuthPage, AccountControl, layout, board, timeline, dialogs,
                            SearchPalette, QuickCapture, OfflineCenter, ShortcutsDialog, UI kit
  lib/auth/                 Session storage, refresh, signed fetch, per-device owner
  lib/offline/              IndexedDB store, local API engine, sync engine, file cache
  lib/pwa.ts                Service worker registration and install prompt state
  hooks/                    Auth context, theme, debounced value, offline/PWA hooks, blob URLs
tests/                      Shared logic tests + Worker API tests
docs/                       Product requirements (PRD.pdf) and UI screenshots
.github/workflows/ci.yml    Typecheck, test, build on push and pull request
```

---

## Security and scope

- **Accounts.** Each person has a private workspace keyed by their Supabase user id. Row Level Security is enabled on `public.profiles`, `public.user_workspaces`, and `storage.objects`. The Worker uses the service role key only on the server; the browser never sees it. Auth endpoints are rate-limited by Supabase Auth, and failed logins return the same message whether the username or password was wrong.
- **Synthetic emails.** Supabase Auth requires an email identifier. DevPad maps usernames to `<username>@users.devpad.local` and confirms them through the Admin API. These addresses are internal identifiers and cannot receive mail; there is no password-reset email flow in this version.
- **Writes are protected against cross-site requests.** JSON routes require `Content-Type: application/json` (uploads use multipart), and mutating requests with a cross-site `Sec-Fetch-Site` header get `403`. When `Sec-Fetch-Site` is absent, a present `Origin` is compared with the request host (and `X-Forwarded-Host`). Non-browser clients that send neither header still work. The service worker never handles non-GET requests.
- **Files** are limited to 10 MB. Stored objects are in a private bucket, downloaded through the authenticated Worker route, and served with `X-Content-Type-Options: nosniff`; only images and PDFs are served with their own content type, everything else is served as plain text. File names are sanitized in `Content-Disposition`.
- **No telemetry or analytics.** Fonts and assets are self-hosted. The only third-party runtime service is Supabase (auth, database, storage).
- **Offline data** lives in the browser's IndexedDB and Cache Storage for this origin. Signing out clears both, along with the local session. Clearing site data signs the device out without affecting the cloud copy.

---

## Decisions from the PRD

| Open question | Decision |
| --- | --- |
| Authentication in V1 | Username + password accounts through Supabase Auth, with all data saved to the signed-in user's cloud workspace. **Update:** this replaces the original zero-auth, single-user V1 decision. |
| License | MIT |
| Default board columns | Backlog, Next up, In progress, Testing, Done. Fully editable. |
| Upload limit | 10 MB per file (images, PDF, text, code, Markdown). |
| Exports | JSON backup, Markdown zip, and a copy-ready AI brief. |
| Hosting | Cloudflare Workers for the app and API, Supabase for accounts, workspace JSONB, and file storage. |
| Environment variables | `SUPABASE_URL` is a binding in `cloudflare.config.ts`; `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are Worker secrets. `.env.example` lists local and deploy variables. |

---

## Roadmap ideas

- Password reset and account deletion flows (need a real email or recovery-code design)
- Shared workspaces and project collaboration
- An MCP server that exposes projects, prompts, and cards to AI coding tools
- File attachments on cards and prompts
- Full-workspace backup (all projects in one file), beyond per-project JSON import
- Optional real-time push between open devices

---

## License

[MIT](LICENSE) © 2026 Christopher Columbus

Built with React, Hono, Cloudflare Workers, and Supabase.
