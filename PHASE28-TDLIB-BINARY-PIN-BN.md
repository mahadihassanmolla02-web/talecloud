# Phase 28 — TDLib Binary Version Pin (বাংলা)

## কী সমস্যা পাওয়া গেছে

`package.json`-এ `prebuilt-tdlib` 0.1008064.0 থাকলেও ওই প্যাকেজের `optionalDependencies`-এ platform binary-গুলো 0.1008071.0 চাওয়া হয়েছে। ফলে package wrapper 0.1008064.0 হলেও `getTdjson()` ভিন্ন TDLib binary লোড করতে পারে। Windows-এ `npm explain @prebuilt-tdlib/win32-x64`-এর আউটপুটে এই nested dependency দেখা গেছে।

TDLib-এর GitHub issue-তে 0.1008065.0 থেকে upload schema-সংক্রান্ত `InputFile is not specified` সমস্যা রিপোর্ট হয়েছে; TDLib contributor বলেছেন 1.8.65 থেকে `inputMessageAnimation.animation`-এর type `inputAnimation` হয়েছে। এটি প্রমাণ করে schema/version mismatch বাস্তব ঝুঁকি, তবে TaleCloud-এর নির্দিষ্ট upload failure-এর একমাত্র কারণ প্রমাণ করে না।

## এই Phase-এ পরিবর্তন

- `package.json`-এ সব platform-এর `@prebuilt-tdlib/*` binary এবং types-কে 0.1008064.0-এ override করা হয়েছে।
- Windows এবং Railway Linux উভয় platform-এর জন্য pin রাখা হয়েছে।
- Telegram session/database ফোল্ডার বা authentication data পরিবর্তন করা হয়নি।
- Upload payload-এর ধরন অকারণে বদলানো হয়নি; `inputFileLocal` এখনো TDLib 1.8.64 schema অনুযায়ী ব্যবহৃত হচ্ছে।

## ইনস্টল করার পরে যাচাই

এই ZIP-এর package.json প্রয়োগের পরে প্রজেক্ট ফোল্ডারে চালাতে হবে:

```bash
npm install
npm explain @prebuilt-tdlib/win32-x64
```

Windows output-এ root এবং `prebuilt-tdlib`-এর nested dependency—দুটিই 0.1008064.0 হওয়া উচিত। এরপর Railway/Linux deployment-এ `@prebuilt-tdlib/linux-x64-glibc`-ও 0.1008064.0 কিনা নিশ্চিত করতে হবে।

তারপর সার্ভার restart করে ছোট একটি test document Telegram Saved Messages-এ upload করতে হবে। বাস্তব Telegram upload test সফল না হওয়া পর্যন্ত এই Phase-কে verified fix বলা যাবে না।

## সীমাবদ্ধতা

এই build environment-এ npm registry থেকে package-lock regenerate করা যায়নি (network timeout), এবং বাস্তব Telegram account/session সংযুক্ত নেই। তাই `package-lock.json` আগের অবস্থায় রাখা হয়েছে; `npm install` চালালে npm নতুন overrides অনুযায়ী lockfile আপডেট করবে। এই ZIP-কে upload-success প্রমাণ হিসেবে গণ্য করা যাবে না।
