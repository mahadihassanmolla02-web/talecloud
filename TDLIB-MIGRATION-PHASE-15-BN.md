# TaleCloud TDLib Migration — Phase 15: Durable Web Session Foundation

## এই ধাপে করা পরিবর্তন

1. `server/telegram/tdlib-session-store.js` যোগ করা হয়েছে। এটি TDLib-এ সফলভাবে যাচাইকৃত Telegram numeric account ID-এর সঙ্গে একটি opaque browser token যুক্ত করে।
2. Browser token 32-byte cryptographically-random value; persistent JSON file-এ raw token নয়, SHA-256 hash রাখা হয়।
3. Session metadata `TALECLOUD_DATA_DIR/tdlib-web-sessions.json`-এ atomic temp-file + rename পদ্ধতিতে লেখা হয়; file mode 0600 এবং directory mode 0700 best-effort প্রয়োগ করা হয়।
4. Session-এর default lifetime 30 দিন; expired token প্রত্যাখ্যান, expired record prune এবং logout-এ revoke সমর্থিত।
5. TDLib OTP অথবা 2FA password verification সফল হলে `/api/tdlib/auth/code` বা `/api/tdlib/auth/password` একটি `tale_tdlib_auth` HttpOnly, SameSite=Strict cookie দেয়।
6. `/api/tdlib/auth/session` session validity পরীক্ষা করে; `/api/tdlib/auth/logout` token revoke করে এবং cookie clear করে।
7. TDLib authorization database/folders আলাদা থাকে; web session store-এ কোনো Telegram session string, OTP বা 2FA password লেখা হয় না।

## পরীক্ষা

- `node --check server/index.js` — PASS
- `node --check server/telegram/tdlib-session-store.js` — PASS
- `node --test tests/backend/tdlib-auth.test.js tests/backend/tdlib-manager.test.js tests/backend/tdlib-session-store.test.js` — **13 passed, 0 failed**

## গুরুত্বপূর্ণ সীমাবদ্ধতা

- `node_modules` এই source workspace-এ নেই; তাই `npm run test:all` এবং Vite production build এই ধাপে চালানো যায়নি।
- এই session store এখন TDLib login endpoints-এ যুক্ত, কিন্তু মূল `/api/auth/*` frontend login এখনও GramJS flow ব্যবহার করে।
- `requireUserAuth` এখনও legacy GramJS session store-এ নির্ভরশীল। `tale_tdlib_auth` cookie-কে cloud API authorization-এ ব্যবহার করা হয়নি, কারণ `req.auth.sessionString`-নির্ভর Telegram routes এখনও GramJS callsites ব্যবহার করে। এখনই auth middleware switch করলে upload/download/sync/delete ভাঙতে পারে।
- Telegram account ID-ই TDLib identity anchor হিসেবে রাখা হয়েছে; আলাদা Supabase/TaleCloud profile ID mapping এই ধাপে করা হয়নি।
- Real Telegram login, server restart recovery, TDLib network authorization এবং upload/download end-to-end পরীক্ষা করা হয়নি।
- GramJS dependency বা imports এই ধাপে সরানো হয়নি।

## পরবর্তী ধাপ

Phase 16-এ TDLib-ভিত্তিক Telegram operations adapter তৈরি করতে হবে—প্রথমে profile, chat/dialog, message lookup এবং media metadata; এরপর upload/download/delete/import/sync। Cloud API auth switch এবং GramJS removal কেবল সব active route TDLib adapter-এ migrate ও regression test হওয়ার পর করা যাবে.

**Phase 15 সম্পন্ন হয়েছে কেবল durable TDLib web-session foundation হিসেবে; GramJS migration সম্পূর্ণ নয়.**
