# TaleCloud — TDLib Migration Phase 10

## এই ধাপে যা করা হয়েছে
- `TdlibManager`-এ একই TaleCloud user-এর একসঙ্গে আসা একাধিক request-এর জন্য in-flight client creation deduplication যোগ হয়েছে। এতে একই account-এর জন্য race condition-এ একাধিক TDLib client/database handle তৈরি হওয়ার ঝুঁকি কমে।
- Client creation ব্যর্থ হলে pending entry পরিষ্কার হয়, ফলে পরবর্তী request retry করতে পারে।
- Manager-এ dependency injection যোগ হয়েছে, যাতে TDLib ছাড়াই isolated unit test-এ client lifecycle যাচাই করা যায়।
- নতুন `tests/backend/tdlib-manager.test.js`-এ concurrent request, user directory isolation, close/recreate এবং missing user identity পরীক্ষা করা হয়েছে।

## যাচাই
- `node --check server/telegram/tdlib-manager.js` — সফল
- TDLib auth, doctor, runtime ও manager focused test — ১৩টি সফল, ০টি ব্যর্থ
- Test-গুলো mock TDLib client ব্যবহার করে; এগুলো native DLL load বা real Telegram login প্রমাণ করে না।

## Dependency অবস্থা
- `tdl@8.1.0` এবং `prebuilt-tdlib@0.1008071.0` install করার চেষ্টা করা হয়েছে। npm registry-তে DNS/network error `EAI_AGAIN` হওয়ায় install সম্পন্ন হয়নি।
- তাই package.json/package-lock-এ dependency হাতে লিখে যোগ করা হয়নি; lockfile-এ অসামঞ্জস্যপূর্ণ পরিবর্তন রাখা হয়নি।
- Windows native DLL load এবং বাস্তব TDLib client initialization এখনো অসম্পন্ন।

## অপরিবর্তিত
- GramJS এখনো সক্রিয়; সরানো হয়নি।
- Frontend design, existing API contract, Supabase schema এবং Railway/production অপরিবর্তিত।
- কোনো Telegram account login বা production data পরিবর্তন করা হয়নি।

## পরবর্তী ধাপ
1. npm registry access ফিরে এলে TDLib dependencies lockfile-সহ install করা।
2. Windows x64-এ native library load এবং real `createClient()` smoke test চালানো।
3. এরপর TaleCloud session contract ও Telegram route migration-এর নিরাপদ নকশা/বাস্তবায়ন শুরু করা।
