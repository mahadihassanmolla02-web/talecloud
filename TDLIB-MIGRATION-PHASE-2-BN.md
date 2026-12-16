# TaleCloud — TDLib Migration Phase 2

## এই ধাপে করা পরিবর্তন
- `server/telegram/tdlib-runtime.js` যোগ: TDLib module loader এবং API ID/hash configuration validation।
- `server/telegram/tdlib-manager.js` যোগ: per-user isolated TDLib database/files directory এবং client lifecycle manager।
- `server/telegram/README-BN.md` যোগ: runtime requirement, security notes ও পরবর্তী migration sequence।

## যাচাই
- `node --check server/telegram/tdlib-runtime.js` — PASS
- `node --check server/telegram/tdlib-manager.js` — PASS

## এখনো করা হয়নি
- `tdl` dependency install করা হয়নি; matching native `tdjson` library-ও এই environment-এ build/verify করা হয়নি।
- TDLib authorization state machine ও HTTP auth routes এখনো যুক্ত হয়নি।
- Upload/download/chat/delete/profile routes এখনো GramJS ব্যবহার করে।
- GramJS package/imports সরানো হয়নি।
- Full test suite, Windows local integration, Railway Docker build বা real Telegram login চালানো হয়নি।

## কেন GramJS এখনই সরানো হয়নি
বর্তমান `server/index.js`-এর login, file, sync, chat এবং media route সরাসরি GramJS client/API call করে। TDLib-এর authorization/update model ও native runtime যাচাই ছাড়া dependency সরালে এসব route ভেঙে যাবে। তাই এই Phase 2 কেবল isolated TDLib runtime scaffold; production-ready migration নয়।

## Production safety
কোনো Railway deployment, Supabase schema mutation বা live account operation করা হয়নি। `TELEGRAM_API_ID`, `TELEGRAM_API_HASH`, OTP বা 2FA password source control/chat-এ দেবেন না।
