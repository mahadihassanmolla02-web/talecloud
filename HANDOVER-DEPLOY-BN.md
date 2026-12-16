# TaleCloud — Complete Source Package

এই ZIP-এ সম্পূর্ণ প্রজেক্টের source code, package manifest/lockfile, tests এবং deployment configuration আছে। `node_modules`, `dist`, `.env` এবং `server/data` ইচ্ছাকৃতভাবে রাখা হয়নি। এগুলো source package নয়; ব্যক্তিগত secrets, runtime data বা machine-specific build output।

## Windows / Git Bash

```bash
npm ci
npm run check:syntax
npm test
npm run build
npm start
```

## Railway

- Repository root-এ `Dockerfile` আছে; Railway-তে Dockerfile build ব্যবহার করুন।
- Persistent Volume `/data`-এ mount করুন, কারণ container-এর `TALECLOUD_DATA_DIR=/data` সেট করা আছে।
- প্রয়োজনীয় Supabase ও Telegram environment variables Railway Variables-এ দিন; `.env` GitHub-এ আপলোড করবেন না।
- TDLib native runtime এবং Telegram login/upload/download live test ছাড়া production readiness নিশ্চিত নয়।

## Netlify (শুধু frontend deploy হলে)

- Build command: `npm run build`
- Publish directory: `dist`
- API/backend আলাদা Railway service-এ চালু থাকতে হবে এবং frontend-এর API routing/proxy configuration সেই backend-এর সঙ্গে মিলতে হবে।

## এই প্যাকেজে যাচাইকৃত পরিবর্তন

1. `GET /api/cloud/data` এখন `requireTelegramApiAuth` ব্যবহার করে; middleware TDLib cookie session গ্রহণ করে এবং legacy auth fallback রাখে।
2. Desktop Sidebar ও Mobile Navigation থেকে Insights navigation entry সরানো হয়েছে।
3. Dockerfile-এ `npm ci`-এর পরে দ্বিতীয় `npm install` বাদ দেওয়া হয়েছে; package manifest/lockfile-এ `tdl` dependency আগেই রয়েছে।
4. `.dockerignore` যোগ করা হয়েছে, যাতে `.env`, `node_modules`, `server/data` ও local build output Docker context-এ না যায়।

## যাচাইয়ের সীমা

এই package তৈরির সময় Node syntax checks এবং পরিবর্তিত route/navigation assertions পাস করেছে। Railway image build, browser UI, Supabase session persistence, Telegram file recovery, download ও video preview live environment-এ এখনো end-to-end যাচাই করা হয়নি।
