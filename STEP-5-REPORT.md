# TaleCloud — Step 5: Advanced File Manager

**Date:** 2026-12-09
**Branch:** `arena/e9497c34-talecloud`
**Scope:** 18 items — grid/list, search (global + file + folder), sort, filter, bulk actions, rename, download, three-dot menu, details.

---

## 1. Roadmap renumbering (important)

Earlier deliveries used a different label set. The corrected plan is authoritative, so here is the mapping so nothing gets lost:

| Corrected step | Feature | Status |
|---|---|---|
| Step 4 | Smart Folder System (nested folders, drag&drop, move, recolor) | ✅ Delivered earlier |
| **Step 5** | **Advanced File Manager** | ✅ **This delivery** |
| Step 6 | Photo & Video Gallery | ⏳ Next |
| Step 7 | Private Vault (backend-enforced) | ⏳ Planned |
| Step 8 | Recycle Bin & File Recovery | ⏳ Planned |
| Steps 9–12 | Telegram Chat/Channel, Sharing & ACL, Analytics, Admin Security | ⏳ Planned |

Work previously reported as "Step 6 / folder + search" is Step 4 plus the search/sort half of Step 5. This report covers the remaining Step 5 items and re-verifies the earlier ones.

---

## 2. The 18 Step 5 items

| # | Requirement | Where | Status |
|---|---|---|---|
| 1 | Grid view | `FilesView.jsx` `viewMode` | ✅ existing, re-verified |
| 2 | List view | `FilesView.jsx` `viewMode` | ✅ existing, re-verified |
| 3 | View choice persists | `localStorage.talecloud_view_mode` | ✅ existing |
| 4 | Global search (all folders) | `FilesView` search + location chips | ✅ existing |
| 5 | Folder-wise search | search inside `activeFolderId` | ✅ existing |
| 6 | Search inside a folder | folder nav + breadcrumb | ✅ existing |
| 7 | Sort by name | `sortBy: 'name'` | ✅ existing |
| 8 | Sort by date | `newest` / `oldest` | ✅ existing |
| 9 | Sort by size | `sortBy: 'size'` | ✅ existing |
| 10 | **Filter by file type** | `FILE_TYPE_FILTERS` chips | ✅ verified |
| 11 | **Filter by date** | `DATE_FILTERS` + custom range | ✅ **new** |
| 12 | **Bulk select** | select-all + per-card checkbox | ✅ **new (files)** |
| 13 | **Bulk delete → Trash** | `POST /api/cloud/files/bulk` | ✅ **new** |
| 14 | **Bulk move** | bulk `action: 'move'` | ✅ **new** |
| 15 | **File rename** | `PATCH /api/cloud/files/:id` | ✅ **new** |
| 16 | Download | `downloadUrl` / bulk-download | ✅ existing |
| 17 | **Three-dot menu** | `FileCard` grid + list | ✅ **new** |
| 18 | **File details** | `FileDetailsDialog` | ✅ **new** |

---

## 3. Backend changes

### `PATCH /api/cloud/files/:id`
Accepts `{ name?, folderId? }`.

- `name`: trimmed, max 200 chars, rejects `\ / : * ? " < > |` → **400**
- Duplicate name in the same folder → **409**
- Target `folderId` not owned by caller → **404**
- Renaming never touches bytes, MIME, or storage pointers

### `POST /api/cloud/files/bulk`
```json
{ "action": "trash | restore | move | delete", "ids": ["…"], "folderId": "fld-…" }
```
Response:
```json
{ "ok": true, "action": "trash", "succeeded": 3, "failed": 0,
  "results": [{ "id": "file-…", "ok": true }] }
```
- Max 500 ids per call; empty/unknown action → **400**
- Per-file results — one bad id never aborts the batch
- **Permanent delete safety:** a Telegram-backed file is *kept* if the TG session is unavailable or the message id is missing, so a storage outage can never orphan data

### MIME inference on upload
When the browser sends `application/octet-stream` or no type, the server infers from the extension (`txt/md/csv/json/html/css/js`, `doc/xls/ppt` + OOXML, `zip/rar/7z/tar/gz`, `heic/tiff`, `avi/m4v`, `ogg/m4a/flac/aac`). This keeps type filters and previews correct for uploads sent without a MIME header.

### `server/store.js`
`updateCloudFile` now permits `name` as an updatable field.

---

## 4. Frontend changes

**`src/components/FileDialogs.jsx`** (new)
- `RenameFileDialog` — pre-fills current name, client-side empty check, shows server 409/400 text inline, stays open on error
- `MoveFileDialog` — Cloud root + every folder, depth-indented
- `FileDetailsDialog` — name, full folder path, size, MIME, upload date, storage mode, Telegram message id, plus rename/move/download/star/trash actions

**`src/components/FileCards.jsx`**
- `FileCard` gained a three-dot menu (grid **and** list) with Details / Rename / Move / Download / Trash
- Keyboard: `Escape` closes; click-outside closes; `menuitem` roles for accessibility
- Folder card menu untouched

**`src/components/views/FilesView.jsx`**
- **Date filter dropdown** — Any date / Today / Last 7 days / Last 30 days / This year / Custom range (from–to date pickers)
- Bulk bar for **files** now includes **Move** and **Trash**, routed through the batch endpoint; confirmation reads "Move to Trash… can be restored"
- File cards receive `onDetails` / `onRename` / `onMove` in both grid and list modes

**`src/App.jsx`**
- New state for rename/details/move targets; `handleBulkAction` calls the batch endpoint once and syncs local state
- Home view file cards also get the menu

Design, colours, logo, branding, and the Admin Panel are unchanged.

---

## 5. Test evidence

### Automated
```
npm run check:syntax  → PASS
npm test              → 66 pass, 0 fail
npm run test:client   → 9 files, 76 pass (69 → 76, +7 new)
npm run build         → ✓ built in 3.51s
```

| Suite | Tests |
|---|---|
| `tests/backend/step5-files.test.js` | 16 (rename 5, move 3, bulk 7, details 1) |
| `tests/backend/step6.test.js` | 34 |
| `tests/backend/migration.test.js` | 5 |
| `tests/backend/auth-admin.test.js` | 11 |
| `tests/client/fileManager.test.jsx` | 10 (menu 3, rename 3, move 2, details 2) |
| `tests/client/filesViewFilters.test.jsx` | 7 (date filter 4, bulk 3) |
| existing client suites | 59 |

### Live runtime (real server, real HTTP, demo session)
`19 / 19` checks passed against a freshly restarted `npm run dev`:

- create folder → 200
- upload 3 files → 200 ×3, MIME preserved (`text/plain`, `application/pdf`)
- rename → 200, bytes unchanged (13 B)
- duplicate name → **409**, illegal chars → **400**, 201-char name → **400**
- move via PATCH → 200, lands in target folder
- bulk trash → 3/3; all three leave `files` and appear in `trashedFiles` (nothing hard-deleted)
- storage pointer preserved while in Trash
- bulk restore → 3/3; bulk move → 3/3, all in target folder
- bulk permanent delete → 3/3 removed
- unknown action → **400**, empty ids → **400**

A stale dev server from before the edits served 404s for the new routes; it was killed and restarted, after which every route answered correctly. This is expected Express behaviour, not a code defect.

---

## 6. Database

**No schema change in this step.** Rename and bulk actions reuse existing `cloud_files` columns. The earlier migration still applies:

```
supabase/migrations/20261209_step6_nested_folders_and_chunks.sql
```

---

## 7. Known limitations

- Bulk endpoints cap at 500 ids per request (UI batches larger selections into sequential calls).
- Date filtering runs client-side over the loaded file list; server-side pagination is not part of Step 5.
- Permanent delete of Telegram-backed files requires a live GramJS session — without one the file is retained rather than orphaned.
- Drag-and-drop into a folder works for single files; multi-file drag moves use the bulk bar.

---

## 8. What's next

**Step 6 — Photo & Video Gallery**, per the corrected roadmap: a separate gallery with lazy-loaded thumbnails, fullscreen viewer with zoom, prev/next navigation, date grouping and month browsing, a dedicated video gallery with a built-in player (play/pause/seek, fullscreen, duration), folder-wise browsing, and search — all leaving originals untouched.
