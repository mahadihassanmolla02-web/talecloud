# TaleCloud — Railway Video Upload FIX STEP 2

## কী পরিবর্তন করা হয়েছে

1. ভিডিও আপলোডের আগে Telegram session এবং `TELEGRAM_API_ID` / `TELEGRAM_API_HASH` থাকা বাধ্যতামূলক। এগুলো না থাকলে ভিডিওকে Railway local storage-এ fallback করে সফল দেখানো হবে না।
2. ভিডিওর জন্য storage provider `telegram` বাধ্যতামূলক; Supabase mirror বা local fallback ব্যবহার হবে না। Telegram message ID না পাওয়া পর্যন্ত ভিডিওর cloud record তৈরি হবে না।
3. ভিডিও record-এ `localPath: null` রাখা হয়। সফল Telegram upload-এর পর direct multipart staging file মুছে ফেলা হয়।
4. Chunked upload-এ assembled ভিডিওকে আবার `/uploads`-এ কপি করা হয় না। একই temporary assembled file Telegram-এ পাঠানো হয়; সফল হলে chunk directory (parts + assembled file) cleanup হয়। এতে আগের মতো দ্বিতীয় পূর্ণ ভিডিও কপি তৈরি হয় না।
5. Telegram থেকে ভিডিও পুনরুদ্ধার/preview/download করলে bytes memory-তে ফেরত দেওয়া হয়; `recoverTelegramMedia` সেগুলো Railway `/uploads`-এ cache করে না।
6. Telegram sync এবং Telegram থেকে TaleCloud-এ media import করার সময় ভিডিওর জন্য স্থায়ী local copy তৈরি করা হয় না। Bulk download-এর জন্য প্রয়োজনীয় temporary copy request temp directory-তে থাকে এবং archive cleanup-এর সঙ্গে মুছে যায়।
7. Video repair action Telegram source যাচাই করে, কিন্তু Railway-এ নতুন local copy লেখে না।

## Railway-এ অস্থায়ী ডেটা সম্পর্কে গুরুত্বপূর্ণ কথা

এই architecture-এ browser থেকে আসা ভিডিও Telegram-এ পাঠানোর আগে backend-কে অস্থায়ীভাবে receive/chunk/assemble করতে হয়। তাই upload চলাকালীন Railway volume-এ temporary chunk/assembled file থাকতে পারে। Telegram upload সফল হলে এগুলো cleanup হয়। এটি zero-byte/zero-temporary-storage direct-to-Telegram upload নয়। সম্পূর্ণ hosting-free transfer চাইলে browser-to-Telegram direct MTProto upload আলাদা architecture হিসেবে তৈরি ও নিরাপত্তা-পরীক্ষা করতে হবে।

Resumable chunk upload চালু রাখতে upload চলাকালীন chunk data persistent volume-এ থাকে; তাই upload চলাকালীন Railway restart হলে resume সুবিধা বজায় রাখতে আগের volume configuration এখনো প্রয়োজন।

## যাচাই

- `node --check` — `server/index.js`, `server/store.js`, `server/chunk-uploads/store.js` এবং server subdirectories-এর JavaScript ফাইল: PASS.
- `node --test tests/backend/chunk-persistence.test.js`: 5/5 PASS (including synchronous temp cleanup).
- `node --test tests/backend/video-storage-policy.test.js`: 4/4 source-policy regression checks PASS.
- Full `npm ci` dependency installation দুইবার timeout হয়েছে; তাই full backend/client suite এবং Vite production build এই পরিবেশে সম্পন্ন হয়নি।
- Live Railway + Telegram credentials দিয়ে end-to-end upload পরীক্ষা করা হয়নি।

## Deploy-এর আগে

- Railway backend service-এ `TELEGRAM_API_ID`, `TELEGRAM_API_HASH` এবং ব্যবহারকারীর Telegram login session ঠিকমতো কাজ করছে নিশ্চিত করুন।
- SQL migration চালানোর প্রয়োজন এই STEP 2 পরিবর্তনে নেই।
- পুরোনো `/data/talecloud/uploads` বা `chunk-uploads`-এর ফাইল ম্যানুয়ালি delete করবেন না; আগে live upload/session ও DB reference যাচাই করতে হবে।
