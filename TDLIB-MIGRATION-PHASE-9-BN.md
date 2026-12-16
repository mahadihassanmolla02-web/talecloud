# TaleCloud — TDLib Migration Phase 9

## এই ধাপে যা করা হয়েছে
- TDLib runtime-এ native library path resolution এক জায়গায় আনা হয়েছে; `TDLIB_JSON_LIBRARY` থাকলে সেটি, না থাকলে `prebuilt-tdlib`-এর `getTdjson()` path ব্যবহার হয়।
- TDLib Doctor এখন prebuilt package-এর প্রকৃত native library path resolve করে এবং ফাইলটি সত্যিই আছে কি না পরীক্ষা করে।
- Windows prebuilt runtime-এর জন্য Node.js x64 architecture check যোগ হয়েছে।
- Diagnostic output-এ library path দেখানো হয়; এটি native library load বা Telegram login সফল হয়েছে—এমন দাবি করে না।
- Existing login/auth, frontend, Supabase, GramJS routes এবং UI অপরিবর্তিত রাখা হয়েছে।

## যাচাই
- `node --check server/telegram/tdlib-runtime.js` — সফল
- `node --check server/telegram/tdlib-doctor.js` — সফল
- `node --check server/index.js` — সফল
- `node --check server/telegram/tdlib-auth.js` — সফল
- TDLib runtime + doctor + auth focused tests — ৯টি সফল, ০টি ব্যর্থ
- ZIP integrity check — সফল

## Dependency ও native runtime অবস্থা
- `tdl@8.1.0` এবং `prebuilt-tdlib@0.1008071.0` npm package-এর প্রকাশিত সংস্করণ হিসেবে যাচাই করা হয়েছে। `tdl` Node.js 16+ এবং Windows x64 prebuilt addon সমর্থন করে; native `tdjson.dll` আলাদা dependency।
- এই execution environment থেকে npm registry-তে DNS/network failure (`EAI_AGAIN`) হওয়ায় dependency install এবং package-lock regeneration করা যায়নি। তাই manifest বা lockfile-এ হাতে-লেখা dependency entry যোগ করা হয়নি।
- বাস্তব Windows DLL load, TDLib client initialization, OTP/2FA login এবং end-to-end test এখনো হয়নি।

## পরবর্তী ধাপ
1. npm registry access পাওয়া গেলে `tdl` ও `prebuilt-tdlib` install করে lockfile generate করা।
2. Windows x64-এ native DLL load এবং TDLib client initialization smoke test করা।
3. সফল হলে TaleCloud app session integration এবং Telegram profile/chat/file adapter migration শুরু করা।

## নিরাপত্তা ও অপরিবর্তিত অংশ
- Telegram API hash, OTP, 2FA password বা session data চ্যাটে/রিপোর্টে রাখা হয়নি।
- GramJS এখনো সরানো হয়নি; বর্তমান GramJS route-গুলো সক্রিয় রেখেই staged migration করা হবে।
- Website design, Supabase schema এবং production/Railway configuration পরিবর্তন করা হয়নি।
