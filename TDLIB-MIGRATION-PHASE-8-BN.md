# TaleCloud — TDLib Migration Phase 8

## এই ধাপে যা করা হয়েছে
- `npm run check:tdlib` নামে TDLib preflight command যোগ করা হয়েছে।
- নতুন `server/telegram/tdlib-doctor.js` API credentials, `tdl` Node binding এবং native library dependency configuration পরীক্ষা করে।
- `TDLIB_JSON_LIBRARY` explicit path দেওয়া থাকলে ফাইলটি আছে কি না preflight যাচাই করে।
- dependency অনুপস্থিত থাকলে অস্পষ্ট native error-এর বদলে পরিষ্কার নির্দেশনামূলক error দেখায়।
- Windows path handling ঠিক রাখতে script entry detection-এ `fileURLToPath()` ব্যবহার করা হয়েছে।
- TDLib runtime, auth এবং preflight-এর মোট ৯টি focused test সফল হয়েছে।
- Backend entry ও নতুন doctor script-এর syntax check সফল হয়েছে।

## Dependency install-এর অবস্থা
এই ধাপে `tdl@8.1.0` এবং `prebuilt-tdlib@0.1008071.0` নির্দিষ্ট সংস্করণে lockfile তৈরি করার চেষ্টা করা হয়েছিল। npm registry request নির্ধারিত সময়ের মধ্যে শেষ হয়নি। তাই কোনো dependency-কে হাতে লিখে lockfile-এ যোগ করা হয়নি এবং package-lock-এ অসম্পূর্ণ পরিবর্তন রাখা হয়নি।

## সীমাবদ্ধতা
- `tdl` ও `prebuilt-tdlib` এখনও package manifest/lockfile-এ যোগ হয়নি।
- ফলে বাস্তব native DLL load বা TDLib client initialization পরীক্ষা হয়নি।
- Telegram OTP/2FA login, TaleCloud app-session conversion, profile/chat/file route migration করা হয়নি।
- GramJS, frontend design, Supabase schema এবং production deployment অপরিবর্তিত।

## পরবর্তী ধাপ
1. npm registry access পাওয়া গেলে যাচাইকৃত package versions lockfile-সহ install করা।
2. Windows x64-এ `npm run check:tdlib` চালিয়ে dependency preflight করা।
3. native client initialization smoke test করা; Telegram login না করেই native library load নিশ্চিত করা।
4. তারপর TDLib login-কে TaleCloud session contract-এ যুক্ত করার আগে security review করা।
