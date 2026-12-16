# TaleCloud — Phase 18 Upload Migration Progress

**তারিখ:** ১৫ ডিসেম্বর ২০২৬  
**ফলাফল:** TDLib-authenticated single upload এবং resumable chunk upload-এর Telegram delivery path যুক্ত হয়েছে। Phase 18 সম্পূর্ণ নয়।

## এই ধাপে করা পরিবর্তন

1. নতুন `requireCloudUploadAuth` middleware যোগ করা হয়েছে। এটি বৈধ `tale_tdlib_auth` cookie থেকে TaleCloud user ID ও Telegram user ID আলাদা করে নেয়; পুরোনো GramJS/demo auth এখনো transitional fallback হিসেবে আছে।
2. Single upload এবং resumable upload-এর start/status/chunk/complete/cancel route-গুলো TDLib browser session গ্রহণ করে।
3. `deliverUploads()` এখন TDLib client পেলে `TdlibTelegramService.sendLocalFile()` ব্যবহার করে; TDLib session-এ GramJS `sendFile()` ব্যবহার করে না।
4. Photo, video ও document-এর জন্য আলাদা TDLib input message content পাঠানো হয়।
5. Telegram video আগের নিয়মেই Telegram-only; Telegram delivery confirm না হলে metadata record তৈরি হয় না।
6. Existing cloud metadata, E2E TCE2 validation, Supabase mirror এবং upload chunk checksum flow অক্ষত রাখা হয়েছে।
7. TDLib account-এর self chat অথবা আগে থেকে linked folder chat ID-তে delivery সমর্থিত।

## পরিবর্তিত ফাইল

- `server/index.js`
- `tests/backend/tdlib-telegram-service.test.js`

## বাস্তব পরীক্ষা

| পরীক্ষা | ফলাফল |
|---|---:|
| `node --check server/index.js` | Pass |
| `node --check server/telegram/tdlib-telegram-service.js` | Pass |
| `node --check tests/backend/tdlib-telegram-service.test.js` | Pass |
| TDLib Telegram Service tests | **9/9 Pass** |

## এখনো অসম্পূর্ণ / সতর্কতা

- Native TDLib runtime দিয়ে আসল Telegram account-এ file send পরীক্ষা করা হয়নি।
- TDLib upload-এর real byte-level progress, pause/resume/retry/cancel এখনো যুক্ত হয়নি; বর্তমান progress status coarse-grained।
- TDLib-authenticated upload-এ নতুন Telegram private group/folder auto-create করা হয়নি। নতুন বা unlinked folder-এর file আপাতত account-এর self chat-এ যাবে; linked folder থাকলে তার chat ID ব্যবহার হবে।
- Legacy GramJS upload path এখনো আছে; পুরোনো auth-সহ বাকি routes migration শেষ না হওয়া পর্যন্ত dependency সরানো যাবে না।
- Full backend/client test suite, dependency install এবং production build চালানো হয়নি; `node_modules` এই workspace-এ নেই।

**এটি Phase 18-এর প্রথম integration increment, production-ready বা সম্পূর্ণ Phase 18 নয়।** পরের ধাপে TDLib private folder/group creation, upload progress/retry handling এবং real upload verification করতে হবে।
