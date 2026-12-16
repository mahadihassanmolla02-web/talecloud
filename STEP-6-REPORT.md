# TaleCloud — Step 6: Photo & Video Gallery

**Date:** 2026-12-09
**Branch:** `arena/e9497c34-talecloud`
**Scope:** separate photo gallery (9 items) + separate video gallery (9 items)

---

## 1. What was built

### Photo gallery
| # | Requirement | Status |
|---|---|---|
| 1 | Separate photo section | ✅ `Photos` tab, videos excluded |
| 2 | Thumbnail grid | ✅ backend-generated 400×400 WebP |
| 3 | Fullscreen viewer | ✅ `GalleryViewer` overlay |
| 4 | Zoom | ✅ buttons, wheel, `+` `−` `0` keys, double-click |
| 5 | Previous / next | ✅ buttons, arrow keys, filmstrip |
| 6 | Date grouping | ✅ day headings ("Wednesday, 9 December 2026") |
| 7 | Month browsing | ✅ month dropdown with counts |
| 8 | Folder-wise | ✅ folder dropdown + cloud root |
| 9 | Search | ✅ by filename |

### Video gallery
| # | Requirement | Status |
|---|---|---|
| 1 | Separate video section | ✅ `Videos` tab |
| 2 | Thumbnail / poster tile | ✅ `<video preload=metadata>` frame |
| 3 | Built-in player | ✅ own controls, not browser default |
| 4 | Play / pause | ✅ button + click video + spacebar |
| 5 | Seek | ✅ range slider |
| 6 | Fullscreen | ✅ overlay fills viewport |
| 7 | Duration | ✅ badge on tile, live timer in player |
| 8 | Date / month sort | ✅ newest first + month filter |
| 9 | Folder-wise | ✅ shared folder dropdown |

### Cross-cutting
- **Lazy loading** — every grid image uses `loading="lazy"` + `decoding="async"`; off-screen tiles never download
- **Thumbnail optimisation** — 400×400 WebP, quality 72, cached on disk
- **Originals untouched** — proven by byte-comparison test

---

## 2. Backend

### New: `server/media/thumbnails.js`
```
getSharp()            lazy import; a broken install degrades instead of crashing
ensureThumbnail()     generate + cache 400×400 WebP, EXIF-rotated, centre-cropped
isThumbnailable()     MIME + extension check
dropThumbnails()      remove cache entries for a file
thumbnailCacheStats() count + bytes for the diagnostics panel
```

Cache location: `server/data/thumbnails/thumb-<sha1>.webp`
Cache key includes file id + size + quality, so a replaced file gets a fresh thumbnail.

### New: `GET /api/cloud/files/:id/thumbnail`
- Owner-scoped (403 for another user, 404 when missing)
- 415 for non-images
- Serves the cached WebP; on a cache miss it generates one
- If the local copy is gone, pulls the original from Telegram, caches it, then thumbnails it
- **Falls back to the original bytes** if sharp cannot decode, so a tile is never blank
- `Cache-Control: private, max-age=86400`

### New: `GET /api/cloud/gallery`
Query: `type=all|photos|videos`, `q=<search>`, `folderId=<id>`

Response:
```json
{
  "ok": true,
  "counts": { "photos": 9, "videos": 1, "total": 10 },
  "items": [{ "id", "name", "category", "thumbnailUrl", "previewUrl",
              "downloadUrl", "folderName", "createdAt", "duration" }],
  "months":  [{ "key": "2026-12", "label": "December 2026", "count": 9, "items": [...] }],
  "folders": [{ "folderId", "folderName", "count" }],
  "thumbnails": { "count": 4, "bytes": 1456 }
}
```

### Refactor: `recoverTelegramMedia()`
The Telegram download-plus-cache logic lived inline inside `serveFileContent`.
It is now a named helper so the media route and the thumbnail route share one
implementation instead of drifting apart. Behaviour is unchanged.

---

## 3. Frontend

**`src/components/views/GalleryView.jsx`** (new, ~700 lines)
- `GalleryTile` — lazy `<img>`, skeleton while loading, icon + filename fallback on error, video play badge + duration chip, hover caption
- `GalleryViewer` — zoom (25%–400%), pan-ready transform, prev/next, filmstrip, keyboard shortcuts, video player with play/pause/seek/time readout
- Tabs, search, month dropdown, folder dropdown, clear-filters, day-grouped sections
- Duration probe: reads `duration` from a detached `<video>` once and caches it in memory for the session (no DB column needed)

**`src/App.jsx`** — `photos` tab renders `GalleryView`; new `videos` tab renders the same view
**`src/components/Sidebar.jsx`** — added the `Videos` nav entry

Design, colours, logo, branding and the Admin Panel are unchanged.

---

## 4. Test evidence

```
npm run check:syntax  → PASS
npm test              → 78 pass, 0 fail   (66 → 78, +12)
npm run test:client   → 10 files, 97 pass (76 → 97, +21)
npm run build         → ✓ built in 3.50s
```

| Suite | Tests |
|---|---|
| `tests/backend/gallery.test.js` | **12** — auth, empty feed, media-only filter, URLs, type filter, search, month+folder grouping, folder filter, non-image 415, owner 403, WebP smaller than original, original byte-identical |
| `tests/client/gallery.test.jsx` | **21** — tabs, duration badges, thumbnail vs original src, lazy loading, error fallback, date grouping, month menu + filter, folder menu + filter, search, empty state, viewer open, zoom, prev/next + arrows, close, video controls, no zoom for videos |

### Live runtime proof (real server, real images)
| Check | Result |
|---|---|
| Folder + 3 images uploaded | ✅ |
| Gallery returns 3 items | ✅ |
| `thumbnailUrl` / `previewUrl` present | ✅ |
| `type=photos` excludes videos | ✅ |
| `type=videos` excludes photos | ✅ |
| Search `q=landscape` | ✅ 1 hit |
| Folder filter | ✅ |
| Thumbnail HTTP 200, `image/webp` | ✅ |
| Thumbnail is **364 B** vs original **11,519 B** | ✅ 97% smaller |
| Thumbnail dimensions | ✅ **400×400** |
| Portrait photo → square thumbnail | ✅ 400×400 |
| Second request byte-identical (cache hit) | ✅ |
| **Original unchanged** | ✅ 11,519 B, still **1600×1200** |
| Non-image → 415 | ✅ |

23/23 live checks passed.

---

## 5. Database

**No schema change in this step.**

Video duration is read in the browser rather than stored, so no migration was
needed. When videos become a heavier feature (large libraries, server-side
sorting by duration), a `duration_seconds` column would help — noted below.

---

## 6. Known limitations

1. **Video duration is not persisted.** The tile shows a duration badge only after the browser has read the video's metadata once; it resets on reload. Storing it needs a `cloud_files.duration_seconds` column — a schema change, deliberately avoided this step.
2. **Video tiles load metadata, not frames.** A poster frame needs ffmpeg (not present in this environment). Tiles use `preload="metadata"` which shows the first frame on most browsers, but it is not a true server-side poster.
3. **Thumbnails need `sharp`.** If `sharp` fails to install (rare platform issues), the gallery falls back to the original image — still works, just heavier.
4. **No virtual scrolling.** Thousands of photos in one account will render many DOM nodes. Fine at hundreds; pagination is a Step 11 (analytics/scale) concern.
5. **No EXIF gallery metadata** (camera, location) — only what Telegram/upload supplied.

---

## 7. Roadmap position

| Step | Status |
|---|---|
| 1 Login & Stability | ✅ |
| 2 Advanced Upload | 🟨 ~50% (large-file verification pending) |
| 3 2 GB+ Upload | 🟨 ~50% (not tested at 2 GB) |
| 4 Smart Folders | ✅ |
| 5 Advanced File Manager | ✅ |
| **6 Photo & Video Gallery** | ✅ **complete** |
| 7 Private Vault | ⬜ security currently frontend-only — must be fixed |
| 8 Recycle Bin | 🟨 ~30% |
| 9–12 | ⬜ |

---

## 8. Next step

**Step 7 — Private Vault.** This is not just new features: the existing PIN is
verified in `VaultView.jsx` on the client, and no vault secret exists on the
server or in the database. Anyone with devtools can set `vaultUnlocked` and read
the vault. Per your standing requirement — *"Vault security must be enforced on
backend and database, not just a frontend PIN screen"* — this needs:
- hashed PIN stored server-side (bcrypt/argon2), never sent to the client
- `POST /api/vault/unlock` returning a short-lived signed token
- every vault file route checking that token
- row-level scoping so vault rows are unreachable without it
- activity log for unlock/deny attempts
