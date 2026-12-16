# TaleCloud TDLib Migration — Phase 13 Audit & Verification

## এই ধাপে করা কাজ
- ব্যবহারকারীর দেওয়া `TaleCloud-source.zip` archive আসলে GNU TAR format—সঠিকভাবে extract করে মূল project root audit করা হয়েছে।
- মূল root-এর পাশাপাশি archive-এ একটি nested duplicate project snapshot পাওয়া গেছে; সেটিকে active source হিসেবে ধরা হয়নি।
- GramJS-এর active integration points শনাক্ত করা হয়েছে:
  - `server/index.js` imports: `TelegramClient`, `Api`, `StringSession`, `computeCheck`
  - legacy `/api/auth/*` login endpoints
  - `withTelegramClient()` helper এবং profile, sync, folder, upload, recovery/download, delete, chat/message, media import routes
  - `src/components/LandingPage.jsx` এখনো legacy `/api/auth/send-code`, `/verify-code`, `/verify-password` ব্যবহার করে
  - `package.json` ও `package-lock.json`-এ `telegram` dependency রয়ে গেছে
- TDLib service (`tdlib-auth.js`, `tdlib-manager.js`, `tdlib-runtime.js`) এবং সংশ্লিষ্ট tests পর্যালোচনা করা হয়েছে।

## যাচাইয়ের ফলাফল
- `node --check server/index.js` — PASS
- `node --check server/telegram/tdlib-auth.js` — PASS
- `node --check server/telegram/tdlib-manager.js` — PASS
- `node --check server/telegram/tdlib-runtime.js` — PASS
- `node --check server/telegram/tdlib-doctor.js` — PASS
- Focused TDLib tests: ১৩টি PASS।
- `tdlib-doctor.test.js` চালাতে গিয়ে partial dependency installation-এর কারণে `dotenv/config` resolve হয়নি; তাই এই test run সম্পূর্ণ PASS নয়।
- `npm ci --ignore-scripts --no-audit --no-fund` এই environment-এ timeout হয়েছে; পূর্ণ dependency install সম্পন্ন হয়নি।

## Migration এখনও সম্পূর্ণ নয়
- GramJS এখনও active; কোনো GramJS import বা dependency এই phase-এ মুছে ফেলা হয়নি।
- Frontend login এখনও legacy endpoint-এ যায়।
- Telegram storage routes TDLib-এ migrate হয়নি।
- Real TDLib authorization, OTP/2FA, upload, download, sync, delete, chat এবং import এই environment-এ পরীক্ষা করা হয়নি।
- এই phase-এ production deployment বা database/session data পরিবর্তন করা হয়নি।

## পরবর্তী migration sequence
1. TDLib login-কে existing frontend login contract-এ নিরাপদে wire করা এবং TDLib account identity ↔ TaleCloud user identity mapping তৈরি করা।
2. Legacy StringSession cookie/store-এর পরিবর্তে opaque TDLib session cookie ও persistent account mapping চালু করা।
3. Profile, folder, sync, upload এবং chunk-upload operations TDLib-এ migrate করা।
4. Download/recovery, delete, Telegram chats/messages এবং media import TDLib-এ migrate করা।
5. Tests ও compatibility audit শেষে GramJS imports, helper functions, package dependency এবং GramJS-only code সরানো।
6. Windows native TDLib login ও বাস্তব Telegram file operations যাচাই; তারপরই completion ঘোষণা।

## গুরুত্বপূর্ণ নিরাপত্তা নোট
TDLib database directory-তে Telegram authorization/session data থাকতে পারে। `_td_database`, `server/data`, `.env`, API credentials বা session files কোনো ZIP/chat-এ share করা যাবে না।
