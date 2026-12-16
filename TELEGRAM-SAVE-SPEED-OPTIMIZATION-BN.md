# Telegram Save Speed Optimization (BN)

এই আপডেটে Telegram-এ ভিডিও সেভের পরের অপ্রয়োজনীয় কাজ কমানো হয়েছে।

1. GramJS-এর `sendFile`-এ ৪টি upload worker চালু করা হয়েছে। প্রয়োজন হলে Railway Variables-এ `TELEGRAM_UPLOAD_WORKERS` দিয়ে ১–৮ এর মধ্যে মান সেট করা যাবে। ডিফল্ট ৪।
2. GramJS-এর progress callback আসলে ০–১ fraction দেয়; আগের কোডে `(uploaded, total)` ধরে নেওয়ায় Telegram transfer progress সঠিকভাবে পড়া হচ্ছিল না। এখন fraction অনুযায়ী অগ্রগতি দেখানো হয়।
3. Telegram-only ভিডিও পাঠানোর পর একই ভিডিও আবার পুরোটা পড়ে SHA-256 হিসাব করা বন্ধ করা হয়েছে। ভিডিওর স্থায়ী Railway কপি তৈরি হয় না; এই অতিরিক্ত hash pass Telegram-এ সেভের পর আর প্রয়োজনীয় ছিল না। অন্যান্য ফাইলের hash আগের মতোই থাকে।

## সীমাবদ্ধতা

- Telegram server, Railway network, Telegram rate limit এবং সংযোগের গতি বাস্তব সর্বোচ্চ গতি নির্ধারণ করে। ৪ worker সব নেটওয়ার্কে দ্রুত হবে এমন নিশ্চয়তা নেই; `TELEGRAM_UPLOAD_WORKERS` দিয়ে ২/৪/৬/৮ পরীক্ষা করা যায়।
- এই পরিবেশে live Railway deployment এবং Telegram account-এ বাস্তব ভিডিও পাঠিয়ে benchmark করা হয়নি।
- Batch Upload System যোগ করা হয়নি।
- ভিডিও Telegram-only রাখা এবং সফল Telegram send-এর পর অস্থায়ী ফাইল পরিষ্কার করার বিদ্যমান নিয়ম অক্ষত রাখা হয়েছে।
