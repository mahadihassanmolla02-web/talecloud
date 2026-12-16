# TaleCloud — Phase 17 Progress Report

**তারিখ:** ১৫ ডিসেম্বর ২০২৬  
**ফলাফল:** TDLib shared-manager/auth integration এবং Profile/Chat API-এর প্রথম backend migration সম্পন্ন; Phase 17 এখনও সম্পূর্ণ নয়।

## এই ধাপে করা পরিবর্তন

1. `TdlibAuthService` এখন default হিসেবে `tdlibManager` singleton ব্যবহার করে। Authentication এবং Telegram operations আলাদা Manager-এ ভাগ হয়ে যাওয়ার ঝুঁকি দূর হয়েছে।
2. একই Telegram Account পুনরায় login করলে আগে থেকে থাকা TDLib database directory overwrite করা হয় না। Temporary login client বন্ধ করে existing account directory পুনরায় ব্যবহার করা হয়।
3. `discardUser()` যোগ করা হয়েছে। Cancel/expired temporary login-এর client বন্ধ করে অস্থায়ী TDLib directory মুছে দেয়।
4. TDLib logout-এ web session revoke করার পাশাপাশি active in-memory TDLib client বন্ধ করা হয়। Durable account database মুছে ফেলা হয় না।
5. `server/index.js`-এ transitional TDLib auth middleware যোগ করা হয়েছে। `tale_tdlib_auth` cookie বৈধ হলে সংশ্লিষ্ট Telegram account-এর shared TDLib client ব্যবহৃত হয়; অন্য পুরোনো route-এর GramJS auth flow এখনো অক্ষত।
6. নিচের API-গুলো TDLib cookie গ্রহণ করে এবং TDLib Adapter ব্যবহার করে:
   - `GET /api/telegram/profile`
   - `GET /api/telegram/chats`
   - `GET /api/telegram/chats/:id/messages`
   - `POST /api/telegram/chats/:id/messages`
7. পুরোনো GramJS login session-ও transitional fallback হিসেবে ঐ একই API-গুলোতে সাময়িকভাবে রাখা হয়েছে; অন্য route migration ও frontend migration শেষ না হওয়া পর্যন্ত GramJS code মুছে ফেলা হয়নি।

## পরিবর্তিত ফাইল

- `server/index.js`
- `server/telegram/tdlib-auth.js`
- `server/telegram/tdlib-manager.js`
- `tests/backend/tdlib-auth.test.js`
- `tests/backend/tdlib-manager.test.js`
- `PHASE-17-PROGRESS-BN.md`

## বাস্তব পরীক্ষা

| পরীক্ষা | ফলাফল |
|---|---:|
| TDLib Auth focused tests | Pass |
| TDLib Manager tests | Pass |
| TDLib Runtime tests | Pass |
| TDLib Session Store tests | Pass |
| TDLib Telegram Service tests | Pass |
| মোট নির্বাচিত TDLib tests | **28/28 Pass** |
| `node --check` — server ও tests-এর সব JavaScript | **Pass** |

## যেসব পরীক্ষা করা যায়নি

- `npm ci` দুইবার চালানো হলেও পরিবেশের সময়সীমার মধ্যে dependency install শেষ হয়নি। ফলে Full Backend Suite, Frontend Suite এবং Vite Production Build চালানো যায়নি।
- Live Telegram OTP/2FA Login, Profile, Chat, Message Send বাস্তব Telegram account দিয়ে পরীক্ষা করা হয়নি।
- Native TDLib DLL/SO load এবং Railway restart recovery পরীক্ষা করা হয়নি।

## Phase 17-এর বাকি গুরুত্বপূর্ণ কাজ

1. Frontend-এর GramJS login flow TDLib `/api/tdlib/auth/*` API-তে স্থানান্তর।
2. Supabase/TaleCloud user identity mapping যাচাই ও সম্পূর্ণ করা; কেবল Telegram ID-কে TaleCloud user ID ধরে নেওয়া যাবে না।
3. TDLib Profile Photo retrieval এবং বর্তমান UI response-এর সঙ্গে পূর্ণ compatibility যাচাই।
4. Chat ownership, pagination, message media এবং error handling-এর route-level tests।
5. Dependency install, সম্পূর্ণ Backend/Client tests ও Production Build।
6. Real Telegram OTP, optional 2FA, profile, chats, send message এবং server restart recovery পরীক্ষা।

**সতর্কতা:** এই ZIP-কে Phase 17 Complete বা production-ready বলা হচ্ছে না। Upload/Download/Delete/Sync/Import routes এখনও পরবর্তী migration ধাপের কাজ; GramJS dependency সরানো হয়নি।
