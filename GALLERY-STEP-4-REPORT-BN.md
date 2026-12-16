# TaleCloud — Step 4: Gallery & Media Management (v1.1.6)

## এই ধাপে যা যোগ/উন্নত করা হয়েছে

1. **All Media view** — একই টাইমলাইনে ছবি ও ভিডিও একসাথে দেখা যায়।
2. **Albums view** — Cloud Folder-কে Album হিসেবে দেখায়; কভার ছবি/ভিডিও, মোট আইটেম, ছবি ও ভিডিওর সংখ্যা দেখায়। Album খুললে সংশ্লিষ্ট Folder-এর সব ছবি/ভিডিও মিশ্র Timeline-এ দেখা যায়।
3. **Media Information panel** — Viewer থেকে Info চাপলে ফাইলের নাম, MIME type, সাইজ, মাত্রা, format, color space, orientation, duration, folder এবং upload date দেখা যায়।
4. **নিরাপদ Metadata API** — `/api/cloud/files/:id/metadata`; authentication ও file ownership যাচাই করে। Vault ফাইলের ক্ষেত্রে Vault unlock যাচাই করে। EXIF GPS/location তথ্য API response-এ প্রকাশ করা হয় না।
5. আগের Timeline, Month/Folder filter, lazy thumbnail, fullscreen image/video viewer, zoom, keyboard navigation, video seek ও download অক্ষত রাখা হয়েছে।
6. Gallery client tests এবং backend metadata access/privacy tests যোগ করা হয়েছে।

## আগের থেকেই থাকা সুবিধা (এই ধাপে নতুন নয়)

- দিন/মাস অনুযায়ী Timeline grouping
- WebP thumbnail cache
- Video preview, duration probe এবং playback controls
- People/Face grouping-এর আলাদা People view

## যাচাইয়ের অবস্থা

- `node --check server/index.js` — সফল
- `node --check tests/backend/gallery.test.js` — সফল
- Full `npm ci` — সময়সীমার মধ্যে শেষ হয়নি; partial `node_modules` তৈরি হয়েছে।
- `npm test` — চালানোর চেষ্টা করা হয়েছে, কিন্তু incomplete dependency install-এর কারণে server start হয়নি (`dotenv/config` missing)।
- Vite build ও Vitest client tests — dependency install অসম্পূর্ণ থাকায় চালানো যায়নি।
- Live Telegram/Supabase media test — চালানো হয়নি।

## সীমাবদ্ধতা / পরবর্তী উন্নয়ন

- Subtitle upload/track management এখনো নেই।
- Video transcoding ও multiple quality rendition এখনো নেই; বর্তমানে original video stream করা হয়।
- EXIF GPS intentionally hidden; date/time taken এবং camera make/model parsing পরবর্তী উন্নয়ন হতে পারে।
- Album হলো বিদ্যমান Cloud Folder-ভিত্তিক; আলাদা album database/table যোগ করা হয়নি।

## Deploy note

এই আপডেট Railway Persistent Volume সেটআপের ওপর নির্ভর করে না। আগের সিদ্ধান্ত অনুযায়ী `/data` Volume ও `TALECLOUD_DATA_DIR=/data/talecloud` কাজগুলো হোল্ডে আছে।
