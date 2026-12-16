# TaleCloud — Phase 17 TDLib Login Integration Update

**তারিখ:** ১৫ ডিসেম্বর ২০২৬  
**অবস্থা:** Frontend login flow TDLib API-তে যুক্ত; Supabase/TaleCloud user mapping session-এ সংরক্ষিত। Phase 17 এখনো production-complete নয়।

## এই আপডেটে করা হয়েছে

1. `LandingPage.jsx`-এর live phone/OTP/2FA login এখন `/api/tdlib/auth/start`, `/code`, `/password` ব্যবহার করে। Demo login আলাদা আগের মতো রাখা হয়েছে।
2. OTP সফল হলে TDLib-এর `getMe` user এবং login phone ব্যবহার করে `upsertTelegramUser()`-এর মাধ্যমে TaleCloud user record তৈরি/আপডেট করা হয়।
3. Browser session-এ Telegram ID ও TaleCloud user ID আলাদা করে রাখা হয়। Telegram ID শুধু TDLib account/client-এর জন্য; Cloud ownership/auth context-এ TaleCloud ID ব্যবহৃত হয়।
4. Admin phone match থাকলে আগের admin-token ব্যবস্থা ব্যবহার করা হয়।
5. TDLib auth result-এ verified login phone যুক্ত করা হয়েছে, কারণ Telegram `getMe` response-এ সব সময় phone field নাও থাকতে পারে।
6. `/api/auth/status`-এর `configured` flag এখন TDLib API credentials এবং `LIVE_OTP_ENABLED` দেখে; পুরোনো GramJS session-encryption-key শর্তে আটকে থাকে না।
7. Session store এখন `taleUserId` persist করে এবং পুরোনো session row-তে field না থাকলে Telegram ID-কে compatibility fallback হিসেবে ব্যবহার করে।

## পরিবর্তিত ফাইল

- `src/components/LandingPage.jsx`
- `server/index.js`
- `server/telegram/tdlib-auth.js`
- `server/telegram/tdlib-session-store.js`
- `tests/backend/tdlib-auth.test.js`
- `tests/backend/tdlib-session-store.test.js`

## পরীক্ষা

- TDLib Auth, Manager, Runtime, Session Store, Telegram Service focused tests: **28/28 PASS**.
- `node --check` সব JavaScript source file: **PASS**.
- TDLib Doctor test suite চালাতে গিয়ে `dotenv` dependency অনুপস্থিত থাকায় test file load হয়নি; এটি assertion failure নয়।
- `node_modules` নেই, তাই Vite production build এবং পূর্ণ backend/client suite চালানো যায়নি।
- Real Telegram OTP/2FA, live Supabase mapping, Railway restart, real profile/chat/send test এখনো করা হয়নি।

## Railway / local environment-এ প্রয়োজন

- `TELEGRAM_API_ID`
- `TELEGRAM_API_HASH`
- `LIVE_OTP_ENABLED=true`
- TDLib native library / `prebuilt-tdlib` runtime সঠিকভাবে available থাকতে হবে।
- `TALECLOUD_DATA_DIR` persistent volume-এ point করতে হবে, যাতে TDLib account database ও `tdlib-web-sessions.json` restart-এর পর থাকে।

## সীমাবদ্ধতা ও পরবর্তী কাজ

- Profile photo retrieval এখনো অসম্পূর্ণ।
- Chat pagination/media এবং route-level integration tests বাকি।
- Upload, download, delete, sync, import routes এখনো সম্পূর্ণ TDLib-এ migrate হয়নি।
- সব route migrate ও regression test শেষ না হওয়া পর্যন্ত GramJS dependency/code সরানো হবে না।
- Real Telegram login ও cloud ownership smoke test ছাড়া production-ready ঘোষণা করা যাবে না।
