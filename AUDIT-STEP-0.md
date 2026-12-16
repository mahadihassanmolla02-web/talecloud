# TaleCloud — Full Project Audit (2026-12-09)

Audit performed on branch `arena/e9497c34-talecloud` (base commit `0a6c0b5`, single commit, identical to `origin/main`).
No file was modified before this audit was written.

## 1. Repository reality check

| Claimed in handover | Actual state in repository | Verdict |
| --- | --- | --- |
| Step 1 – Backend stability, health checks | Present: Supabase/local store, MTProto session store, OTP flows, demo login, `/api/config`, `/api/auth/status` | Present |
| Step 1 – Upload Health Check | No dedicated health endpoint for uploads; upload progress endpoint exists (`/api/cloud/upload-progress/:id`) | Partial |
| Step 2 – 8 MB chunked upload, server-side assembly, 3 retries/chunk, pause/resume, refresh recovery | **Absent.** Upload is a single `multer` request (`upload.array('files', 1)`, 2 GB limit). No chunk routes, no resume state, no retry logic. | **Not in repo** |
| Step 3 – Pause/Resume, Retry, speed/ETA, queue, cancel, chunk metadata validation | Only a sequential queue + per-chunk-less XHR progress. No pause/resume, no retry, no speed/ETA, no chunk validation. | **Not in repo** |
| Step 4 – Global search, location, grid/list, sort, bulk actions | Command-palette search (files+folders), grid/list toggle, sort, bulk download + bulk trash exist. Search does not show the folder **location**. | Partial |
| Step 5 – Nested folders (`parent_id`), create/rename/move APIs, circular-move protection, migration `20261208_nested_folders.sql` | **Absent.** No `parentId` anywhere, no folder PATCH route, no rename/move API, and `supabase/migrations/20261208_nested_folders.sql` **does not exist**. | **Not in repo** |

**Conclusion:** Steps 2, 3 and 5 described in the handover are not in this checkout. The single commit is the "original project + Step 1 fixes".
Therefore Step 6 cannot be "completed on top of Steps 2–5" without re-implementing the missing backend features that
Step 6 depends on (folder rename/move/nested navigation and resumable uploads). This delivery re-implements them
properly, with database migrations and tests, rather than claiming they already existed.

## 2. Baseline build & runtime test (before any change)

| Check | Command | Result |
| --- | --- | --- |
| Dependency install | `npm ci` | ✅ 238 packages |
| Production build | `npm run build` | ✅ 2007 modules, `dist/` 583 kB JS |
| Backend syntax | `node --check server/index.js`, `server/store.js` | ✅ |
| Server boot (local DB) | `node server/index.js` | ✅ `Listening on http://0.0.0.0:3001 (DB: local)` |
| Unauthenticated access | `GET /api/cloud/data` | ✅ 401 |
| Demo login | `POST /api/auth/demo-login` | ✅ HttpOnly cookie set |
| Folder create | `POST /api/cloud/folders` | ✅ persisted in `server/data/store.json` |
| File upload (local mode) | `POST /api/cloud/upload` (multipart) | ✅ record + local copy persisted |
| Cross-user folder delete | user B `DELETE /api/cloud/folders/<user A folder>` | ✅ 404 – store layer scopes by `userId` (verified, not assumed) |
| Folder rename / move | `PATCH /api/cloud/folders/:id` | ❌ route does not exist (404 "Cannot PATCH") |
| Nested folders | `parent_id` in schema/API | ❌ missing |
| Chunked / resumable upload | `/api/cloud/upload/chunk…` | ❌ missing (single-shot multipart only) |

## 3. Existing UI/UX truth

* Sidebar (`Sidebar.jsx`): **has no "Upload Folder" item** – nothing to remove there. It is `MobileNav.jsx`'s
  "More" drawer that carries extra options.
* There is **no "Folder Update" bottom-right widget** anywhere in the current source (`grep` for
  `Folder Update|folder-update` returns nothing). The only bottom-right elements are the upload queue panel and toasts.
  The Step 6 requirement is therefore satisfied by keeping it absent and by not adding one.
* Files toolbar currently: toggle grid/list · Sync · **"All folders" button that renders a `MoreHorizontal` icon** ·
  "New folder" (icon+label) · "Upload" (icon+label). These are mixed sizes/shapes – this is what Step 6 replaces with
  six identical circular icon-only buttons.
* Folder cards have **no three-dot menu**; only a delete trash icon. No rename/move UI at all.
* Folder colour is chosen only in `NewFolderModal`; it cannot be changed later.
* **No folder-upload** exists (no `webkitdirectory`, no directory walking).
* Photos view is a single combined "Photos" grid, videos are mixed in – Step 7 will split them.

## 4. Test infrastructure (new, added by this delivery)

* `npm test` → `node --test tests/backend/*.test.js` (real HTTP server on an ephemeral port, cookie-based demo auth,
  isolated temp data dir, no external services).
* `npm run test:client` → Vite + Vitest + jsdom component/DOM tests for Step 6 behaviours.
* `npm run test:all` → backend + client + production build.

## 5. Environment limits of this audit sandbox (disclosed, not hidden)

* Outbound network is restricted to npm/GitHub/PyPI; the Playwright browser CDN is blocked, so **no real-browser
  end-to-end run is possible here**. Component-level DOM tests (jsdom) are used instead.
* Supabase and Telegram require the owner's credentials; those paths are validated against a **local Supabase-compatible
  schema check** and mocked MTProto, not a live account.
