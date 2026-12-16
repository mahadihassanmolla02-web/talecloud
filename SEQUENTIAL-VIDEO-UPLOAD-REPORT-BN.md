# Sequential Video Upload — Regression Guard

## এই ZIP-এ যাচাই করা বর্তমান pipeline

১. Browser queue একবারে একটি file নেয়।
২. ওই file-এর সব chunk server-এ পাঠানো হয়।
৩. `/api/cloud/uploads/:id/complete` কল করা হয়।
৪. Backend assembled file যাচাই করে Telegram-এ পাঠায়। Telegram message ID না পাওয়া পর্যন্ত delivery ধাপ শেষ হয় না।
৫. Backend file record সংরক্ষণ করে এবং complete response ফেরত দেয়।
৬. কেবল response ফেরার পর browser queue পরের file শুরু করে।

অর্থাৎ দ্বিতীয় ভিডিওর server upload শুরু হওয়ার আগেই প্রথম ভিডিওর Telegram delivery ও record persistence শেষ হয়। `100% / Completed` status server-এর complete response পাওয়ার পরই দেখানো হয়; Telegram delivery চলাকালে client 99% / “Saving to Telegram” পর্যায়ে থাকে।

## এই আপডেটে যোগ করা হয়েছে

- Upload manager-এ strict sequencing contract-এর code comment যোগ করা হয়েছে, যাতে ভবিষ্যৎ পরিবর্তনে await boundary ভুল করে সরানো না হয়।
- Client regression test যোগ করা হয়েছে: প্রথম ভিডিওর Telegram delivery আটকে রেখে পরীক্ষা করে যে দ্বিতীয় ভিডিওর server upload শুরু হয় না; প্রথম delivery শেষ হলে তবেই দ্বিতীয়টি শুরু হয়।

## গুরুত্বপূর্ণ সীমাবদ্ধতা

- `TELEGRAM_UPLOAD_WORKERS` একটি ফাইলের Telegram multipart upload-এর অংশগুলো parallel করে; এটি একাধিক ভিডিও একসাথে পাঠায় না।
- Telegram/Railway network বা Telegram rate limit-এর কারণে delivery ধীর হলে queue অপেক্ষা করবে—এটাই strict sequential policy।
- এই environment-এ `node_modules` নেই; dependency install করা হয়নি। তাই নতুন Vitest test execute করা যায়নি। এটি source-level regression test হিসেবে যোগ করা হয়েছে; live Railway/Telegram end-to-end test এখনো প্রয়োজন।
