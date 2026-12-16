# পুরোনো ফাইল Supabase-এ নেওয়ার গাইড

**তারিখ:** ২০২৬-১২-০৯

আপনার ৮৫৬টি ফাইল এখন শুধু Telegram-এ। এই ধাপে সেগুলো
Supabase-এ আনার টুল তৈরি হয়েছে।

---

## প্রথমে: সত্যিটা জেনে নিন

`.env` ঠিক থাকলেও **সব ৮৫৬টি ফাইল এখনই যাবে না।** কারণ:

| কারণ | সংখ্যা |
|---|---|
| Free plan-এ ১ GB storage | আপনার ফাইল ৩.৬ GB |
| ৫০ MB-এর বেশি ফাইল | ০টি (তাই এই সীমা এখন বাধা নয়) |
| ১ GB-তে যত ফাইল ধরে | ~২৩০টি (গড় ৪.২ MB) |

**অর্থাৎ:** Pro plan ($25/মাস) না নিলে প্রায় **২৩০টি** ফাইল
mirror হবে, তারপর `BUDGET`/quota এরর আসবে।

---

## উপায় ১ — UI থেকে (সহজ)

1. `.env`-এ `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` দিন
2. `npm start`
3. লগইন করুন → বাম দিকে **Insights** এ যান
4. নিচে **"Second copy"** প্যানেল
5. **"Mirror 10 files"** চাপুন — প্রতি চাপে ১০টি (সবচেয়ে পুরোনো আগে)
6. প্রতিবার দেখাবে: কতটা হয়েছে, কত বাকি, আর না হওয়ার কারণ

**সীমা:** প্রতি চাপে সর্বোচ্চ ৫০MB (২০০MB budget) — আবার চাপুন।

> প্যানেলটা দেখাবে না যদি `SUPABASE_URL`/key না থাকে। তখন লেখা
> থাকবে "Supabase Storage is not configured"।

---

## উপায় ২ — curl দিয়ে (অটোমেশন)

সেশন কুকি নিয়ে:

```bash
# প্রতি কলে ১০টি, সর্বোচ্চ ২০০ MB
curl -X POST http://localhost:3001/api/cloud/files/mirror-batch \
  -H "content-type: application/json" \
  -H "cookie: tale_session=YOUR_COOKIE" \
  -d '{"limit":10,"budget":209715200}'
```

উত্তর:
```json
{
  "mirrored": 10,
  "remaining": 846,
  "bytesMirrored": 41943040,
  "reasons": {},
  "results": [ ... ]
}
```

`remaining` ০ না হওয়া পর্যন্ত আবার চালান।

> **সতর্কতা:** cookie পেতে ব্রাউজারের DevTools → Application →
> Cookies থেকে `tale_session` কপি করুন।

---

## নিরাপত্তা: এই রুট কী কী করে না

এটা "সব ফাইল পাঠিয়ে দাও" — না। প্রতিটি ফাইলে:

| যাচাই | কেন |
|---|---|
| **নিজের ফাইল** | অন্য ইউজারের ফাইল ছোঁয় না |
| **Vault locked** | ভল্ট লক থাকলে `VAULT_LOCKED`, mirror হয় না |
| **Checksum** | sha256 মিললে তবেই — নাহলে করাপশন কপি হতো |
| **৫০ MB সীমা** | পড়ার **আগেই** সাইজ দেখে বাদ |
| **Budget** | এক কলে bucket ভরে যায় না |

এবং একটা ফাইল ব্যর্থ হলে **বাকিগুলো চলতে থাকে** — প্রতি ফাইলের
ফল আলাদা।

---

## ফল কেমন দেখাবে

প্রতিটি চাপে:

```
10 mirrored
846 still single-copy
41.9 MB sent
```

আর যদি কিছু বাদ পড়ে:
```
2 × no copy on the server or Telegram
1 × the available copy failed its checksum
```

কোড নয়, **কথায়** কারণ — যাতে বোঝা যায় কী ঠিক করতে হবে।

---

## প্রমাণ — আমি এটা চালিয়ে দেখেছি

এখানে `supabase.co` ব্লকড, তাই একটা লোকাল সার্ভার বানিয়েছি যা
**আসল Supabase Storage REST API-ই বলে** (`POST /storage/v1/object/...`)।
তারপর আসল রুট চালিয়েছি:

```
objects in bucket : 3
unmirrored before : 3
unmirrored after  : 0
route said        : {"mirrored":3,"remaining":0,"reasons":{}}

download after deleting local: 200 "content of c.txt"
matches original        : true
```

মানে: **৩টি ফাইল mirror হলো, স্থানীয় কপি মুছে দেওয়ার পরেও
bucket থেকে হুবহু পড়া গেল।**

পুনরায় চালাতে:
```bash
node scripts/backfill-proof.mjs
```

---

## যা এখনো যাচাই হয়নি

| কী | কেন |
|---|---|
| আসল `supabase.co`-তে | sandbox থেকে নেটওয়ার্ক ব্লকড |
| ৮৫৬টি একসাথে | sandbox-এ আপনার আসল ডেটা নেই |
| ১ GB কোটা শেষ হলে কী হয় | Supabase-এর এরর, আমি অনুকরণ করিনি |

প্রথম আসল রানে যদি কিছু অদ্ভুত হয়, `reasons` দেখলেই বোঝা যাবে।
