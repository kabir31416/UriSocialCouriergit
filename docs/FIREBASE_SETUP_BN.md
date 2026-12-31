# টেস্ট Firebase প্রজেক্ট চালু করার ধাপ

নতুন অ্যাপ পুরোনো লাইভ প্রজেক্টে (`projecturi-00360`) চালানো যাবে না। পুরোনো অ্যাপ বন্ধ
হয়ে যাবে। তাই আলাদা একটা প্রজেক্ট লাগবে। ভুলে লাইভ প্রজেক্টে deploy করতে গেলে কমান্ড নিজেই থেমে যাবে।

## ক. ব্রাউজারে (১০-১৫ মিনিট)

1. <https://console.firebase.google.com> এ গিয়ে **Create a project**। নাম দিন `uri-courier-dev`।
   Google Analytics লাগবে না। নামের নিচে যে **Project ID** দেখায়, সেটা লিখে রাখুন।
2. বাম পাশের নিচে **Upgrade** থেকে **Blaze** প্ল্যান নিন। কার্ড লাগবে। সার্ভারের কোড (Cloud
   Functions) আর ছবি রাখার জায়গা (Storage) এই প্ল্যান ছাড়া চলে না। প্রতি মাসে বিনা খরচের একটা
   সীমা আছে, টেস্টের ব্যবহার সাধারণত তার আশেপাশেই থাকে। **Budget alert** ৫ ডলারে দিয়ে রাখুন।
   এটা শুধু জানায়, খরচ বন্ধ করে না।
3. **Authentication > Get started > Email/Password** চালু করুন। একই পাতায় **Anonymous** চালু
   করুন (ওয়েবসাইটে লগইন ছাড়া ট্র্যাক করতে)।
4. **Firestore Database > Create database**। Location: **asia-south1 (Mumbai)**, Production mode।
   Location পরে বদলানো যায় না।
5. **Storage > Get started**। Location একই: **asia-south1**।
6. **Project settings (চাকা) > General > Your apps > Web (`</>`)**। যেকোনো নাম দিন। যে
   `firebaseConfig` দেখাবে, সেখান থেকে `apiKey`, `authDomain`, `projectId`, `appId` রাখুন। এগুলো
   গোপন না। **Service account key কাউকে দেবেন না, চ্যাটেও না।**

## খ. কম্পিউটারে (একবার)

Node.js 22 লাগবে (<https://nodejs.org>)। তারপর টার্মিনালে, নিজের Project ID বসিয়ে:

```bash
git clone https://github.com/kabir31416/UriSocialCouriergit
cd UriSocialCouriergit
git checkout claude/wizardly-hopper-n10xnj
npm --prefix functions install
npx firebase-tools@14 login
npx firebase-tools@14 deploy --project uri-courier-dev
```

- `WEB_API_KEY` চাইলে ৬ নম্বর ধাপের `apiKey` দিন।
- পুরোনো build কত দিন রাখবে জিজ্ঞেস করলে Enter চাপুন।
- প্রথমবার `Eventarc` বা `permission` নিয়ে আটকালে ৫ মিনিট পর শেষ কমান্ডটা আবার চালান।

## গ. ফোনে অ্যাপ

```bash
git clone https://github.com/kabir31416/uri-courier-mobile
cd uri-courier-mobile
git checkout claude/wizardly-hopper-n10xnj
npm install
cp .env.example .env.local     # Windows: copy .env.example .env.local
```

`.env.local` খুলে চারটা মান বসান, তারপর `npx expo start`। ফোনে Expo Go দিয়ে QR কোড স্ক্যান করুন।

## ঘ. নিজেকে অ্যাডমিন করা

1. অ্যাপে অ্যাকাউন্ট খুলুন।
2. Firebase Console-এ **Authentication > Users** থেকে নিজের **User UID** কপি করুন।
3. **Firestore Database > Start collection**। Collection ID: `Admins`। Document ID: ওই UID।
   কোনো ঘর ভরা লাগবে না। Save।
4. কয়েক সেকেন্ডের মধ্যে অ্যাপের অ্যাকাউন্ট পাতায় **হাব** চলে আসবে।

নিজের পরিচয় নিজে যাচাই করা যায় না। তাই বহন পরীক্ষা করতে অন্তত দুইটা অ্যাকাউন্ট লাগবে।
