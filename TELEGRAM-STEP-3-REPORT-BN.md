# TaleCloud — Step 3: Telegram Integration (সম্পূর্ণ আপডেট)

রিলিজ: **1.1.5**

## Step 3-এর অবশিষ্ট কাজ সম্পন্ন

1. **Message Pagination:** প্রথম ৫০টি মেসেজের পর `Load older messages` দিয়ে আগের মেসেজ আনা যায়। Telegram `offsetId` cursor ব্যবহার করা হয়েছে; আগের পেজের মেসেজ ডুপ্লিকেট না করে বর্তমান তালিকার আগে যুক্ত হয় এবং scroll position ধরে রাখার চেষ্টা করে।
2. **Media Filter:** All, Photos, Videos, Audio, Documents, Archives এবং Other files filter যোগ হয়েছে।
3. **Date Filter:** যেকোনো সময়, শেষ ৭ দিন এবং শেষ ৩০ দিনের মেসেজ filter করা যায়।
4. **Size Filter:** ১০ MB পর্যন্ত এবং ১০ MB-এর বেশি মিডিয়া আলাদা করা যায়।
5. **Destination Folder Picker:** Cloud folder list থেকে গন্তব্য বেছে Telegram media save করা যায়; Root folder-এও save করা যায়। Backend-এ folder ownership যাচাই থাকে।
6. **Large Media Import:** Telegram থেকে Save করার সময় GramJS `downloadMedia(..., { outputFile })` ব্যবহার করে সরাসরি server disk-এ লেখা হয়; বড় ফাইলকে Node.js memory-তে Buffer হিসেবে ধরে রাখা হয় না। Import cap 2 GB।
7. **Integrity:** Disk-এ নামার পরে SHA-256 stream hash তৈরি হয়; ফাইল record-এ Telegram chat/message reference থাকে।
8. **Duplicate protection:** একই Telegram chat/message আগে import হয়ে থাকলে duplicate record তৈরি হয় না।
9. **Regression tests যোগ:** Pagination, folder selection, filter behavior এবং invalid pagination cursor-এর জন্য test case যোগ করা হয়েছে।

## File size ও storage policy

- Preview/inline playback-এর সীমা এখনো **100 MB**; বড় ভিডিও/ডকুমেন্টের জন্য Save to TaleCloud ব্যবহার করতে হবে।
- Import cap **2 GB**। এর বেশি ফাইল এই release-এ import হবে না।
- Imported bytes server-এর upload directory-তে থাকে এবং metadata TaleCloud Cloud File record-এ যায়। Railway Persistent Volume এখনো সেটআপ করা হয়নি—এটি ব্যবহারকারী নির্দেশ অনুযায়ী পরের জন্য হোল্ডে। তাই server redeploy/restart-এর পর local imported bytes টিকে থাকবে—এমন নিশ্চয়তা দেওয়া যাচ্ছে না।
- Telegram import-এর জন্য স্বয়ংক্রিয় Supabase Storage mirror চালু করা হয়নি। Existing storage/mirror workflow ব্যবহার করে প্রয়োজন হলে আলাদা করে mirror করতে হবে।
- Supabase mirror-এ বড় ফাইল পাঠানো এই ধাপের অংশ নয়; বর্তমান Supabase provider-এর configured file-size limit প্রযোজ্য।

## যাচাইয়ের ফল

- `node --check server/index.js` — PASS.
- Backend test file `node --check` — PASS.
- TypeScript parser দিয়ে `TelegramChatView.jsx` এবং client test JSX parse — PASS.
- GramJS documentation অনুযায়ী `downloadMedia`-এর `outputFile` path দিলে ফাইল disk-এ লেখা হয় এবং Buffer ফেরত দেয় না — implementation এই API ব্যবহার করে।
- `npm ci --ignore-scripts --no-audit --no-fund` 120 সেকেন্ডের মধ্যে শেষ হয়নি; ফলে `dotenv` dependency পাওয়া যায়নি।
- Backend tests চালানোর চেষ্টা করা হয়েছে, কিন্তু server startup `ERR_MODULE_NOT_FOUND: dotenv`-এ ব্যর্থ হয়েছে।
- Vite production build এবং Vitest runtime tests সম্পন্ন করা যায়নি।
- বাস্তব Telegram account দিয়ে live integration test করা হয়নি। তাই pagination cursor, disk download এবং live session behavior deploy-এর পর বাস্তব account দিয়ে যাচাই করতে হবে।

## Deploy-এর পর live verification checklist

1. ZIP extract করে সব project file একসাথে update/commit করুন।
2. Railway build ও start log সফল কিনা দেখুন।
3. Real Telegram session দিয়ে login করুন।
4. Private Chat, Group এবং Channel খুলে `Load older messages` পরীক্ষা করুন।
5. Photo/Video/Audio/Document filter, date filter এবং size filter পরীক্ষা করুন।
6. একটি Cloud folder নির্বাচন করে media save করুন; Cloud File Manager-এ সঠিক folder-এ এসেছে কি না দেখুন।
7. 100 MB-এর বেশি কিন্তু 2 GB-এর কম একটি file import পরীক্ষা করুন; 100 MB-এর বেশি media inline preview না হওয়া স্বাভাবিক।

## Step 3-এর অবশিষ্ট সীমাবদ্ধতা

- Automated tests ও Vite build dependency installation সম্পূর্ণ না হওয়া পর্যন্ত unverified।
- Live Telegram integration test প্রয়োজন।
- Preview 100 MB-এ সীমাবদ্ধ; import সর্বোচ্চ 2 GB।
- Railway Persistent Volume এবং optional Supabase mirror policy পরবর্তী deployment/storage setup-এ করতে হবে।
