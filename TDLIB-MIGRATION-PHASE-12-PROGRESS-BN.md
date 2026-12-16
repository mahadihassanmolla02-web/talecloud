# TaleCloud — TDLib Migration Phase 12 Progress

## Scope completed in this update
- Audited the Phase 11 archive before modifying source.
- Confirmed the primary project root is the top-level `src/` directory. The archive also contains a nested duplicate project snapshot; it was left untouched.
- Updated `server/telegram/tdlib-manager.js` to coordinate shutdown with in-flight client creation:
  - `closeUser()` now waits for a pending creation for that user, then closes the resulting client.
  - New requests for that user wait until its close operation completes.
  - `closeAll()` waits for in-progress per-user closes and pending client creations, then closes all clients it collected.
  - New client requests wait until global shutdown completes.
- Added two focused lifecycle regression tests for `closeUser()` and `closeAll()`.

## Verification performed
- TDLib-focused Node tests: **17 passed, 0 failed**.
- `node --check` passed for:
  - `server/telegram/tdlib-manager.js`
  - `server/telegram/tdlib-runtime.js`
  - `server/telegram/tdlib-auth.js`
  - `server/telegram/tdlib-doctor.js`
  - `server/index.js`
  - `tests/backend/tdlib-manager.test.js`

## Audit findings still blocking real TDLib use
- `tdl` and `prebuilt-tdlib` are absent from `package.json` and `package-lock.json`.
- No `tdjson.dll`, `libtdjson.so`, or `libtdjson.dylib` is included in the archive.
- No `node_modules` directory is included; full application build/test could not be run from this archive alone.
- The current TDLib preflight explicitly reports that it only locates the binding/library; it does not load the native library or perform Telegram login.
- TDLib auth endpoints exist, but the existing `/api/auth/*` and Telegram storage routes still use GramJS.
- GramJS dependency and active imports remain. They must not be removed until route/feature migration and real-account tests pass.

## Not claimed as complete
This update does **not** prove Windows native TDLib loading, TDLib client initialization, real Telegram login, or end-to-end migration. Railway deployment remains out of scope.
