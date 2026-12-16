# Phase 24 — TDLib Upload Repair (Bangla)

## এই Phase-এ কী পরিবর্তন হয়েছে

1. Saved Messages-এ আপলোডের আগে Telegram user ID-কে সরাসরি TDLib chat ID হিসেবে ব্যবহার করা বন্ধ করা হয়েছে।
2. TDLib-এর `getMe` এবং `createPrivateChat` দিয়ে Saved Messages-এর প্রকৃত chat ID resolve করা হয়।
3. `InputFile is not specified` এবং `Chat not found` TDLib error server log-এ স্পষ্টভাবে ধরা হয় এবং API-তে নির্দিষ্ট diagnostic code/message দেওয়া হয়।
4. আগের TDLib `inputFileLocal` upload structure অপরিবর্তিত রাখা হয়েছে; mock tests-এ photo/video/document payload যাচাই করা হয়েছে।
5. নির্বাচিত folder-এর Telegram chat ID থাকলে সেটিই destination হিসেবে ব্যবহৃত হয়।

## যাচাই

- `node --check server/index.js`: PASS
- `node --check server/telegram/tdlib-telegram-service.js`: PASS
- `node --test tests/backend/tdlib-telegram-service.test.js`: 17/17 PASS
- Full backend test suite: এই build environment-এ dependencies install না থাকায় server-starting tests `ERR_MODULE_NOT_FOUND: dotenv` দিয়ে ব্যর্থ হয়েছে; full suite PASS দাবি করা হচ্ছে না।
- বাস্তব Telegram account দিয়ে photo upload এখনো পরীক্ষা করা হয়নি।

## ব্যবহার

Phase24 ZIP extract করে project folder-এ:

```bash
npm.cmd install
npm.cmd run dev
```

তারপর প্রথমে Home / Saved Messages-এ একটি ছোট JPG upload করে পরীক্ষা করুন। সফল হলে folder-এ upload পরীক্ষা করুন। আগের failed queue-র Retry All চাপার আগে নতুন ছোট test upload করুন।

## গুরুত্বপূর্ণ

- Telegram OTP, TDLib database বা session directory মুছবেন না।
- Phase23 / Phase22 ফোল্ডার backup ছাড়া delete করবেন না।
- এই Phase-এর Saved Messages chat ID correction বাস্তব `Chat not found` সমস্যার একটি সম্ভাব্য মূল কারণ ঠিক করে; `InputFile` error-এর বাস্তব Telegram verification এখনো প্রয়োজন।
