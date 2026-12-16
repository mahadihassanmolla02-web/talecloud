# TaleCloud — TDLib Migration Phase 6

## এই ধাপে যা যোগ হয়েছে
- `server/index.js`-এ পৃথক TDLib authentication HTTP endpoints যুক্ত হয়েছে:
  - `GET /api/tdlib/auth/status`
  - `POST /api/tdlib/auth/start`
  - `POST /api/tdlib/auth/code`
  - `POST /api/tdlib/auth/password` (শুধু TDLib 2FA চাইলে)
  - `POST /api/tdlib/auth/cancel`
- Login session ID JSON response-এ প্রকাশ না করে HttpOnly, SameSite=Strict cookie-তে রাখা হয়; cookie path শুধু `/api/tdlib/auth`-এ সীমিত।
- API-তে request throttling যোগ হয়েছে। বিদ্যমান global Origin/Referer CSRF guard অপরিবর্তিত রয়েছে।
- OTP ও 2FA password log করা হয় না।
- বিদ্যমান GramJS `/api/auth/*` routes এবং frontend contract অক্ষত রাখা হয়েছে; তাই এই ধাপে বর্তমান লগইন আচরণ ভাঙার ঝুঁকি নেওয়া হয়নি।

## যাচাই
- `node --check server/index.js` — সফল
- `node --check server/telegram/tdlib-auth.js` — সফল
- `node --test tests/backend/tdlib-auth.test.js` — ৩টি test সফল

## গুরুত্বপূর্ণ সীমাবদ্ধতা
- `tdl` dependency এবং Windows-এর উপযোগী `tdjson.dll` এখনো ইনস্টল/কনফিগার করা হয়নি। তাই বাস্তব TDLib login এখনো চালানো যায়নি।
- নতুন API এখনো frontend login screen-এর সঙ্গে যুক্ত নয়।
- সফল TDLib login এখনো পুরোনো TaleCloud app cookie/session-এ রূপান্তরিত হয় না; বিদ্যমান Telegram profile/chat/file routes GramJS-ই ব্যবহার করে।
- Full backend/client test suite, Windows native runtime, Docker image এবং real Telegram account দিয়ে smoke test করা হয়নি।
- Railway/Supabase/production-এ কোনো পরিবর্তন হয়নি।

## পরবর্তী ধাপ
1. Windows local environment-এ compatible TDLib native runtime নির্বাচন ও smoke test।
2. `tdl` package এবং matching lockfile যোগ করা।
3. TDLib login completion-কে TaleCloud user/session contract-এর সঙ্গে নিরাপদে যুক্ত করা।
4. Profile, chats, file upload/download এবং sync routes একে একে TDLib adapter-এ স্থানান্তর।
5. সব local regression test সফল হওয়ার পরেই GramJS অপসারণ।

## নিরাপত্তা
OTP, Telegram 2FA password, API hash বা session data কখনো চ্যাটে/রিপোর্টে দেবেন না। বাস্তব login পরীক্ষা করার আগে secrets শুধু স্থানীয় `.env`-এ রাখুন।
