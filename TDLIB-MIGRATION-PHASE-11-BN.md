# TaleCloud — TDLib Migration Phase 11

## এই ধাপে যা করা হয়েছে
- `server/telegram/tdlib-doctor.js`-এর preflight function-এ architecture এবং dependency/path resolver injectable করা হয়েছে, যাতে Windows runtime যাচাই নির্ভরযোগ্যভাবে unit-test করা যায়।
- Windows x64 ছাড়া অন্য architecture হলে native runtime load করার আগেই স্পষ্ট error দেয়—এটি test করা হয়েছে।
- Windows x64-এর জন্য complete mocked runtime preflight সফল হওয়ার test যোগ করা হয়েছে।
- আগের auth, manager, runtime এবং doctor tests পুনরায় চালানো হয়েছে।

## যাচাই
- `node --check server/telegram/tdlib-doctor.js` — সফল
- `node --check server/telegram/tdlib-runtime.js` — সফল
- `node --check server/telegram/tdlib-manager.js` — সফল
- `node --check server/index.js` — সফল
- Focused TDLib tests: ১৫টি সফল, ০টি ব্যর্থ।

## Dependency install অবস্থা
- `npm install --save-exact tdl@8.1.0 prebuilt-tdlib@0.1008071.0 --no-audit --no-fund` চালানো হয়েছিল, কিন্তু নির্ধারিত সময়ের মধ্যে শেষ হয়নি (timeout)।
- তাই `package.json` বা `package-lock.json`-এ হাতে dependency entry যোগ করা হয়নি।
- `tdl` ও `prebuilt-tdlib` বাস্তবে ইনস্টল হয়েছে—এমন দাবি করা হচ্ছে না।

## গুরুত্বপূর্ণ সীমাবদ্ধতা
- এই ধাপের Windows x64 preflight test mocked; এটি আসল `tdjson.dll` load করে না।
- বাস্তব TDLib native initialization, Telegram login, frontend integration, profile/chat/file route migration এখনো বাকি।
- GramJS এখনো project-এ আছে এবং বিদ্যমান Telegram routes সেটিই ব্যবহার করছে।
- Supabase, website design এবং production deployment অপরিবর্তিত।

## পরবর্তী ধাপ
1. npm registry সংযোগ সচল হলে `tdl` ও `prebuilt-tdlib` install করে lockfile তৈরি।
2. Windows x64-এ `npm run check:tdlib` চালিয়ে dependency preflight।
3. আসল native library দিয়ে login ছাড়াই TDLib client initialization smoke test।
4. তারপর TaleCloud session/auth contract এবং Telegram routes পর্যায়ক্রমে TDLib-এ স্থানান্তর।
