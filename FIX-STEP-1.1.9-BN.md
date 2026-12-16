# TaleCloud Web v1.1.9 — Fix Update

তারিখ: ২০২৬-১২-১০

## এই ধাপে নিশ্চিতভাবে যে বাগটি ঠিক করা হয়েছে

### Vault upload-এ পুরোনো authentication token ব্যবহারের ঝুঁকি

`src/lib/uploadManager.js`-এর `runQueue` callback `getExtraHeaders` ব্যবহার করছিল, কিন্তু React callback dependency list-এ `getExtraHeaders` ছিল না। ফলে অ্যাপ rerender হয়ে Vault unlock token নতুন হলেও upload queue পুরোনো callback ধরে রাখতে পারত। এতে Vault upload-এ পুরোনো `x-vault-token` পাঠিয়ে 401/authorization failure হতে পারত।

**সমাধান:** `getExtraHeaders`-কে `runQueue`-এর dependency list-এ যোগ করা হয়েছে।

**Regression test:** `tests/client/uploadManager.test.jsx`-এ পরীক্ষা যোগ হয়েছে—component rerender-এর পর Vault upload যেন সর্বশেষ token পাঠায়।

## সংস্করণ

`package.json` এবং `package-lock.json`-এর version `1.1.8` থেকে `1.1.9` করা হয়েছে, যাতে ZIP-এর version ও package metadata এক থাকে।

## যাচাই

- `node --check server/index.js` — PASS
- `node --check server/store.js` — PASS
- `node --check server/chunk-uploads/store.js` — PASS
- `node --check server/security/vault.js` — PASS
- `node --check src/lib/uploadManager.js` — PASS
- Backend chunk persistence tests — 4 PASS
- Vault crypto tests — 2 PASS

## এখনো সম্পূর্ণ যাচাই হয়নি

এই ZIP-এ `node_modules` নেই। তাই client Vitest regression test, সম্পূর্ণ backend integration suite এবং Vite production build এই পরিবেশে চালানো যায়নি। নতুন client test-টি যোগ করা হয়েছে, কিন্তু সেটি execute হয়েছে বলে দাবি করা হচ্ছে না।

## SQL

এই ধাপে কোনো SQL বা Supabase migration পরিবর্তন করা হয়নি। কোনো SQL চালানোর প্রয়োজন নেই।

## গুরুত্বপূর্ণ সীমাবদ্ধতা

এই ধাপটি Vault upload token refresh-এর একটি নিশ্চিত code-level bug ঠিক করেছে। Telegram OTP live login, deployed server-এর persistent disk, Telegram API credentials, Supabase connectivity এবং screenshot-এ দেখা প্রতিটি runtime failure এখনো live environment-এ end-to-end যাচাই করা বাকি।
