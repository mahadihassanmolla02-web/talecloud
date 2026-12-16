# TaleCloud — TDLib Migration Phase 7

## এই ধাপে যা পরিবর্তন হয়েছে
- `server/telegram/tdlib-runtime.js` এখন Windows, macOS ও Linux-এর জন্য আলাদা TDLib library path নির্বাচন করতে পারে।
- `TDLIB_JSON_LIBRARY` environment variable থাকলে সেটিই অগ্রাধিকার পাবে।
- explicit path না থাকলে `prebuilt-tdlib` ইনস্টল করা থাকলে তার `getTdjson()` path ব্যবহার করবে।
- prebuilt package না থাকলে OS অনুযায়ী standard library name/location ব্যবহার করবে।
- `tdl` import/configuration failure হলে error message আরও স্পষ্টভাবে জানাবে যে Node binding এবং native library আলাদা dependency।
- runtime path selection ও API credential validation-এর জন্য ৪টি automated test যোগ হয়েছে।
- Frontend, existing GramJS routes, Supabase schema এবং production deployment অপরিবর্তিত।

## গুরুত্বপূর্ণ dependency অবস্থা
এই workspace-এ `tdl` এবং `prebuilt-tdlib` package/lockfile এখনো যোগ করা হয়নি। Package-lock-only install চেষ্টা করা হয়েছিল, কিন্তু registry request নির্ধারিত সময়ের মধ্যে শেষ হয়নি; তাই lockfile-এ অসম্পূর্ণ বা হাতে-লেখা dependency entry যোগ করা হয়নি।

Windows local environment-এ বাস্তব TDLib পরীক্ষা করার আগে package manifest ও lockfile-এ যাচাইকৃত versions যোগ করে `npm ci` করতে হবে এবং native library load smoke test চালাতে হবে।

## যাচাই
- `node --check server/telegram/tdlib-runtime.js`
- `node --test tests/backend/tdlib-runtime.test.js`

এই ধাপে real Telegram login, native DLL load, Windows smoke test, Docker build, কিংবা production deployment করা হয়নি।

## পরবর্তী ধাপ
1. `tdl` ও `prebuilt-tdlib`-এর নির্দিষ্ট versions lockfile-এ নির্ভুলভাবে যুক্ত করা।
2. Windows x64-এ native DLL load smoke test করা।
3. সফল হলে TDLib login API-কে TaleCloud-এর app session contract-এর সঙ্গে যুক্ত করা।
4. এরপর profile, chats ও file routes ধাপে ধাপে TDLib adapter-এ স্থানান্তর করা।
