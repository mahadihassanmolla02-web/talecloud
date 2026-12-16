# TaleCloud — TDLib Migration Phase 3

## Implemented
- Added a Debian Bookworm multi-stage Dockerfile that compiles official TDLib's `tdjson` target and installs the shared library into the runtime image.
- Updated runtime loading to call `tdl.configure()` with the `libtdjson.so` path before client creation.
- Corrected client options to use the documented `tdlibParameters` structure.
- Added `TdlibAuthService` for phone → OTP → optional 2FA using `tdl`'s documented login callbacks.
- Added mock tests for successful OTP/2FA flow, phone validation, and OTP validation.

## Verification
- `node --check` passed for `server/index.js`, `tdlib-runtime.js`, `tdlib-manager.js`, and `tdlib-auth.js`.
- `node --test tests/backend/tdlib-auth.test.js`: 2 tests passed.
- Full backend test run could not start because this isolated workspace has no `node_modules` (`dotenv` missing); it timed out after repeated server-start failures. This is an environment/dependency issue, not a passing full-suite result.
- Docker is not installed in this execution environment; no native TDLib build, image build, or Linux `libtdjson.so` smoke test has been performed.
- No real Telegram login was attempted.

## Not done intentionally
- Auth service is not wired into the existing HTTP/frontend contract yet.
- Existing login/session/storage routes still depend on GramJS.
- GramJS dependency and imports have not been removed.
- No Railway, Supabase, or production changes were made.

## Critical migration note
The existing TaleCloud cookie/session store encrypts GramJS StringSession data. TDLib stores authorization in its own per-account database directory. Switching the login routes alone would break all existing Telegram-backed routes. Session resolution and every Telegram route must migrate as one controlled sequence before GramJS is removed.
