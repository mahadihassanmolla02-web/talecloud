# TaleCloud — Phase 19: TDLib Download / Preview / Recovery

**তারিখ:** ১৫ ডিসেম্বর ২০২৬  
**ফলাফল:** TDLib-authenticated cloud download, media preview এবং Telegram recovery path যুক্ত হয়েছে। এটি Phase 19-এর integration increment; real Telegram verification ছাড়া সম্পূর্ণ বা production-ready বলা হচ্ছে না।

## এই ধাপে করা পরিবর্তন

1. `TdlibTelegramService.downloadMessageMedia()` যোগ করা হয়েছে। এটি TDLib `getMessage` থেকে Photo/Document/Video/Audio/Voice/Video Note/Animation-এর file ID বের করে `downloadFile` চালায়।
2. TDLib file সত্যিই `is_downloading_completed` না হলে এবং local path না থাকলে ডাউনলোডকে সফল বলা হয় না।
3. `findMessageByFileName()` যোগ করা হয়েছে। Cloud metadata-তে Telegram Message ID না থাকলে Telegram chat-এ filename/caption দিয়ে খুঁজে কেবল একটি unambiguous match পাওয়া গেলে Recovery করা হয়।
4. `recoverTelegramMedia()` এখন TDLib session-এর ক্ষেত্রে shared `tdlibManager` ব্যবহার করে। TDLib-authenticated request GramJS-এ fallback করে না।
5. Cloud file `/media`, `/download`, `/metadata`, `/thumbnail` এবং bulk-download route-এ TDLib cookie authentication গ্রহণ করে; legacy GramJS/demo session fallback কেবল transitional compatibility-এর জন্য আছে।
6. Telegram chat media preview endpoint TDLib session দিয়ে media fetch করতে পারে। বর্তমান chat preview limit 100 MB বজায় রাখা হয়েছে।
7. Telegram video recovery আগের নিয়ম অনুযায়ী Railway upload disk-এ স্থায়ীভাবে cache করে না। Non-video recovery existing local cache behavior বজায় রাখে।
8. Existing file ownership check, Vault unlock check, E2E ciphertext marker/ZIP restriction এবং Supabase mirror read order অক্ষত রাখা হয়েছে।

## পরিবর্তিত ফাইল

- `server/index.js`
- `server/telegram/tdlib-telegram-service.js`
- `tests/backend/tdlib-telegram-service.test.js`
- `PHASE-19-DOWNLOAD-PREVIEW-RECOVERY-BN.md`

## যাচাই

| পরীক্ষা | ফলাফল |
|---|---:|
| `node --check server/index.js` | Pass |
| `node --check server/telegram/tdlib-telegram-service.js` | Pass |
| `node --check tests/backend/tdlib-telegram-service.test.js` | Pass |
| TDLib Telegram Service tests | **12/12 Pass** |

## এখনো যা পরীক্ষা করা হয়নি

- Native TDLib runtime দিয়ে real Telegram account-এ বড় ফাইল download/preview পরীক্ষা করা হয়নি।
- TDLib-এর installed version-এ `searchChatMessages` এবং `downloadFile(synchronous: true)` behavior live account-এ যাচাই করা হয়নি।
- Full backend suite, frontend suite ও Vite production build চালানো হয়নি; এই workspace-এ `node_modules` নেই।
- 100 MB-এর বেশি Telegram chat-browser preview/import সীমা আগের মতোই আছে; cloud-file recovery route-এর memory behavior আলাদা performance test পায়নি।
- TDLib download cache eviction/cleanup policy এবং crash recovery পরবর্তী hardening-এর কাজ।

**সতর্কতা:** এই ZIP-কে Phase 19 Complete বা production-ready বলা হচ্ছে না। পরের ধাপে live Telegram test, large-file streaming hardening, temporary file cleanup এবং TDLib Folder/Import/Sync route migration করতে হবে।
