# TaleCloud TDLib Migration — Phase 16: Telegram Operations Adapter

## Added
- `server/telegram/tdlib-telegram-service.js`: TDLib JSON API service, independent of GramJS.
- Profile (`getMe`), chat list (`getChats` + `getChat`), message history (`getChatHistory`), message lookup, text send, file upload request (`inputFileLocal`), message delete, and file download request.
- Input validation and normalized message/chat results.
- 8 focused adapter tests in `tests/backend/tdlib-telegram-service.test.js`.

## Verification status
The source archive did not include `node_modules`, and this execution environment does not contain the project's installed Node dependencies. The adapter source and test file were created, but test execution, application build, and native TDLib verification have **not** been run in this environment. Run the exact commands in the project folder:
- `node --check server/telegram/tdlib-telegram-service.js`
- `node --test tests/backend/tdlib-telegram-service.test.js tests/backend/tdlib-session-store.test.js tests/backend/tdlib-auth.test.js tests/backend/tdlib-manager.test.js`

## Not yet migrated
The adapter is not yet wired into `server/index.js`. Existing Profile, Chats, Upload, Download, Sync, Delete, Telegram import and auth middleware routes still contain GramJS dependencies. The upload constructor fields and local-file upload must be verified against the exact TDLib schema installed on the user's machine. No real Telegram operation is claimed.

## Next
Phase 17 should integrate profile and chat routes with the single `tdlibManager` account client, then migrate storage operations while preserving ownership, Vault/E2E, Supabase mirror, video-only Telegram storage, progress and recovery semantics. Remove GramJS only after all routes and regression tests pass.
