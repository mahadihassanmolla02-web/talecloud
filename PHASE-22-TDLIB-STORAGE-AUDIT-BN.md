# Phase 22 — TDLib Storage Audit ও Safe Maintenance

## কী যোগ হয়েছে
- `auditTdlibStorage()` TDLib account storage-এর read-only inventory তৈরি করে।
- প্রতিটি hashed account-এর `database`, `files` এবং account-root regular file-এর মোট আকার গণনা করে।
- মোট account, file count, মোট bytes, database bytes, media files bytes এবং সর্বোচ্চ ১০টি বড় ফাইলের size দেখায়।
- অপ্রত্যাশিত root entry, symbolic link এবং unknown folder নিরাপদে skip করে warning দেয়।
- `--storage-audit` CLI flag দিয়ে preflight/native runtime check ছাড়াই audit চালানো যায়।

## চালানোর নিয়ম

```bash
node server/telegram/tdlib-doctor.js --storage-audit
```

`TALECLOUD_DATA_DIR` সেট করা থাকলে সেই data directory-এর `tdlib` folder পরীক্ষা হবে। না থাকলে `./server/data/tdlib` পরীক্ষা হবে।

## নিরাপত্তা সীমা
- এই Phase কোনো ফাইল delete বা modify করে না।
- TDLib `database`, `files`, login/session data বা Telegram-এর cloud original স্পর্শ করে না।
- account directory কেবল ৬৪-অক্ষরের hexadecimal hash হলে scan করে।
- অজানা directory recursive scan করে না; symlink follow করে না।
- `cleanupPerformed` সবসময় `false`; এটি audit, auto-cleaner নয়।

## যাচাই
Phase 22-এর নতুন test-এ storage size হিসাব, missing root এবং unexpected entry skip পরীক্ষা করা হয়েছে। Live Railway Volume বা Telegram account storage-এ পরীক্ষা আলাদা করে করতে হবে।
