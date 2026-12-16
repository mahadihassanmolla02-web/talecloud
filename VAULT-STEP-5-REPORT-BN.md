# TaleCloud — ধাপ ৫: Vault & Security রিপোর্ট

## এই আপডেটে যা করা হয়েছে

1. **Production configuration guard:** `SESSION_ENCRYPTION_KEY` না থাকলে Vault setup/unlock এখন শুরুতেই 503 দিয়ে বন্ধ হবে। ফলে token sign করার key না থাকা অবস্থায় ভুল করে PIN hash ডাটাবেজে সেভ হবে না।
2. **PIN/Password ইনপুট সীমা:** ওয়েব ফর্ম ও সার্ভারে সর্বোচ্চ ২৫৬ অক্ষর। অতিরিক্ত বড় ইনপুট hash করার আগেই reject হবে।
3. **scrypt যাচাই শক্ত করা:** কেবল TaleCloud যে scrypt parameter তৈরি করে সেটিই গ্রহণ করা হবে। ডাটাবেজে নষ্ট/অস্বাভাবিক parameter থাকলে তা দিয়ে অতিরিক্ত CPU/RAM খরচ করানো যাবে না। Salt ও hash-এর দৈর্ঘ্য/ফরম্যাটও যাচাই হয়।
4. **Vault token যাচাই শক্ত করা:** অতিরিক্ত বড় token, ভুল payload, ভবিষ্যৎ সময়ের token, মেয়াদোত্তীর্ণ token এবং ৩০ মিনিটের বেশি মেয়াদের token reject হবে।
5. **Throttle memory cleanup:** অনেক account-এর পুরোনো ব্যর্থ PIN প্রচেষ্টার entry জমে থাকলে সেগুলো পরিষ্কারের ব্যবস্থা হয়েছে।
6. **UI-এর নিরাপত্তা-সংক্রান্ত ভাষা সংশোধন:** ওয়েব সংস্করণে Android/Windows সমর্থনের অযাচাইকৃত দাবি সরানো হয়েছে এবং পরিষ্কার বলা হয়েছে যে এটি end-to-end encryption নয়।
7. **Regression test:** scrypt record validation, token tampering, wrong owner, oversized token, অতিরিক্ত token lifetime এবং oversized PIN/password নিয়ে পরীক্ষা যোগ হয়েছে।

## যে নিরাপত্তা ব্যবস্থা আগেই ছিল এবং রাখা হয়েছে

- PIN/Password plaintext হিসেবে সংরক্ষণ হয় না; salted scrypt hash রাখা হয়।
- Vault API-তে account authentication ও user-scoped signed token লাগে।
- Locked অবস্থায় `/api/cloud/data`-তে Vault file-এর নাম/metadata দেওয়া হয় না।
- ভুল PIN-এ ৫ বার চেষ্টা হলে ৫ মিনিট lockout বর্তমান server process-এ কার্যকর হয়।

## গুরুত্বপূর্ণ সীমাবদ্ধতা — এখনো বাকি

- **End-to-end encryption নেই:** ফাইলের bytes আলাদা PIN দিয়ে browser-side encrypt করা হয়নি। তাই Vault-কে E2EE বা এমন দাবি করা যাবে না যে সার্ভার কখনোই ফাইল পড়তে পারবে না।
- **Persistent/distributed rate limit বাকি:** বর্তমানে ভুল PIN-এর counter process memory-তে। Server restart বা একাধিক instance থাকলে counter reset/split হতে পারে।
- **Server-side token revoke/device session বাকি:** Lock button বর্তমান browser-এর memory থেকে token সরায়। Token কেউ কপি করে রাখলে সেটি সর্বোচ্চ ৩০ মিনিট মেয়াদ শেষ না হওয়া পর্যন্ত চলতে পারে।
- PIN/Password reset বা recovery ব্যবস্থা নেই।

## পরীক্ষা

| পরীক্ষা | ফলাফল |
|---|---|
| `node --check server/index.js` | PASS |
| `node --check server/security/vault.js` | PASS |
| `node --check tests/backend/vault.test.js` | PASS |
| `node --check tests/backend/vault-crypto.test.js` | PASS |
| `node --test tests/backend/vault-crypto.test.js` | PASS — ২টি test |
| Full backend integration tests | চালানো যায়নি — dependencies ইনস্টল নেই |
| Client tests / Vite build | চালানো যায়নি — dependencies ইনস্টল নেই |

**সংস্করণ:** v1.1.7  
**পরবর্তী ধাপ:** Step 6 — Search & Organization.
