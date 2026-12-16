# TaleCloud — লোকাল হোস্টে চালানোর গাইড

এই ফাইলে ধাপে ধাপে বলা আছে কীভাবে আপনার নিজের পিসিতে TaleCloud চালাবেন।

---

## ১. যা যা লাগবে (Requirements)

| জিনিস | ভার্সন | কেন লাগবে |
|---|---|---|
| **Node.js** | 18 বা তার উপরে (20 LTS সবচেয়ে ভালো) | সার্ভার + বিল্ড |
| **npm** | Node-এর সাথে আসে | প্যাকেজ ইনস্টল |
| টার্মিনাল | Windows: PowerShell / CMD, Mac: Terminal | কমান্ড চালানো |

Node.js না থাকলে <https://nodejs.org> থেকে **LTS** ভার্সন নামিয়ে ইনস্টল করুন।
ইনস্টল শেষে টার্মিনালে `node -v` লিখে দেখুন — `v20.x` বা তার উপরে আসা উচিত।

> **ইন্টারনেট দরকার:** প্রথমবার `npm install` চালানোর সময় প্যাকেজ নামাতে হবে।

---

## ২. জিপ খোলা

জিপটা এমন জায়গায় খুলুন যেখানে **আগে থেকেই কোনো ফোল্ডার নেই**, যেমন:

- Windows: `C:\Projects\TaleCloud`
- Mac/Linux: `~/Projects/TaleCloud`

⚠️ **জরুরি:** ZIP-এর ভেতরে ক্লিক করে সরাসরি চালাবেন না — আগে পুরোটা Extract করুন।
Windows-এ ডান ক্লিক → **Extract All…**

খোলার পর ফোল্ডারে এই জিনিসগুলো দেখা উচিত:

```
package.json
server/
src/
vite.config.js
.env.example
START-WINDOWS.bat
START-MAC-LINUX.sh
LOCAL-SETUP-BN.md   ← এই ফাইল
```

---

## ৩. এক ক্লিকে চালানো (সহজ পথ)

### Windows
জিপ খোলা ফোল্ডারে ডাবল ক্লিক করুন **`START-WINDOWS.bat`** ফাইলে।

প্রথমবার কিছুক্ষণ সময় নেবে (প্যাকেজ নামাবে)। শেষে ব্রাউজার নিজেই খুলবে।

### Mac / Linux
টার্মিনাল খুলে ফোল্ডারে গিয়ে:

```bash
chmod +x START-MAC-LINUX.sh
./START-MAC-LINUX.sh
```

### স্ক্রিপ্টটা কী করে?
1. Node.js আছে কিনা দেখে
2. `.env` না থাকলে `.env.example` থেকে কপি করে
3. `node_modules` না থাকলে `npm install` চালায়
4. `npm run dev` দিয়ে সার্ভার + UI একসাথে চালু করে
5. ব্রাউজার খোলে `http://localhost:5173` ঠিকানায়

---

## ৪. হাতে হাতে চালানো (স্ক্রিপ্ট কাজ না করলে)

টার্মিনাল/CMD খুলে ফোল্ডারে ঢুকুন, তারপর পরপর:

```bash
# ১) প্যাকেজ ইনস্টল (একবারই লাগবে, ২-৫ মিনিট সময় নেতে পারে)
npm install

# ২) .env ফাইল বানান
#    Windows:
copy .env.example .env
#    Mac/Linux:
cp .env.example .env

# ৩) চালু করুন
npm run dev
```

সফল হলে টার্মিনালে দেখবেন:

```
[Tale API] Listening on http://0.0.0.0:3001 (DB: local)
  VITE v6.x  ready in 350 ms
  ➜  Local:   http://localhost:5173/
```

এখন ব্রাউজারে যান: **<http://localhost:5173>**

---

## ৫. লগইন করবেন কীভাবে

এই জিপে **Telegram API key নেই**, তাই আসল OTP লগইন কাজ করবে না।
লোকাল টেস্টিংয়ের জন্য **ডেমো লগইন** চালু আছে:

1. ফোন নম্বর দিন: `+8801712345678`
2. যেকোনো ৪-৬ ডিজিটের কোড দিন
3. ঢুকে যাবে

> ডেমো লগইন শুধু `NODE_ENV=development` এবং `LIVE_OTP_ENABLED=false` থাকলে কাজ করে —
> অর্থাৎ লোকাল টেস্টে, প্রোডাকশনে নয়। এটা ইচ্ছাকৃত নিরাপত্তা ব্যাবস্থা।

**অ্যাডমিন প্যানেল** দেখতে চাইলে `.env` ফাইলে `ADMIN_PASSCODE=123456` সেট করুন,
তারপর `ADMIN_PHONE`-এ আপনার টেস্ট ফোন নম্বর দিন। সেই নম্বর দিয়ে লগইন করলে
অ্যাডমিন প্যানেল দেখতে পাবেন।

---

## ৬. `.env` ফাইলে কী কী আছে

```env
PORT=3001
NODE_ENV=development
LIVE_OTP_ENABLED=false

# Telegram API (আসল OTP লগইনের জন্য — ডেমো টেস্টে ফাঁকা রাখুন)
TELEGRAM_API_ID=
TELEGRAM_API_HASH=

# অ্যাডমিন প্যানেল
ADMIN_PHONE=
ADMIN_PASSCODE=

# সেশন এনক্রিপশন (যেকোনো র‍্যান্ডম হেক্স)
SESSION_ENCRYPTION_KEY=

# Supabase (ঐচ্ছিক — ফাঁকা থাকলে লোকাল JSON ফাইলে ডেটা জমা হবে)
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
```

### গুরুত্বপূর্ণ

- **Supabase ছাড়াও সব চলবে** — ফাঁকা রাখলে ডেটা `server/data/` ফোল্ডারে জমা হবে।
  এটাই লোকাল টেস্টের সবচেয়ে সহজ পথ।
- **Telegram ছাড়াও আপলোড হবে** — ফাইল `server/data/uploads/`-এ জমা হবে
  (`storageMode: local`)। আসল Telegram-এ পাঠাতে চাইলে API key লাগবে।
- `SESSION_ENCRYPTION_KEY` বানাতে চাইলে:
  ```bash
  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  ```

⚠️ **`.env` ফাইলটা কখনো কোথাও শেয়ার বা আপলোড করবেন না।**

---

## ৭. নিজের পিসিতে যা যা দেখে নিতে পারবেন

লগইন করার পর বাম দিকের সাইডবার থেকে দেখুন:

| ফিচার | কী দেখবেন |
|---|---|
| **My Cloud** | ফাইল/ফোল্ডার গ্রিড + লিস্ট ভিউ (উপরে ডানদিকে টগল) |
| **নতুন ফোল্ডার** | টুলবারের folder-plus আইকন, তারপর নাম দিন |
| **আপলোড** | টুলবারের upload আইকন — ফাইল ও পুরো ফোল্ডার দুটোই |
| **ফাইল মেনু** | যেকোনো ফাইলের পাশে ⋯ → Details / Rename / Move / Download / Trash |
| **তারিখ ফিল্টার** | ডান পাশে "Any date" বাটন → Today / Last 7 days / Custom range |
| **টাইপ ফিল্টার** | Images / Videos / Documents / Audio চিপগুলো |
| **সার্চ** | উপরের সার্চ বক্সে ফাইলের নাম লিখুন — সব ফোল্ডার জুড়ে খুঁজবে |
| **বাল্ক কাজ** | "Select all" চেপে → Move / Trash / Download |
| **Trash** | সাইডবার → Trash (ফাইল সেখানে গেলে আসল ডেটা মুছে যায় না) |
| **Vault** | সাইডবার → Vault (PIN দিয়ে আলাদা সুরক্ষা) |

---

## ৮. সমস্যা হলে (Troubleshooting)

### `npm install` ব্যর্থ হচ্ছে
- ইন্টারনেট আছে কিনা দেখুন।
- কোম্পানির ফায়ারওয়াল থাকলে মোবাইল হটস্পট দিয়ে চেষ্টা করুন।
- পুরনো `node_modules` ফোল্ডার মুছে আবার `npm install` দিন।
- Node ভার্সন ১৮-এর নিচে হলে আপগ্রেড করুন: `node -v`

### `Port 3001 already in use` / পোর্ট ব্যস্ত
আগের কোনো সার্ভার চলছে। বন্ধ করুন:

```bash
# Windows (CMD):
netstat -ano | findstr :3001
taskkill /PID <PID número> /F

# Mac/Linux:
lsof -ti:3001 | xargs kill -9
```

অথবা `.env`-এ `PORT=3002` করে দিন (তবে `vite.config.js`-এর proxy-ও বদলাতে হবে)।

### `localhost:5173` খোলা যাচ্ছে না
- টার্মিনালে `VITE ... ready` লেখা আছে কিনা দেখুন।
- ৩০ সেকেন্ড অপেক্ষা করুন (প্রথমবার বিল্ড সময় নেয়)।
- ঠিকানা হাতে লিখুন: `http://localhost:5173`

### লগইনের পর সাদা পেজ / এরর
- ব্রাউজারের ডেভ টুলস (F12) → Console ট্যাবে লাল এরর আছে কিনা দেখুন।
- `localStorage` ক্লিয়ার করুন: F12 → Application → Clear site data।
- টার্মিনালে `[Tale API] ...` লাইনটা দেখা যাচ্ছে কিনা নিশ্চিত করুন।

### আপলোড ব্যর্থ
- `server/data/` ফোল্ডার তৈরি হয়েছে কিনা দেখুন (নিজে থেকেই হবে)।
- ফাইলের সাইজ বড় হলে `server/data/`-এ জায়গা আছে কিনা দেখুন।

---

## ৯. প্রোডাকশনে চালাতে চাইলে

```bash
npm run build     # dist/ ফোল্ডার বানাবে
npm start         # সার্ভার ৩০০১ পোর্টে UI + API একসাথে সার্ভ করবে
```

তারপর যান: **<http://localhost:3001>**

> প্রোডাকশন মোডে (`NODE_ENV=production`) ডেমো লগইন বন্ধ থাকে — আসল Telegram
> OTP বা Supabase কনফিগ লাগবে।

---

## ১০. টেস্ট চালানো (ঐচ্ছিক)

কোড ঠিক আছে কিনা নিজেই যাচাই করতে:

```bash
npm test              # ব্যাকএন্ড টেস্ট (৬৬টি)
npm run test:client   # ক্লায়েন্ট টেস্ট (৭৬টি)
npm run build         # বিল্ড চেক
```

সবগুলো pass করলে মেসেজ আসবে যেমন: `# pass 66` / `Tests 76 passed`।

---

## ফোল্ডার স্ট্রাকচার

```
TaleCloud/
├── server/              ব্যাকএন্ড (Express API)
│   ├── index.js         সব API রুট
│   ├── store.js         ডেটা লেয়ার (Supabase / লোকাল JSON)
│   ├── chunk-uploads/   বড় ফাইলের টুকরো আপলোড
│   └── data/            ← লোকাল ডেটা ও আপলোড এখানে জমা হবে (অটো তৈরি)
├── src/                 ফ্রন্টএন্ড (React + Vite)
│   ├── App.jsx
│   └── components/
├── supabase/migrations/ ডেটাবেস মাইগ্রেশন (Supabase ব্যবহার করলে)
├── tests/               টেস্ট
├── .env.example         ← এটা কপি করে .env বানান
└── package.json
```

`server/data/` ফোল্ডারটা প্রথমবার চালানোর সময় নিজে থেকেই তৈরি হবে —
সেখানে আপনার আপলোড করা ফাইল ও ডেটাবেস থাকবে। এটা ব্যাকআপ রাখতে চাইলে কপি করে রাখুন।

---

## সহায়িকা

- `STEP-5-REPORT.md` — সর্বশেষ ধাপে কী কী কাজ হয়েছে
- `AUDIT-STEP-0.md` — পুরো প্রজেক্টের অডিট
- `SUPABASE-SETUP.md` — Supabase ব্যবহার করতে চাইলে
- `STEP-6-DEPLOYMENT.md` — Railway-তে ডিপ্লয় করতে চাইলে
