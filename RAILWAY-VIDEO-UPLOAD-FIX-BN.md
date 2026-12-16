# TaleCloud — Railway Video Upload Fix (Step 1)

## কোডে কী পরিবর্তন করা হয়েছে

1. Railway পরিবেশ শনাক্ত হলে `TALECLOUD_DATA_DIR` না থাকলে সার্ভার লগে স্পষ্ট ERROR দেখাবে। আগে Railway-এর `/app/server/data`-এর মতো ephemeral path-কে ভুল করে persistent বলে দেখানোর ঝুঁকি ছিল।
2. `/api/storage/status` এখন `dataRoot.persistent` এবং `dataRoot.railwayVolumeRequired` দিয়ে storage configuration সমস্যা দেখায়।
3. Railway deployment guide-এ Volume, environment variable এবং single-replica শর্ত স্পষ্ট করা হয়েছে।
4. তিনটি regression test যোগ হয়েছে।

## Railway Dashboard-এ একবার সেটআপ করতে হবে

1. Railway Project → TaleCloud backend service → **Volumes** → **Add Volume**।
2. Volume mount path দিন: `/data`।
3. backend service-এর **Variables**-এ যোগ করুন:
   `TALECLOUD_DATA_DIR=/data/talecloud`
4. backend service-এ একটি replica রাখুন, কারণ একটি Railway Volume একাধিক replica-র মধ্যে shared নয়।
5. Save করে redeploy করুন।
6. deploy সফল হলে `https://YOUR-DOMAIN/api/storage/status` খুলুন। `dataRoot.persistent` true এবং `dataRoot.railwayVolumeRequired` false থাকা চাই।

**গুরুত্বপূর্ণ:** শুধু environment variable যোগ করলে হবে না; Volume-টি backend service-এ সত্যি mount থাকতে হবে। এই কোড পরিবর্তন Railway Dashboard-এ Volume নিজে থেকে তৈরি করতে পারে না।

## কী কী একই persistent directory ব্যবহার করবে

`TALECLOUD_DATA_DIR` এখন server local store (`store.json`), Telegram sessions (`telegram-sessions.json`), upload chunks, finished local uploads এবং thumbnails-এর মূল directory। তাই `/data/talecloud` একইভাবে সবগুলোর জন্য ব্যবহৃত হবে।

## SQL

এই ধাপে কোনো SQL বা Supabase migration পরিবর্তন করা হয়নি এবং নতুন SQL চালানোর প্রয়োজন নেই।

## যাচাই

- `node --check server/index.js` — PASS
- `node --check server/storage/data-dir.js` — PASS
- `node --test tests/backend/data-dir-status.test.js tests/backend/chunk-persistence.test.js` — 7 PASS
- Live Railway deployment, mounted Volume এবং Telegram delivery এই local environment থেকে যাচাই করা সম্ভব নয়; Railway-তে Volume সেটআপের পর পরীক্ষা করতে হবে।
