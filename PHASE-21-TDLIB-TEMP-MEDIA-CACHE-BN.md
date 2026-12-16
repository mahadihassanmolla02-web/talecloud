# Phase 21 — TDLib Temporary Media Cache Cleanup

এই ধাপে Phase 20-এর ভিডিও স্টোরেজ নীতিকে আরও শক্ত করা হয়েছে। শুধু TaleCloud-এর `uploads` ফোল্ডারে ভিডিও কপি না করাই নয়, TDLib দিয়ে কোনো মিডিয়া ডাউনলোড করে ব্যবহার শেষ হলে TDLib-এর local downloaded-file cache-ও পরিষ্কার করার চেষ্টা করা হয়।

## পরিবর্তন

1. `TdlibTelegramService.deleteDownloadedFile()` যোগ হয়েছে; এটি TDLib `deleteFile` request ব্যবহার করে।
2. Telegram media preview endpoint-এ bytes পড়ার পর TDLib local file cleanup করা হয়।
3. TDLib recovery-তে bytes পড়ার পর TDLib cache cleanup করা হয়। Non-video media প্রয়োজন হলে TaleCloud-এর স্থায়ী upload cache-এ কপি হয়; video bytes শুধু response-এর জন্য memory-তে থাকে।
4. Bulk ZIP download-এ TDLib থেকে অস্থায়ীভাবে আনা ফাইল পড়ার পর TDLib cache cleanup করা হয়।
5. Non-video Telegram import-এ temporary import copy তৈরি হওয়ার পর TDLib cache cleanup করা হয়।
6. Cleanup ব্যর্থ হলে মূল preview/import/download কাজ বন্ধ হয় না; warning log হয় এবং operation চলতে পারে।

## ভিডিও নীতি

- Telegram video import-এর সময় video download করা হয় না।
- Railway `UPLOADS_DIR`-এ স্থায়ী video copy তৈরি করা হয় না।
- Preview/recovery/bulk download-এর সময় প্রয়োজনমতো TDLib download হয়; response/temporary processing-এর জন্য bytes ব্যবহারের পর TDLib `deleteFile` দিয়ে local downloaded file সরানোর চেষ্টা করা হয়।
- TDLib-এর database metadata বা Telegram cloud original মুছে ফেলা হয় না; কেবল নির্দিষ্ট downloaded local file cache remove করার request পাঠানো হয়।

## যাচাই

- `node --check server/index.js`
- `node --check server/telegram/tdlib-telegram-service.js`
- `node --check tests/backend/tdlib-telegram-service.test.js`
- `node --test tests/backend/tdlib-telegram-service.test.js`

Live Railway + Telegram account test এখনও প্রয়োজন। TDLib `deleteFile` runtime behavior, open file handles, এবং repeated preview/download behavior staging-এ যাচাই করতে হবে। Cleanup best-effort; Railway volume-এ আগের পুরোনো TDLib cache থাকলে তা এই কোড নিজে থেকে sweep করে না।
