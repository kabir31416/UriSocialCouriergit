# Firebase প্রজেক্ট চালু করার ধাপ

পুরোনো অ্যাপ বন্ধ, তাই নতুন অ্যাপ একই প্রজেক্টে (`projecturi-00360`) চলবে। **খ** অংশের deploy
চালালে পুরোনো নিরাপত্তার নিয়ম বদলে যাবে, কারো ফোনে পুরোনো অ্যাপ থাকলে সেটা আর কাজ করবে না।

## ক. ব্রাউজারে

1. **Blaze** প্ল্যান চালু আছে কি না দেখুন (বাম পাশের নিচে)। না থাকলে **Upgrade**, কার্ড লাগবে।
   **Budget alert** ৫ ডলারে দিন। এটা শুধু জানায়, খরচ বন্ধ করে না।
2. **Authentication > Sign-in method** এ **Email/Password** আর **Anonymous** দুটোই চালু করুন।
   Anonymous লাগে ওয়েবসাইটে লগইন ছাড়া ট্র্যাক করতে।
3. **Storage** লাগবে না, ছবি থাকবে cPanel-এ। আগে থেকে চালু থাকলে **Storage > Rules**-এ
   `allow read, write: if false;` লিখে **Publish** দিন, যাতে পুরোনো ফাইল কেউ খুলতে না পারে।
4. **Project settings (চাকা) > General > Your apps** থেকে Web অ্যাপের `apiKey` দেখে রাখুন, খ অংশে
   লাগবে। এটা গোপন না। **Service account key কাউকে দেবেন না, চ্যাটেও না।**
5. **পুরোনো টেস্ট অ্যাকাউন্ট মুছুন।** **Authentication > Users** এ সব বেছে **Delete**। না মুছলে ওই
   ইমেইল দিয়ে নতুন অ্যাপে অ্যাকাউন্ট খোলা যাবে না।

## খ. কম্পিউটারে (একবার)

Node.js 22 লাগবে (<https://nodejs.org>)। টার্মিনালে একটা একটা করে চালান।

**১. কোড নামান ও লগইন করুন**

```bash
git clone https://github.com/kabir31416/UriSocialCouriergit
cd UriSocialCouriergit
git checkout claude/wizardly-hopper-n10xnj
npm --prefix functions install
npx firebase-tools@14 login
```

**২. পুরোনো টেস্ট ডেটাবেজ মুছে Mumbai-তে নতুন করে খুলুন**

পুরোনো অ্যাপের সব ডেটা টেস্টের ছিল। মোছার পর আর ফেরানো যায় না, তাই কিছু রাখতে চাইলে আগে কপি নিন।

```bash
npx firebase-tools@14 firestore:databases:delete "(default)" --project projecturi-00360
```

অন্তত ৫ মিনিট অপেক্ষা করুন, একই নামে আবার খুলতে এটা লাগে। তারপর:

```bash
npx firebase-tools@14 firestore:databases:create "(default)" --location asia-south1 --project projecturi-00360
```

**৩. cPanel-এ ছবির জায়গা আর চাবি**

[`CPANEL_MEDIA_BN.md`](CPANEL_MEDIA_BN.md)-এর ধাপগুলো শেষ করুন।

**৪. সার্ভারের কোড আর নিয়ম তুলুন**

```bash
npx firebase-tools@14 deploy --project projecturi-00360
```

- `WEB_API_KEY` চাইলে ক অংশের ৪ নম্বর ধাপের `apiKey` দিন।
- `MEDIA_URL` চাইলে দিন `https://আপনার-ডোমেইন/media/index.php`।
- `sendChatNotification(us-central1)` মুছবে কি না জিজ্ঞেস করলে `y` দিন। ওটা পুরোনো অ্যাপের, নতুনটা
  Mumbai-তে বসবে। অন্য কোনো নাম দেখালে `N` দিয়ে আগে জানান।
- পুরোনো build কত দিন রাখবে জিজ্ঞেস করলে Enter চাপুন।
- প্রথমবার `Eventarc` বা `permission` নিয়ে আটকালে ৫ মিনিট পর শেষ কমান্ডটা আবার চালান।

## গ. ফোনে অ্যাপ

অ্যাপে Firebase-এর তথ্য বসানোই আছে, কিছু লিখতে হবে না।

```bash
git clone https://github.com/kabir31416/uri-courier-mobile
cd uri-courier-mobile
git checkout claude/wizardly-hopper-n10xnj
npm install
```

**দ্রুত দেখতে:** `npx expo start`, তারপর ফোনের Expo Go দিয়ে QR কোড স্ক্যান। এতে দুটো জিনিস পুরো
চলে না: চ্যাটের নোটিফিকেশন আসে না, আর অ্যাপ খোলা না থাকলে যাত্রীর অবস্থান যায় না।

**সবকিছুসহ (APK):** এই দুটোর জন্য আসল অ্যাপ ইনস্টল করতে হবে। বিনা খরচে <https://expo.dev>-এ
একটা অ্যাকাউন্ট খুলে:

```bash
npx eas-cli@latest login
npx eas-cli@latest init
npx eas-cli@latest build -p android --profile apk
```

`keystore` বানাবে কি না জিজ্ঞেস করলে **Yes**। শেষে একটা লিংক আসবে, ফোনে খুলে ইনস্টল করুন।

## ঘ. নিজেকে অ্যাডমিন করা

1. অ্যাপে অ্যাকাউন্ট খুলুন।
2. Firebase Console-এ **Authentication > Users** থেকে নিজের **User UID** কপি করুন।
3. **Firestore Database > Start collection**। Collection ID: `Admins`। Document ID: ওই UID।
   কোনো ঘর ভরা লাগবে না। Save।
4. কয়েক সেকেন্ডের মধ্যে অ্যাপের অ্যাকাউন্ট পাতায় **হাব** চলে আসবে।

নিজের পরিচয় নিজে যাচাই করা যায় না। তাই বহন পরীক্ষা করতে অন্তত দুইটা অ্যাকাউন্ট লাগবে।

**টাকা নেওয়ার নম্বর বসান।** ড্যাশবোর্ডে **পেমেন্ট > নম্বর ও কমিশন**-এ গিয়ে URI-এর bKash, Nagad বা
Rocket নম্বর দিন। কমিশন ১০% বসানোই আছে, চাইলে এখান থেকেই বদলানো যায়। নম্বর না বসালে প্রেরক টাকা দিতে পারবেন না, হাতে হাতে পার্সেলও এগোবে না।

## ঙ. চ্যাট ও লাইভ লোকেশন দেখে নেওয়া

দুটো ফোনে APK ইনস্টল করে দুটো অ্যাকাউন্ট খুলুন। যাত্রীর অ্যাকাউন্টের পরিচয় আগে অনুমোদন করুন।

1. **চ্যাট:** এক ফোনে অ্যাপ বন্ধ রাখুন, অন্য ফোন থেকে বার্তা পাঠান। নোটিফিকেশন আসবে, চাপ দিলে ওই
   চ্যাট খুলবে।
2. **পেমেন্ট:** প্রেরক যাত্রী বেছে নিয়ে টাকা পাঠিয়ে লেনদেন নম্বর দেবেন। ড্যাশবোর্ডের **পেমেন্ট** পেজে
   "হ্যাঁ, পেয়েছি" চাপলে যাত্রীর ফোনে খবর যাবে।
3. **লাইভ লোকেশন:** যাত্রী "পার্সেল বুঝে পেয়েছি" চাপলে ফোন লোকেশনের অনুমতি চাইবে। অনুমতি দিলে
   প্রেরকের পার্সেলের পাতায় ম্যাপ আসবে। যাত্রীর ফোন লক থাকলেও চলবে। ডেলিভারির কোড দিলে বন্ধ হবে।

কিছু ফোনে (Xiaomi, Oppo, Vivo, Realme) ব্যাটারি বাঁচাতে পেছনের অ্যাপ বন্ধ করে দেয়। যাত্রীর
অবস্থান থেমে গেলে ফোনের সেটিংসে URI Courier-এর ব্যাটারি **No restrictions** করে দিন।

iPhone-এ নোটিফিকেশনের জন্য Apple Developer অ্যাকাউন্ট ও আলাদা চাবি লাগবে, সেটা iOS-এর সময় হবে।
