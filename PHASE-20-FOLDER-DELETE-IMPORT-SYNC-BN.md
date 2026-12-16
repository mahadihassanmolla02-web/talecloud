# Phase 20 — Folder, Delete, Telegram Import & Cloud Sync (TDLib)

এই পর্যায়ে TDLib login ব্যবহারকারীদের জন্য নিচের backend পথগুলো যোগ/মাইগ্রেট করা হয়েছে। Legacy GramJS login পথটি আপাতত fallback হিসেবে রাখা হয়েছে।

## যা যুক্ত হয়েছে

1. **Telegram-linked folder creation:** TDLib `createNewSupergroupChat` দিয়ে নতুন private supergroup তৈরি করে folder record-এ chat ID সংরক্ষণ করা হয়। Linked folder হলে নতুন Telegram group তৈরি হয় না।
2. **Telegram media import:** Save endpoint এখন TDLib cookie authentication গ্রহণ করে। Document/photo/audio ইত্যাদি TDLib download path থেকে app upload storage-এ কপি হয়; ভিডিওর ক্ষেত্রে শুধু Telegram metadata record তৈরি হয়—ভিডিওকে `UPLOADS_DIR`-এ কপি বা স্থায়ী cache করা হয় না। 2 GB import limit এবং duplicate message check বজায় আছে।
3. **Single permanent delete:** TDLib session হলে আগে Telegram message revoke/delete হয়, সফল হলে TaleCloud record ও share record মুছে। Telegram delete ব্যর্থ হলে TaleCloud record রাখা হয়।
4. **Bulk permanent delete:** একই নিরাপত্তা নিয়মে TDLib message delete এবং পরে TaleCloud record cleanup করা হয়। Trash/restore/move আচরণ আগের মতো।
5. **Cloud sync:** TDLib login-এর জন্য folder-linked Telegram chats থেকে media message metadata scan করে TaleCloud-এ missing record যোগ করা হয়। Existing file keys দেখে duplicate এড়ানো হয়। এই TDLib sync branch missing non-video local copy recovery চালায় না; recovery আলাদা endpoint/flow-তে থাকে।

## ভিডিও স্টোরেজ নীতি

Telegram video import করার সময় `downloadMessageMedia()` চালানো হয় না এবং Railway app-এর `uploads` directory-তে ভিডিও কপি করা হয় না। ভিডিও Telegram-backed metadata হিসেবে থাকে। Preview/download request-এর সময় TDLib নিজস্ব download path ব্যবহার করতে পারে; সেটি স্থায়ী app upload copy নয়।

## যাচাই

- `node --check server/index.js` — passed
- `node --check server/telegram/tdlib-telegram-service.js` — passed
- `node --check tests/backend/tdlib-telegram-service.test.js` — passed
- `node --test tests/backend/tdlib-telegram-service.test.js` — 14/14 passed

## এখনো live যাচাই বাকি

- Railway/production-এ TDLib native runtime দিয়ে private supergroup create test
- Telegram account-এ real document/video import, preview, delete ও sync test
- Full backend/client test suite এবং production build (এই workspace-এ dependencies install করা নেই)

**সতর্কতা:** Production-এ চালানোর আগে staging Telegram account দিয়ে folder create/delete এবং video import যাচাই করুন। TDLib-এর internal file database/download cache-এর lifecycle আলাদা করে server deployment-এ পরীক্ষা করা প্রয়োজন।
