# TaleCloud – Share/Auth/Thumbnail Recovery Fix

এই আপডেটে শুধু রিপোর্ট করা Cloud access, file recovery ও share-link সমস্যাগুলোর সংশোধন করা হয়েছে।

## পরিবর্তন

1. TDLib browser session-কে Cloud file metadata update, mirror/copies, repair এবং share-link create/list/revoke API-তে গ্রহণ করা হয়। আগে কয়েকটি endpoint শুধু legacy GramJS session দেখত; ফলে বৈধ TDLib login থাকা সত্ত্বেও `Your cloud session is unavailable. Please sign in again.` আসতে পারত।
2. Share dialog এখন same-origin credentials পাঠায় এবং share-list API-র আসল error দেখায়; ভুলভাবে empty link list দেখায় না।
3. Thumbnail recovery এখন local copy-এর পরে Supabase copy-ও চেষ্টা করে, তারপর Telegram recovery-তে যায়। Local path ফাঁকা বা disk copy অনুপস্থিত হলেও আর `path.basename(null)`-জাতীয় ব্যর্থতা হয় না।
4. TDLib-এ সংরক্ষিত Telegram message ID `Not Found` হলে ফাইলের সংরক্ষিত chat ID-তে exact filename দিয়ে message খুঁজে পুনরায় download চেষ্টা করে; সফল হলে নতুন message ID metadata-তে সংরক্ষণ করে।
5. Folder delete-এর বিদ্যমান আচরণ অক্ষত: folder record মুছে, ফাইলগুলো Cloud root-এ সরানো হয়; ফাইলের Telegram chat reference বজায় থাকে।

## যাচাই

- `node --check server/index.js` – passed
- `node --check server/store.js` – passed
- `node --check server/storage/router.js` – passed
- Full Vite build / integration test চালানো হয়নি, কারণ ZIP-এ `node_modules` নেই। Deploy করার আগে project environment-এ `npm ci`, `npm run build` এবং বাস্তব TDLib/Supabase account দিয়ে smoke test চালাতে হবে।

## সীমাবদ্ধতা

যদি কোনো ফাইলের local copy, Supabase object এবং Telegram message—তিন জায়গাতেই আর না থাকে, কোড দিয়ে আসল ফাইল পুনরুদ্ধার করা সম্ভব নয়।
