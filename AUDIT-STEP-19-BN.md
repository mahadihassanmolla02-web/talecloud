# গভীর অডিট — নতুন করে যা পাওয়া গেল

**তারিখ:** ২০২৬-১২-০৯
**প্রশ্ন:** "ভালো করে চেক করো, আর কোনো প্রবলেম আসবে কি?"

উত্তর: **হ্যাঁ, তিনটি।** তিনটাই এমন ধরনের যা লক্ষ্য করলে
"অ্যাপ ভাঙছে" মনে হয়, অথচ কোনো এরর দেখায় না।

---

## ১. 🔴 সবচেয়ে বিপজ্জনক — একটি অসম্পূর্ণ লেখা মানে সব ফাইল উধাও

### যা ছিল

`store.json`-এ আপনার সব কিছু: ফাইল, ইউজার, ফোল্ডার, শেয়ার।

আগের কোড:

```js
try {
  const parsed = JSON.parse(raw);
  return { ...parsed };
} catch {
  return emptyStore;   // ← এখানে বিপদ
}
```

যদি ফাইলটা অসম্পূর্ণ হয় — পাওয়ার চলে গেল, ডিস্ক ভরে গেল,
বা লেখার মাঝখানে প্রসেস বন্ধ হলো — তাহলে `JSON.parse` ব্যর্থ
হবে, আর কোড **খালি store ফেরাবে**।

তারপরের লেখাটা ওই খালিটাই স্থায়ী করে দেবে।

### আমি হাতে যাচাই করেছি

```
seeded files : 1
after damage : 0 files, 1 users
RESULT       : ALL DATA SILENTLY GONE
```

**কোনো এরর নেই, কোনো সতর্কবার্তা নেই** — শুধু খালি অ্যাকাউন্ট।

এবং কারণটা সহজ: `writeLocalStore` ফাইলটা **জায়গায় জায়গায়**
লিখত, temp+rename দিয়ে নয়। মাঝপথে মরে গেলে অর্ধেক লেখা
থেকে যেত।

### যা ঠিক হলো

**ক) ক্ষতি এখন চিৎকার করে:**

```
store.json is not valid JSON. Nothing was loaded, because treating
it as empty would erase every record. A copy was kept at
store.json.corrupt-<timestamp>. Restore a backup, or repair the
file, then restart.
```

- খালি store **আর কখনো** ফেরে না
- ক্ষতিগ্রস্ত ফাইলের **একটা কপি রাখা হয়** — উদ্ধারের জন্য
- প্রথম রান (ফাইল নেই) আর ক্ষতি — আলাদা করে চেনা হয়

**খ) লেখা এখন atomic:**

```
temp ফাইলে লেখা → fsync (ডিস্কে সত্যিই আছে?) → rename
```

`rename` atomic — তাই ক্র্যাশে হয় পুরোনো ফাইল, নয় নতুন।
**কখনো অর্ধেক নয়।**

**গ) প্রথম রানেও atomic** — seed ফাইলও অর্ধেক হতে পারে না।

---

## ২. 🟠 Supabase "সফল" বলল, কিন্তু object নেই

### যা ছিল

```js
const { error } = await client.storage.from(bucket).upload(key, body);
if (error) return { ok: false };
return { ok: true };          // ← শুধু error না থাকলেই সফল
```

API কোনো এরর না দিলেই কোড ধরে নিত ফাইলটা সত্যিই bucket-এ
গেছে। কিন্তু bucket policy নিঃশব্দে লেখা ফেলে দিতে পারে।

তাহলে ডেটাবেজে `supabase_key` লেখা থাকত, অথচ **দ্বিতীয় কপি
আসলে নেই**। UI বলত "দুই জায়গায় আছে" — যা মিথ্যা।

### যা ঠিক হলো

Upload-এর পরে object সত্যিই আছে কিনা **যাচাই** করা হয়:

```
upload → list(prefix, search=file) → আছে? সাইজ মিলছে?
```

না থাকলে: `MIRROR_NOT_STORED`
সাইজ না মিললে: `MIRROR_SIZE_MISMATCH`

> **সৎ দিক:** list করা না গেলে (restricted key) upload ব্যর্থ
> করা হয় **না** — কারণ "প্রমাণ নেই" মানে "নেই" নয়।

---

## ৩. 🟠 সার্ভার জানে না তার ডিস্ক টিকবে কিনা

### যা ছিল

Session, chunk, আর local ফাইল — সব `DATA_ROOT`-এ। কিন্তু
কোথাও যাচাই নেই যে এই ডিস্ক restart-এ টিকে থাকবে কিনা।

Ephemeral হোস্টে (Netlify Functions, Vercel) ঠিক এই দুটো
উপসর্গ হয়, কোনো এরর ছাড়া:
- সবাই "Please sign in" দেখে
- সব আপলোডে "Missing chunk(s)"

### যা ঠিক হলো

**ক) বুটে সতর্কবার্তা:**

```
DATA_ROOT is /tmp/..., which is wiped on restart on most hosts.
Sessions and in-progress chunked uploads will be lost, and every
upload will report missing chunks. Point TALECLOUD_DATA_DIR at a
persistent volume.
```

**খ) `/api/storage/status`-এ দেখা যায়:**

```json
"dataRoot": { "path": "/var/data", "persistent": true }
```

UI-তে বা curl দিয়ে এক নজরে বোঝা যাবে আপনার হোস্টিং ঠিক
কিনা।

---

## যাচাই

| | আগে | এখন |
|---|---|---|
| Backend | ৩৪৮ | **৩৫৫** |
| Client | ২১২ | **২১২** |
| Build | ৩.৮৪s | ৪.১৪s |

নতুন ৭টি টেস্ট: store durability (৪), mirror verification (৩)।

**গুরুত্বপূর্ণ:** `store.json` ক্ষতির টেস্টটা **আলাদা প্রসেসে**
চলে, কারণ মডিউল import-এ path স্থির করে। তাই টেস্টটা আসল
জিনিসই মাপে, কোনো facade নয়।

---

## আরও কী দেখেছি (কিন্তু সমস্যা পাইনি)

| জিনিস | ফল |
|---|---|
| `deleteFromProviders` — সব কপি নিশ্চিত হলে তবেই? | ✅ ঠিক |
| `listReceivedChunks` — ফাঁকা ফাইল বাদ দেয়? | ✅ ঠিক |
| Trash purge টাইমার | ✅ ঠিক |
| Share token derivation | ✅ ফাইল id থেকে নয় |
| `safeName` path traversal | ✅ `..` মরে |
| CSRF guard | ✅ ৭৯টি route |

---

## "PB" সম্পর্কে

আপনার স্ক্রিনশটে ফাইলগুলোর নিচে **"PB"** লেখা ছিল। কোডে এমন
কিছু নেই (`grep` করে দেখা — শূন্য ফল)। সম্ভবত ব্রাউজার
এক্সটেনশন বা translate overlay।

চাইলে সরাসরি জিজ্ঞাসা করুন কোন ব্রাউজার — দেখা যাবে।

---

## এখনো যা আপনার দিকে

১. **স্থায়ী ডিস্ক** — এটাই সবচেয়ে জরুরি। `/var/data`-এর মতো
   একটা mounted volume দিন, `TALECLOUD_DATA_DIR` সেট করুন।
   `/api/storage/status`-এ `persistent: true` দেখলেই বুঝবেন ঠিক।

২. **`store.json`-এর ব্যাকআপ রাখুন** — `data/store.json`।
   এখন ক্ষতি হলে `.corrupt-*` কপি তৈরি হবে, কিন্তু আগেই
   ব্যাকআপ থাকলে আরও ভালো।

৩. **`SESSION_ENCRYPTION_KEY` কখনো বদলাবেন না।**
