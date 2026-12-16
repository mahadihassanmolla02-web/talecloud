# Step 21 রিপোর্ট — Telefy-ধাঁচের End-to-End Encrypted Vault + Recovery Key

**তারিখ:** ২১ ডিসেম্বর ২০২৬ (কাজ সম্পন্ন) · **ভার্সন:** v1.1.9 → **v1.2.0**
**স্কোপ:** প্রাইভেট ভল্টে E2E এনক্রিপশন (AES-256-GCM, ক্লায়েন্ট-সাইড) + ৩২-অক্ষরের
recovery key; পুরনো ভল্টের সাথে সম্পূর্ণ ব্যাকওয়ার্ড-সঙ্গতিশীল।

---

## ১. কেন এটা লাগল (Telefy বনাম TaleCloud আগের অবস্থা)

Telefy-Cloud APK বিশ্লেষণে দেখা গিয়েছিল, তাদের মূল আকর্ষণ:

> "Files are encrypted on this phone with AES-256 before upload.
> Not even Telegram can see them."

আগের TaleCloud-এ ভল্ট ছিল "প্রাইভেট" কিন্তু **E2E ছিল না**: ফাইলের বাইট
রেলওয়েতে প্লেইনটেক্সটে থাকত, Telegram-এও যেত (mirror), আর কেউ DB/ভলিউম চুরি
করলে ফাইল পড়া যেত। ধাপ ২১-এ সেই ঘাটতি পূরণ হলো — ঠিক Telefy-এর মডেলে: **কী
কখনো ব্রাউজার ছাড়ে না, সার্ভার শুধু ciphertext দেখে।**

---

## ২. নিরাপত্তা মডেল (কী কোথায় থাকে)

```
ব্রাউজার (শুধু এখানেই খোলে)                      সার্ভার / Telegram / Supabase
─────────────────────────────────                ─────────────────────────────
মাস্টার কী (MK, ২৫৬ বিট, র‍্ডম)  ──খামা──┐      শুধু এগুলো থাকে:
PIN-এর KEK (PBKDF2 ৬০০k) ── wrapping ──→ pinWrap ──→   • scrypt(PIN) হ্যাশ
recovery key-এর KEK ───── wrapping ──→ recoveryWrap ─→ • scrypt(recovery) হ্যাশ
                                              │        • pinWrap / recoveryWrap
ফাইলের বাইট AES-256-GCM (TCE2) ──এনক্রিপ্ট──┘        (অপারেশন-ব্লব, সার্ভার
 → শুধু ciphertext আপলোড                       খুলতে পারে না) • ciphertext ফাইল
```

- **মাস্টার কী (MK)**: সেটআপে ব্রাউজার তৈরি করে, মেমরিতে (ref) থাকে —
  localStorage-এ কখনো নয়। লক/সেশন শেষে মুছে যায়, সঙ্গে ডিক্রিপ্ট করা
  object URL-ও রিভোক হয়।
- **দুইটি র‍্যাপ**: MK-কে PIN ও recovery key দুটো KEK দিয়ে আলাদা করে র‍্যাপ
  (AES-256-GCM, প্রতিটিতে র‍্ডম salt+IV)। সার্ভার দুটোই জমা রাখে, কিন্তু খুলতে
  পারে না।
- **থ্রটলিং অপরিবর্তিত**: সার্ভারে এখনো scrypt যাচাই + ৫ ভুল চেষ্টায় ৫ মিনিট
  লকআউট (recovery key-ও একই কাউন্টার ভাগ করে)।

---

## ৩. যা যা বদলেছে

### ৩.১ নতুন ফাইল
| ফাইল | কাজ |
|---|---|
| `src/lib/vaultCrypto.js` | পুরো ক্লায়েন্ট ক্রিপ্টো: recovery key জেনারেশন/নরমালাইজ, PBKDF2 র‍্যাপ/আনর‍্যাপ, TCE2 চাঙ্কড কন্টেইনার এনক্রিপ্ট/ডিক্রিপ্ট |
| `supabase/migrations/20261211_step21_e2e_vault.sql` | `tale_files.e2e` + `tale_vaults.key_material` কলাম (idempotent) |
| `tests/backend/vault-e2e.test.js` | ১৪টি API টেস্ট |
| `tests/client/vaultCrypto.test.js` | ১২টি ক্রিপ্টো টেস্ট |
| `e2e-real-smoke.mjs` | আসল ক্রিপ্টো + আসল সার্ভার দিয়ে লাইভ স্মোক |

### ৩.২ সার্ভার
- **`server/security/vault.js`** — `issueVaultToken/verifyVaultToken`-এ `scope`
  ('vault' | 'reset'); `sanitizeWrapRecord` (ক্লায়েন্ট ব্লবের শেপ যাচাই),
  `normalizeRecoveryKey`, `buildKeyMaterial` (recovery key-এর scrypt হ্যাশ সহ)।
- **`server/store.js`** — `mapDbVault`/`upsertVaultRecord`-এ `keyMaterial`
  (শুধু পাঠালে লেখা হয়, না পাঠালে আগেরটা অক্ষত); `mapDbFile`/`createCloudFile`-এ
  `e2e` (শুধু `target==='vault'`); `verifyCloudSchema`-এ ঐচ্ছিক `e2e` প্রোব
  (মিসিং হলেও `ready` false হয় না)।
- **`server/index.js`** —
  - `POST /api/vault/setup` — ঐচ্ছিক `keyMaterial`; নোঙরে খারাপ ব্লব → 400।
  - `POST /api/vault/unlock` — সফল হলে শুধু `crypto.pinWrap` (recoveryWrap কখনো নয়)।
  - `POST /api/vault/enable-e2e` — পুরনো ভল্টে চালু (PIN আবার যাচাই, থ্রটলসহ)।
  - `POST /api/vault/recover` — recovery key যাচাই → **scope-'reset'** টোকেন
    (১০ মিনিট) + `recoveryWrap`।
  - `POST /api/vault/reset-secret` — reset টোকেন + নতুন PIN + নতুন `pinWrap`
    → নতুন হ্যাশ, সাধারণ আনলক টোকেন ফেরত। recovery key অপরিবর্তিত।
  - **স্কোপ নিরাপত্তা**: reset টোকেন দিয়ে ফাইল খোলা যায় না, ভল্ট টোকেন দিয়ে
    PIN রিসেট করা যায় না (দুটোতেই 403)।
  - **আপলোড ফানেল** (`deliverUploads`): `e2e` ফ্ল্যাগ vault-এর বাইরে অগ্রাহ্য;
    বাইটের শুরুতে `TCE2` ম্যাজিক না থাকলে 400 `E2E_BYTES_INVALID`। multipart ও
    chunk-complete দুই পথেই যায় (complete বডিতে, তাই chunk টেবিল মাইগ্রেশন
    লাগে না)।
  - **সার্ভিং**: e2e ফাইলের media/download সবসময় `application/octet-stream` +
    `X-TaleCloud-E2E: 1`; thumbnail রুট 404 (ciphertext-এ sharp চলে না);
    bulk ZIP থেকে বাদ (কেবল টোকেনসহ 400 `E2E_FILES_IN_BULK`);
    share create আগে থেকেই ভল্ট ফাইল অস্বীকার করে।

### ৩.৩ ক্লায়েন্ট
- **`App.jsx`** — `masterKeyRef` (মেমরি-অনলি), আনলকে `pinWrap` থেকে লোকাল unwrap
  (ব্যর্থ হলে fail-closed, ফাইল অদৃশ্য থাকে), আপলোডের আগে `encryptFileForUpload`
  (শুধু ভল্ট + কী থাকলে), প্রিভিউ/ডাউনলোড ইন্টারসেপশন (fetch → decrypt →
  objectURL, লকে revoke), গ্রিড থাম্বনেইল ব্যাকগ্রাউন্ড প্রিফেচ (সর্বোচ্চ ৪০,
  টোকেন সরাসরি পাস — stale-closure 403 এড়াতে), enable/recovery হ্যান্ডলার।
- **`VaultView.jsx`** — recovery-key-এর একবার দেখানো স্ক্রিন (copy + অ্যাকনলেজমেন্ট
  ছাড়া "Done" বন্ধ), লকড স্ক্রিনে "Forgot PIN?" (শুধু e2e ভল্টে), দুই-ধাপে
  নতুন PIN, E2E ব্যাজ / "Enable encryption" অফার + PIN পুনর্যাচাই ফর্ম।
- **`FileCards.jsx` / `Modals.jsx`** — e2e ফাইলে ডাউনলোড ক্লিক `onDownloadFile`-এ
  যায় (raw `<a>` নয়), Share বাটন লুকানো (সার্ভার আগেই অস্বীকার করে)।
- **`uploadManager.js`** — task-এ `e2e`, complete বডিতে পাস-থ্রু, e2e হলে
  রিজিউম সেশন মনে রাখা হয় না (রিলোডে নতুন IV → পুরনো সেশন checksum মিলবে না),
  এবং **retryTask বাগফিক্স** (`signedOutRef` রিসেট এখন `runQueue()`-এর আগে)।

### ৩.৪ UI/ডেটা ফ্লো (আপলোড → ডাউনলোড)

1. ব্যবহারকারী ফাইল বাছে → `encryptFileForUpload` (৪MB চাঙ্ক, প্রতিটি চাঙ্কে
   র‍্ডম IV) → ciphertext `File` কিউতে যায়, task-এ `e2e:true`।
2. chunk session → PUT → `complete {target:'vault', e2e:true}` → সার্ভার ম্যাজিক
   যাচাই → Telegram/ডিস্কে ciphertext → রেকর্ডে `e2e=true`।
3. প্রিভিউ: ক্লায়েন্ট media থেকে ciphertext আনে → MK দিয়ে ডিক্রিপ্ট →
   objectURL → মডাল/গ্রিড। সার্ভার কখনো plaintext দেখে না।
4. লক: MK + objectURL মুছে যায় → আর কোনোভাবে ফাইল খোলা যায় না।

---

## ৪. ব্যাকওয়ার্ড সাঙ্গতিকতা (পুরনো ভল্ট)

- keyMaterial ছাড়া ভল্ট = **legacy মোড**: আনলক রেসপন্সে `crypto` নেই, ফাইল
  plaintext, আগের সব টেস্ট অপরিবর্তিত পাস করেছে (১৮টি পুরনো vault টেস্ট যাচাই করা)।
- লকড স্ক্রিনে "Forgot PIN?" শুধু তখনই আসে যখন `e2e:true` (recovery key নেই
  মানে সার্ভারে `RECOVERY_NOT_SET`)।
- চালু করতে: আনলক অবস্থায় **Enable encryption** → বর্তমান PIN → নতুন ওয়ার্প +
  recovery key (একবার দেখানো)। আগের ফাইল plaintext থাকে, নতুন আপলোড এনক্রিপ্ট হয়।
- DB মাইগ্রেশন না চালালেও সব চলে: `e2e` কলাম না থাকলে ফ্ল্যাগ `false`,
  `key_material` না থাকলে legacy; `verifyCloudSchema.e2e === false` দেখায়।

---

## ৫. যাচাই (টেস্ট ফলাফল)

| স্যূট | ফলাফল | বেসলাইনের সাথে তুলনা |
|---|---|---|
| Backend `npm test` | **৩৮৭ টেস্ট, ৩৭৮ পাস, ৯ ফেল** | বেসলাইন ৩৭৩/৩৬৪/৯ → +১৪ নতুন, সব পাস; ৯টি ফেল **একই পুরনো** (8× Supabase Storage emulator-নির্ভর, 1× step6 byte-identical) |
| Client `npm run test:client` | **২৪৯/২৪৯ পাস** (নতুন ২৪টি) | পুরনো ২২৫ + নতুন ২৪ (vaultCrypto ১২, VaultView ৯, uploadManager ৩) |
| `npm run build` | ✓ | production bundle ঠিক আছে |
| লাইভ স্মোক (`node e2e-real-smoke.mjs`) | ✓ সব পাস | আসল MK দিয়ে: setup→unlock→unwrap→encrypt→upload→download→decrypt→recover→reset→পুরনো ফাইল আবার খোলা |

**নতুন টেস্ট যা কী আটকেছে:** wrap শুধু সঠিক secretে খোলে (ভুল PIN/recovery → null),
ট্যাম্পার করা GCM ব্লব ফেলে দেয়, ভুল কীতে ডিক্রিপ্ট ফেল, প্রান্তিক ফাইল
(বাংলা টেক্সট) রাউন্ডট্রিপ, ৪MB+ মাল্টি-চাঙ্ক, recovery key ফরম্যাট/নরমালাইজ,
স্কোপ মিশ্রণ (reset↔vault টোকেন), ম্যাজিক-ছাড়া আপলোড প্রত্যাখ্যাত, cloud-এ
ফ্ল্যাগ অগ্রাহ্য, থাম্বনেইল 404, ZIP/ share বর্জন, লিগেসি আনলক অপরিবর্তিত।

**টেস্ট-সময়কালে দুটি পরিবেশ-সংশোধন** (প্রমাণ-অপরিবর্তিত):
- `vitest.config.js`-এ `testTimeout: 30000` — প্রথম টেস্টের ডাইনামিক ইমপোর্ট
  ধীর CPU-তে ৫ সেকেন্ড পার হয়ে যেত (নিষ্পাদন অপরিবর্তিত)।
- Client টেস্টের জন্য **Node ≥22.22** দরকার (jsdom 31) — এই ওয়ার্কস্পেসে
  Node 20 ছিল; v22.24.0 ডাউনলোড করে সেই PATH দিয়ে চালানো হয়েছে। প্রোডাকশন
  বিল্ড/সার্ভার যেকোনো Node 18+ এ চলে।

---

## ৬. ইস্টল/আপডেট ধাপ

1. কোড কপি/জিপ আনজিপ (পুরনো ফোল্ডারের উপরে) — `npm install` (সাধারণত দরকার নেই,
   ডিপেন্ডেন্সি বদলায়নি)।
2. Supabase থাকলে SQL এডিটরে
   `supabase/migrations/20261211_step21_e2e_vault.sql` চালান
   (অথবা নতুন ইনস্টলে `SETUP-ALL.sql` পুরোটা)। **না চালালেও সব কাজ করবে** —
   শুধু E2E চালু করা যাবে না।
3. Railway-এ কোনো ভ্যারিয়েবল বদল নেই; কোড ডিপ্লয়।
4. ডিপ্লয়ের পর ভল্ট খুলে **Enable encryption** (পুরনো ভল্ট) বা নতুন ভল্ট
   তৈরি → **recovery key অবশ্যই সংরক্ষণ করুন** (একবারই দেখানো হয়)।
5. যাচাই: ছোট ফাইল আপলোড → প্রিভিউ ও ডাউনলোড হয় কিনা; ভুল PIN দিয়ে লকআউট;
   "Forgot PIN?" দিয়ে রিকভারি।

---

## ৭. জানা সীমাবদ্ধতা (ইচ্ছাকৃত)

1. **মেটাডেটা প্লেইনটেক্সট**: ফাইলের নাম/সাইজ/ক্যাটাগরি সার্ভারে থাকে (লিস্টিং,
   সার্চ, সর্টের জন্য)। Telefy-ও নাম লুকালে সব ফিচার ভেঙে যেত। শুধু **কনটেন্ট**
   এনক্রিপ্টেড।
2. **Bulk ZIP**: এনক্রিপ্টেড ফাইল ZIP-এ যায় না (সার্ভার ডিক্রিপ্ট করতে পারে না) —
   আলাদা করে খুলতে হবে।
3. **রিজিউম**: পেজ রিলোডে এনক্রিপ্টেড আপলোড শুরু থেকে (নতুন IV)। ট্যাব বন্ধ
   না হলে pause/resume কাজ করে।
4. **Recovery key হারালে**: সার্ভারে ফিরে আসার কোনো পথ নেই (ইচ্ছাকৃত — Telefy-ও
   একই)। ভল্ট ডিলিট করে নতুন করতে হবে।
5. **সার্ভার-লাইভ থ্রেট**: লাইভ ট্রাফিকে PIN/recovery key যায় (যাচাইয়ের জন্য,
   আগের মতোই)। সুরক্ষা মানে **at-rest** — DB/ভলিউম/Telegram backup চুরি হলেও
   ফাইল পড়া যাবে না।
6. **১০০MB/২GB সীমা**: আগের মতোই প্রযোজ্য; এনক্রিপশন চাঙ্কড হওয়ায় বড় ফাইলেও
   মেমরি সীমিত থাকে (প্রতি চাঙ্ক ≤ ৪MB + overhead)।

---

## ৮. মূল কোড-এঙ্গেল (দ্রুত রেফারেন্স)

- ক্লায়েন্ট ক্রিপ্টো API: `createVaultCrypto`, `unwrapMasterKey`,
  `encryptFileForUpload`, `decryptFileBytes`, `normalizeRecoveryKey`
  (`src/lib/vaultCrypto.js`)
- নতুন রুট: `POST /api/vault/{enable-e2e,recover,reset-secret}`
  (`server/index.js`, setup/unlock-এর ঠিক পরে)
- ফ্ল্যাগ যাওয়ার পথ: `uploadManager` complete body → `deliverUploads({e2e})` →
  `startsWithTCE2` যাচাই → `createCloudFile({e2e})`
- টোকেন স্কোপ: `issueVaultToken({scope:'reset'})` / `verifyVaultToken(…, {scope})`
  (`server/security/vault.js`)
