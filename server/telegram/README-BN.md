# TaleCloud TDLib Runtime — Phase 3

## কী যোগ হয়েছে
- `Dockerfile`: Debian/glibc Linux image-এ official TDLib source থেকে `tdjson` target build করে `/usr/local/lib`-এ install করে। App image-এ `tdl@8.1.0` যোগ হয়।
- `tdlib-runtime.js`: `tdl` load করে `libtdjson.so` configure করে; GramJS fallback নেই।
- `tdlib-manager.js`: প্রতিটি login workspace-এর জন্য আলাদা hashed directory এবং TDLib database/files path তৈরি করে।
- `tdlib-auth.js`: `tdl`-এর documented `client.login()` callbacks দিয়ে phone → OTP → 2FA flow পরিচালনা করে। OTP/2FA value persistent store বা log-এ লেখা হয় না।
- `tests/backend/tdlib-auth.test.js`: mock-based login state tests.

## Docker build/run
```bash
docker build -t talecloud-tdlib .
docker run --rm -p 3001:3001 \
  -e TELEGRAM_API_ID=... \
  -e TELEGRAM_API_HASH=... \
  -e SESSION_ENCRYPTION_KEY=... \
  -e LIVE_OTP_ENABLED=false \
  -v talecloud-data:/data \
  talecloud-tdlib
```

`TELEGRAM_API_ID`, `TELEGRAM_API_HASH`, `SESSION_ENCRYPTION_KEY` must be supplied through a secure environment/secret manager. Never paste them into chat or commit them. Persistent volume `/data` is required for TDLib database/files and the existing session store.

## Current limitations — important
- This environment has no Docker executable, so the native C++ build and image smoke test have **not** been run here.
- `tdlib-auth.js` is a tested service layer, **not yet connected to HTTP endpoints or the existing frontend**.
- Existing `/api/auth/*` routes and Telegram storage routes still use GramJS. The legacy cookie stores a GramJS StringSession; it cannot be replaced by a TDLib directory without migrating every consumer and session lookup together.
- Therefore GramJS is intentionally still installed and active. Do not remove it yet.
- The auth unit tests use a fake TDLib client; they do not prove real Telegram authorization.
- The Dockerfile installs `tdl` inside the image because this workspace's lockfile has not been regenerated with that package. Before standardizing deployment, add `tdl` to package dependencies and commit a matching lockfile.

## Next required integration
1. Build and smoke-test Docker on Linux; verify `ldd /usr/local/lib/libtdjson.so` and that Node can load `tdl`.
2. Wire the auth service into protected, rate-limited HTTP endpoints while preserving existing frontend response shape.
3. Migrate session resolution and all Telegram API/storage routes to TDLib.
4. Run full backend/client tests and a real test account login.
5. Only then remove GramJS imports/dependency and update deployment configuration.
