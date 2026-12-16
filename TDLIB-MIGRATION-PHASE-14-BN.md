# TaleCloud TDLib Migration — Phase 14

## এই ধাপে করা পরিবর্তন

1. `TdlibAuthService` এখন একই OTP/2FA ধাপে Telegram-এর rejected code/password callback retry সমর্থন করে। আগে retry callback-এ সরাসরি error ছুড়ে login flow শেষ হয়ে যেত।
2. 2FA এখনো optional: Telegram account-এ Two-Step Verification সক্রিয় থাকলেই TDLib password callback ব্যবহার করে। 2FA বন্ধ থাকলে OTP-এর পরই login সম্পন্ন হওয়ার existing behavior অক্ষত।
3. `server/index.js`-এ auth service-কে exported singleton `tdlibManager` inject করা হয়েছে। ফলে auth এবং পরবর্তী TDLib operations একই in-process account registry ব্যবহার করবে; আলাদা manager registry তৈরি হবে না।
4. Retry behavior-এর জন্য regression test যোগ করা হয়েছে।

## যাচাই

- `node --check server/index.js` — PASS
- `node --check server/telegram/tdlib-manager.js` — PASS
- `node --check server/telegram/tdlib-runtime.js` — PASS
- `node --check server/telegram/tdlib-auth.js` — PASS
- `node --check tests/backend/tdlib-auth.test.js` — PASS
- `node --test tests/backend/tdlib-auth.test.js tests/backend/tdlib-manager.test.js` — **10 passed, 0 failed**

## এখনও অসম্পূর্ণ / সতর্কতা

- Frontend-এর মূল login flow এখনও legacy `/api/auth/*` route ব্যবহার করে; Phase 14-এ তা বদলানো হয়নি।
- `server/index.js`-এর GramJS imports, helper এবং Telegram operation routes এখনও সক্রিয়। GramJS dependency এখনো সরানো হয়নি।
- Durable TDLib web session cookie এবং Telegram account ↔ TaleCloud user mapping এখনো তৈরি হয়নি।
- Existing TDLib target directory conflict-এর নিরাপদ account-recovery policy এখনো বাকি।
- Archive-এ `node_modules` নেই; তাই full `npm run test:all` এবং Vite build চালানো যায়নি।
- Real Telegram OTP/2FA login, native TDLib network authorization এবং upload/download end-to-end পরীক্ষা করা হয়নি।

## পরবর্তী ধাপ

Phase 15-এ durable opaque TDLib login session + verified Telegram account identity mapping design/implement করতে হবে। এরপর login frontend contract-এ switch করা হবে; তার আগে Telegram storage operations migrate করা চলবে না।

**এই phase-কে TDLib migration complete বলা হচ্ছে না। GramJS এখনো active।**
