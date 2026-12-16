# TaleCloud Web — Step 2 Upload Reliability Update — v1.1.3

## এই ধাপে যা সংশোধন হয়েছে

1. `server/chunk-uploads/store.js` পুনরুদ্ধার করা হয়েছে। আগের Web Update ZIP-এ এই imported module অনুপস্থিত ছিল, ফলে backend startup/build/runtime ভাঙতে পারত।
2. Server-side recovery key এবং browser File fingerprint-এর `lastModified` mismatch ঠিক করা হয়েছে। Server থেকে পাওয়া pending upload এখন একই নাম ও সাইজের file পুনরায় নির্বাচন করলে resume session খুঁজে পাবে।
3. Resume সম্পন্ন হলে legacy recovery key-ও পরিষ্কার করা হয়, যাতে completed upload আবার pending হিসেবে না আসে।
4. Chunk retry delay linear থেকে capped exponential backoff করা হয়েছে: 400ms, 800ms, 1600ms (সর্বোচ্চ 10s cap), যাতে সাময়িক server/network সমস্যায় অপ্রয়োজনীয় চাপ কমে।
5. Recovery fingerprint regression test যোগ করা হয়েছে।

## আগের সুবিধা বজায় আছে

- 8 MB chunk upload
- Per-chunk SHA-256 verification
- Retry, Pause/Resume, Retry Failed
- Server-side received-chunk tracking
- Whole-file checksum verification যেখানে browser digest সমর্থিত/উপলভ্য
- Upload session cleanup (48 ঘণ্টা)

## গুরুত্বপূর্ণ Deployment শর্ত

Refresh-এর পর resume এবং server restart-এর পর resume—দুটো আলাদা বিষয়। Server restart-এর পর chunk file রাখতে Railway-তে Persistent Volume যুক্ত করে `TALECLOUD_DATA_DIR`-কে সেই mount path-এ সেট করতে হবে। উদাহরণ: `/data/talecloud`। একই সঙ্গে Supabase `tale_chunk_uploads` schema/migration চালু থাকতে হবে। Persistent volume ছাড়া server restart বা নতুন instance-এ local chunk data হারাতে পারে।

## Verification status

- Node syntax checks: সফল (server/index.js, server/store.js, server/chunk-uploads/store.js, src/lib/uploadManager.js)
- ZIP integrity: delivery-র আগে পরীক্ষা করা হবে
- Full Vite build ও Vitest: এই runtime-এ npm dependency installation সময়সীমা অতিক্রম করায় সম্পূর্ণ চালানো যায়নি। তাই Runtime/Integration Test-কে এখনো বাকি হিসেবে ধরতে হবে।
