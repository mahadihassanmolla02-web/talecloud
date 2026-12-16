# TaleCloud Web — Audit Report (2026-12-10)

Scope: browser/web application only. Android APK, Capacitor and native app work are excluded.

## Source integrity

- Baseline: TaleCloud web source v1.1.1.
- The supplied v1.1.1 archive omitted `src/data/mockData.js`, although `src/App.jsx` and `FilesView.jsx` import it. Restored that required file from the complete v1.1.0 package before auditing.
- Web-only package prepared as v1.1.2. Capacitor config, Android build guide/batch file, Android scripts and Capacitor dependencies are excluded.

## Feature audit

| Area | Current state | Remaining work |
|---|---|---|
| 1. File Manager & folders | Mostly implemented: nested folders, folder colors, breadcrumbs, grid/list, global filename search, type/date filters, sorting, multi-select, bulk move/download/trash, rename and local-file drop upload. | Existing cloud files could not be dragged between folders; added this in v1.1.2. Still missing duplicate detection, bulk copy, richer tags/labels and size-based filtering. |
| 2. Upload system | Chunked upload, progress, pause/resume/retry, checksum validation and server-side session recovery are present. | No true background upload after the browser is closed. Recovery after refresh may require the user to reselect the original file. Persistent server disk is required for reliable chunk recovery. |
| 3. Telegram integration | Telegram dialog list, recent message history and plain-text sending are present. Dialogs identify user/group/channel types. Folder creation can link a private Telegram group. | No full file/media browser for existing chats, groups and channels; no message attachment download/save workflow or Telegram media search. |
| 4. Gallery & media | Photo/video gallery, month grouping, thumbnails and media preview/streaming are present. Face grouping exists through a separately installed local Python model. | No albums, subtitle track support or selectable transcoded video qualities. Face scanning is not a managed cloud background service and depends on local files/model installation. |
| 5. Vault & security | Server-verified PIN/password hash (scrypt), short-lived signed unlock token, throttling and locked-vault metadata isolation are present. | This is an access-control gate, not end-to-end or at-rest encryption of the actual file bytes. Real file-content encryption and key recovery/rotation design remain. Production requires a stable `SESSION_ENCRYPTION_KEY`. |
| 6. Search & organization | Global filename search, type/date filters and name/size/date/type sorting are present. Starred and tag metadata exist. | No file-content search, advanced size range filter, tag/label filter or duplicate finder. |
| 7. Sharing & collaboration | Single-file share links, password, expiry, download limit and revocation are present. | No multi-file/folder share package, view-only permission mode or detailed share-access audit. |
| 8. Trash & storage | Trash, restore, empty/purge, storage insights and provider-copy status are present. | Add duplicate/unused storage cleanup tools and scheduled background mirror retries; verify old files are mirrored in a controlled batch. |
| 9. Dashboard & UX | Responsive web UI, dark/light/system theme, alternate interface style, recent/shared/starred views, insights and PWA shell are present. | No complete real-time notification center; polish accessibility, localization and slow-network loading states. |
| 10. Backend & reliability | SHA-256 integrity, atomic local-store writes, persistent-disk diagnostics, CSRF Origin checks, login throttling, vault secret fail-closed behavior and optional Supabase Storage mirror are present. | No durable background retry queue, no broad penetration test, and live Supabase/Telegram round-trip verification still needs a production-network run. |

## v1.1.2 work started — Step 1

### Drag existing files into folders

- File cards in grid and list views can now be dragged.
- If multiple files are selected, dragging one selected card carries the full selection.
- Dropping the selection onto a folder invokes the existing bulk-move API; dropping local device files still uses the existing upload-to-folder flow.
- Trash cards are not draggable.
- Added client tests for drag payload creation and folder drop handling.

## Verification performed

- ZIP integrity: source archive opened and its entries inspected.
- Restored missing `src/data/mockData.js` from the complete prior package.
- TypeScript JSX/JavaScript parser pass: 85 source/test files, zero syntax diagnostics.
- `npm run check:syntax`: passed for server entry, store and chunk upload modules.
- Full `npm ci`, Vite build and Vitest suites could not be run in this environment: npm dependency installation timed out. Do not treat the new UI tests as executed until run on the user's development machine/CI.

## Important deployment note

The code audit does not prove the live Railway environment has the required persistent volume, `SESSION_ENCRYPTION_KEY`, Supabase Storage settings or Telegram API credentials configured. Confirm `/api/storage/status` and the deployment environment before relying on recovery, vault or mirror features.
