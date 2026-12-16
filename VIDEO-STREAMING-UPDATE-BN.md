# TaleCloud Video Streaming Update

এই আপডেটে Telegram থেকে পুনরুদ্ধার করা ভিডিও প্রথমবারের পর সার্ভারের upload cache-এ রাখা হয় এবং metadata-তে localPath সংরক্ষণ করা হয়। Media/Download route-এ Express `sendFile()` দিয়ে ফাইল পাঠানো হয়; Express static file sender HTTP byte-range request সমর্থন করে, ফলে ব্রাউজারের ভিডিও player seek করতে পারে এবং পুরো ভিডিও একসঙ্গে Node.js memory-তে লোড হয় না।

## সীমাবদ্ধতা
- প্রথম Telegram recovery-তে TDLib/GramJS-এর নিজস্ব download সম্পূর্ণ হতে পারে; তারপর cache-এ সংরক্ষণ হয়।
- Cache অবশ্যই persistent Railway Volume-এ থাকা উচিত। Ephemeral filesystem হলে redeploy-এ cache হারাতে পারে এবং পুনরায় Telegram থেকে আনতে হবে।
- Live Railway, Telegram account, large-video Range playback এবং browser compatibility এই পরিবেশে end-to-end পরীক্ষা করা হয়নি।
- কোনো নির্দিষ্ট MB limit কোডে যোগ করা হয়নি; বাস্তব সীমা Telegram, disk, network ও hosting-এর ওপর নির্ভর করবে।
