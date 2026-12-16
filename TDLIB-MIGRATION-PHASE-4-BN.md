# TaleCloud — TDLib Migration Phase 4

## এই ধাপে করা কাজ
- TDLib authentication-এর জন্য আলাদা test যোগ করা হয়েছে: Telegram account-এ Two-Step Verification বন্ধ থাকলে OTP যাচাইয়ের পরই login `ready` হবে।
- 2FA password callback না এলে TaleCloud অতিরিক্ত password চাইবে না—`tdl`-এর login contract অনুযায়ী `getPassword` কেবল TDLib password step এলে কল হয়।
- আগের OTP + 2FA enabled mock flow এবং invalid phone/OTP validation test-ও পুনরায় চালানো হয়েছে।

## যাচাই
- `node --check server/telegram/tdlib-auth.js` — সফল
- `node --check server/telegram/tdlib-manager.js` — সফল
- `node --test tests/backend/tdlib-auth.test.js` — ৩টি test সফল

## এখনো অসম্পূর্ণ
- TDLib auth service এখনো `/api/auth/*` HTTP route বা frontend-এর সঙ্গে যুক্ত নয়।
- TaleCloud-এর বিদ্যমান GramJS session cookie/session store এবং Telegram-নির্ভর route-গুলো এখনো GramJS ব্যবহার করে।
- TDLib client-এর স্থায়ী account ownership/session restore ও route migration পরবর্তী ধাপ।
- Docker/native TDLib build এবং বাস্তব Telegram account login এখানে পরীক্ষা করা হয়নি।
- Railway/Supabase/production-এ কোনো পরিবর্তন করা হয়নি।

## নিরাপত্তা
OTP বা 2FA password chat-এ পাঠাবেন না। বাস্তব integration চালুর আগে login session-কে authenticated TaleCloud user-এর সঙ্গে server-side bind করতে হবে এবং rate limit/CSRF/session expiry নিশ্চিত করতে হবে।
