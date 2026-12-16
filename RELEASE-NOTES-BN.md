# TaleCloud — সম্পূর্ণ রিলিজ নোট

**তারিখ:** ২০২৬-১২-০৯
**ব্রাঞ্চ:** `main` · **শেষ commit:** `511493f`
**টেস্ট:** ৫৩২ / ৫৩২ (backend ৩২৮ + client ২০৪)

---

## এক নজরে

TaleCloud হলো আপনার Telegram ফাইলগুলোকে একটি আসল ড্রাইভের মতো
ব্যবহার করার অ্যাপ। এই রিলিজে Step 9 থেকে 17 পর্যন্ত সব কাজ।

| ধাপ | কী | অবস্থা |
|---|---|---|
| 9 | শেয়ারিং (রিভোকেবল লিংক) | ✅ |
| 9b | Telegram চ্যাট | ✅ |
| 10 | Insights | ✅ |
| 12 | Admin নিরাপত্তা | ✅ |
| 13 | File integrity + login throttle | ✅ |
| 14 | Supabase schema | ✅ |
| 15 | PWA + অফলাইন | ✅ |
| 16 | Supabase Storage | ✅ |
| 17 | Merge + নিরাপত্তা ফিক্স | ✅ |

---

## Step 9 — শেয়ারিং

আগে Share বাটন শুধু একটি সাজসজ্জার ফ্ল্যাগ সেট করত এবং এমন
একটি URL কপি করত যা কোনো route-এ পৌঁছাত না। **প্রতিটি শেয়ার
লিংক মৃত ছিল**, আর কিছুই রিভোক করা যেত না।

এখন: ১৯২-বিট র‍্যান্ডম token, পাসওয়ার্ড, ডাউনলোড সীমা, মেয়াদ।
Token থেকে ফাইল id অনুমান করা যায় না। পাসওয়ার্ড বদলালে আগের
সব token বাতিল হয়ে যায়।

## Step 9b — Telegram চ্যাট

চ্যাট তালিকা, ইতিহাস, বার্তা পাঠানো (৪০৯৬ অক্ষর সীমা)।
সেশন না থাকলে ৪০৯ TELEGRAM_UNAVAILABLE — নমুনা inbox দেখায় না।

## Step 10 — Insights

স্টোরেজ বিভাজন, ক্যাটাগরি অনুপাত, ১৪ দিনের কার্যকলাপ, বড়
ফাইল, নিরাপত্তা অবস্থা। যা হিসাব করা যায় না তা ০ দেখায়,
অনুমান নয়।

## Step 12 — Admin নিরাপত্তা

আগে একটি token পুরো ডিপ্লয়মেন্টের জন্য, কোনো মেয়াদ নেই, কোনো
সীমা নেই। এখন: প্রতি-লগইন token, ৮ ঘণ্টা মেয়াদ, ৫ ব্যর্থতায়
১৫ মিনিট লক।

## Step 13 — File integrity

প্রতিটি আপলোডের SHA-256 রাখা হয়। স্ক্যান প্রতিটি ফাইলের
অবস্থা বলে: `verified` / `size-verified` / `checksum-mismatch` /
`missing-local`। একই সাইজের corruption-ও ধরা পড়ে।

ইউজার লগইনে ৬ ব্যর্থতায় ১০ মিনিট লক।

## Step 14 — Supabase schema

আগে ৮টি migration ফাইল, কোনো ক্রম লেখা নেই, কোনটা চলেছে তা
জানার উপায় নেই। এখন `supabase/SETUP-ALL.sql` — একটি ফাইল,
নির্দিষ্ট ক্রমে, দুবার চালালেও কিছু বদলায় না।

`GET /api/cloud/schema-status` ফিচার ধরে ধরে সত্যি রিপোর্ট দেয়।

## Step 15 — PWA

ফোনে ইনস্টল হয়, ইন্টারনেট ছাড়াই খোলে। ক্যাশ ইচ্ছাকৃতভাবে
সরু: শুধু একটি API path, আর কখনোই auth, admin, **vault**, বা
share লিংক নয়। Vault ক্যাশ হলে PIN অর্থহীন হয়ে যেত।

## Step 16 — Supabase Storage

ফাইল এখন দুই জায়গায় থাকতে পারে। পড়া: local → Supabase →
Telegram। আংশিক লেখা মানে আপলোড তবু সফল। মোছা শুধু সব কপি
নিশ্চিত হলে।

Bucket private, `storage.objects`-এ শূন্য policy।

## Step 17 — নিরাপত্তা ফিক্স

merge-এর আগে অডিটে দুটি ত্রুটি পাওয়া গেছে:

**CSRF:** ৭৯টি route-এ কোনো Origin check ছিল না। এখন
state-changing request-এ Origin অবশ্যই মিলতে হবে।

**প্রকাশিত key:** `SESSION_ENCRYPTION_KEY` না থাকলে ভল্ট token
সাইন হতো রেপোর ভেতরের একটি ধ্রুবক দিয়ে। মানে সোর্স পড়তে পারা
যে কেউ যেকোনো ইউজারের ভল্ট খুলতে পারত। এখন production-এ
key ছাড়া ৫০৩ ফেরে।

---

## এই রিলিজে যেসব আসল বাগ ধরা পড়েছে

প্রতিটি ধাপে টেস্ট আর লাইভ যাচাই চালিয়ে যা পাওয়া গেছে:

1. **`tale_activity`** — Vault migration এমন টেবিলে index বসাচ্ছিল
   যা কোনোদিন ছিল না (Step 14)
2. **`tale_vaults.secret_hash`** — চেকার এমন কলাম খুঁজত যা নেই,
   তাই সুস্থ ভল্টও "ভাঙা" দেখাত (Step 14)
3. **Supabase `anon`-কে TRUNCATE দেয়**, যা RLS এড়িয়ে যায় —
   লাইভ প্রজেক্টে এটা ছিল (Step 14)
4. **Service worker আপেক্ষিক URL resolve করতে পারত না** —
   ফলে offline মোড চুপচাপ কিছুই করত না (Step 15)
5. **Storage key-তে `..` টিকে যেত** (Step 16)
6. **Mirror কোড ভুল ফাংশনে** — প্রতিটি আপলোড `req is not defined`
   ফেরাত (Step 16)
7. **CSRF protection একেবারেই ছিল না** (Step 17)
8. **প্রকাশিত key দিয়ে ভল্ট token সাইন হতো** (Step 17)

---

## লাইভ করতে যা লাগবে

### ১. `SESSION_ENCRYPTION_KEY` — এখন production-এ বাধ্যতামূলক

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

না দিলে ভল্ট ৫০৩ ফেরাবে — কিন্তু অ্যাপ চলবে।

### ২. Supabase-এ `supabase/SETUP-ALL.sql` চালান

আপনার প্রজেক্টে (`btdbdvwnvhldvcpxlhjh`) আমি ইতিমধ্যেই চালিয়েছি:
১১/১১ টেবিল, ৪/৪ storage কলাম, bucket private, পুরোনো
৮৫৭ ফাইল অক্ষত।

### ৩. ঐচ্ছিক: Supabase Storage চালু করতে

```
SUPABASE_URL=https://btdbdvwnvhldvcpxlhjh.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<service role key>
SUPABASE_STORAGE_BUCKET=talecloud-files
```

না দিলে অ্যাপ আগের মতোই চলবে — Telegram-ই একমাত্র remote storage।

---

## যা এখনো যাচাই হয়নি — সৎভাবে

| কী | কেন |
|---|---|
| supabase.co-তে লাইভ আপলোড | sandbox connection reset করে |
| আসল ব্রাউজারে service worker | Chromium ডাউনলোড ব্লকড |
| Telegram লাইভ round trip | ক্রেডেনশিয়াল নেই |
| key ছাড়া production ডিপ্লয়মেন্ট | শুধু ভল্ট gate যাচাই করেছি |

তিনটি ইন্টারনেট-যুক্ত মেশিনে একবার চালালেই নিশ্চিত হবে।

---

## প্রতিটি ধাপের বিস্তারিত রিপোর্ট

```
STEP-13-REPORT.md   File integrity + login throttling
STEP-14-REPORT.md   Supabase schema verified against the live database
STEP-15-REPORT.md   PWA and offline mode
STEP-16-REPORT.md   Supabase Storage as a second destination
STEP-17-REPORT.md   Merge readiness: two security holes fixed
```

বাংলায় ধাপে ধাপে: `UPDATE-NOTES-STEP-*.txt`
