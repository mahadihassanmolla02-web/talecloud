# TaleCloud — Step 6: Search & Organization (v1.1.8)

## এই ধাপে কী পরিবর্তন হয়েছে

1. **উন্নত Global Search:** আগের মতো সব ফোল্ডারের ফাইল একসঙ্গে খোঁজা যায়। এখন ফাইলের নামের পাশাপাশি MIME type, category, file ID, extension, tags এবং folder path-ও সার্চে বিবেচিত হয়।
2. **Folder path search:** ফোল্ডারের নামের পাশাপাশি তার parent path-ও সার্চে ধরা হয়।
3. **Size filter:** Under 1 MB, 1–100 MB এবং Over 100 MB—এই তিনটি দ্রুত সাইজ ফিল্টার যোগ হয়েছে।
4. **Starred only:** শুধু Starred ফাইল দেখানোর ফিল্টার যোগ হয়েছে।
5. **Clear filters:** সার্চ, type, size, starred, date এবং sort একসঙ্গে ডিফল্টে ফেরানোর অপশন যোগ হয়েছে।
6. **Safer sorting:** missing/invalid size বা createdAt থাকলেও sort comparator-এ NaN ছড়িয়ে পড়া এড়ানো হয়েছে।
7. আগের date range, type filters, custom date, folder breadcrumb, grid/list, bulk actions এবং folder search অক্ষত রাখা হয়েছে।

## সীমাবদ্ধতা

- সার্চ বর্তমানে অ্যাপে ইতিমধ্যে লোড হওয়া file/folder metadata-র ওপর client-side চলে; এটি Telegram message বা ফাইলের ভেতরের পূর্ণ টেক্সট (যেমন PDF body/OCR) সার্চ করে না।
- Server-side indexed search, OCR/content indexing, duplicate detection এবং saved searches এই ধাপে যোগ করা হয়নি।
- Search-এর ক্ষেত্রে tags field থাকলে তা ব্যবহার হয়; tag metadata না থাকলে ওই অংশে ফল পাওয়া যাবে না।

## যাচাইয়ের অবস্থা

- `node --check server/index.js` — PASS.
- ZIP integrity — packaging-এর পরে যাচাই করা হয়েছে।
- Client test — চালানো যায়নি: `npm ci` 120 সেকেন্ডে শেষ হয়নি এবং `vitest` install হয়নি।
- Vite production build — চালানো যায়নি: dependency installation অসম্পূর্ণ।
- নতুন client regression test লেখা হয়েছে: MIME/tags/folder-path search এবং size/starred/clear filters। তবে Vitest না থাকায় সেগুলো execute হয়নি।

## Release

- Version: `1.1.8`
- Previous phases 1–5 retained from v1.1.7.
- Web source only; Android/APK is out of scope.
- Railway Persistent Volume configuration remains on hold until the planned phases are complete.
