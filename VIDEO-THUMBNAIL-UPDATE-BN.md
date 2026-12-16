# TaleCloud — Video Thumbnail Update

## এই ধাপে
- Gallery grid-এ ভিডিওর URL-কে `<img>` হিসেবে দেখানোর ভুলটি সংশোধন করা হয়েছে।
- ভিডিও element থেকে browser-side decoded frame নিয়ে ছোট JPEG poster তৈরি করা হয়।
- Poster শুধু gallery tile-এর UI-তে ব্যবহৃত হয়; আসল ভিডিও ফাইল পরিবর্তন করা হয় না।
- Video player ও download endpoint অপরিবর্তিত রাখা হয়েছে।
- কোনো নির্দিষ্ট MB সীমা যোগ করা হয়নি।

## সীমাবদ্ধতা
- এটি browser-side preview frame; সার্ভারে স্থায়ী thumbnail cache তৈরি করে না।
- Browser/codec যদি ভিডিও frame decode বা canvas export করতে না পারে, tile-এ video icon fallback দেখাবে।
- Authenticated media endpoint ও live Railway/Telegram account দিয়ে end-to-end পরীক্ষা এখনো প্রয়োজন।
- Browser preview সফল হতে ভিডিও format/browser codec সমর্থিত হতে হবে।

## পরিবর্তিত ফাইল
- `src/components/views/GalleryView.jsx`

## নিরাপত্তা
এই source package-এ `.env`, Telegram session, `server/data`, `node_modules` বা user uploads অন্তর্ভুক্ত নয়।
