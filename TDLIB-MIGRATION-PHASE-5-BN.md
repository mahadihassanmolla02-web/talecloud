# TaleCloud — TDLib Migration Phase 5

## এই ধাপে সম্পন্ন
- TDLib login সফল হওয়ার পর `getMe` থেকে Telegram account ID যাচাই করা হয়।
- অস্থায়ী login workspace-কে স্থায়ী Telegram account directory-তে promote করার manager API যোগ করা হয়েছে।
- directory move করার আগে TDLib client বন্ধ করা হয়; এরপর স্থায়ী directory থেকে client পুনরায় খোলা হয়, যাতে TDLib-এর নিজস্ব database/session পরবর্তী server start-এ restore করার ভিত্তি থাকে।
- একই Telegram account-এর স্থায়ী directory আগে থেকেই থাকলে সেটি overwrite করা হয় না।
- filesystem move ব্যর্থ হলে অস্থায়ী login workspace পুনরায় খোলার best-effort recovery যোগ করা হয়েছে।
- 2FA বন্ধ থাকলে OTP-এর পর সরাসরি ready এবং 2FA চালু থাকলে password callback-এর পর ready—দুই flow-ই আগের মতো রাখা হয়েছে।

## যাচাই
- `node --check server/index.js` — সফল
- `node --check server/telegram/tdlib-runtime.js` — সফল
- `node --check server/telegram/tdlib-manager.js` — সফল
- `node --check server/telegram/tdlib-auth.js` — সফল
- `node --test tests/backend/tdlib-auth.test.js` — ৩টি test সফল
- পূর্ণ backend/client test ও Vite build চালানো যায়নি, কারণ এই workspace-এ `node_modules` নেই।

## এখনো অসম্পূর্ণ — গুরুত্বপূর্ণ
- TDLib auth service এখনো TaleCloud-এর `/api/auth/*` route বা frontend-এর সঙ্গে যুক্ত নয়।
- স্থায়ী account directory promotion mock manager দিয়ে unit-test করা হয়েছে; বাস্তব `tdl`/`libtdjson` দিয়ে filesystem + native restore smoke test হয়নি।
- `tdl` package ও matching lockfile এখনো project dependency হিসেবে স্থায়ীভাবে যোগ করা হয়নি।
- GramJS এখনো login, profile, chats, uploads/downloads, media, sync এবং storage route-এ ব্যবহৃত হচ্ছে।
- Docker/native Linux build, Windows local TDLib runtime, real Telegram login, এবং end-to-end local test বাকি।
- Railway, Supabase বা production-এ কোনো পরিবর্তন করা হয়নি।

## পরবর্তী ধাপ
1. Windows local runtime-এর জন্য compatible `tdjson.dll`/prebuilt TDLib নির্বাচন ও smoke test।
2. TDLib auth-এর HTTP API তৈরি: start, submit OTP, submit 2FA only when requested, status, cancel; existing CSRF/origin/rate-limit/session protections বজায় রাখা।
3. TDLib session cookie/auth resolution যোগ করে Telegram profile/chat/file route একে একে TDLib adapter-এ স্থানান্তর।
4. পূর্ণ local regression test শেষে GramJS dependency/import অপসারণ।
5. সবকিছু লোকাল PC-তে যাচাইয়ের পরেই production/Railway deploy।

## নিরাপত্তা
OTP, 2FA password, Telegram API hash বা session secret chat-এ পাঠাবেন না। Real login চালুর আগে auth session-কে server-side-এ নিরাপদে bind করা, rate-limit, expiry, cancellation এবং CSRF/origin checks নিশ্চিত করতে হবে।
