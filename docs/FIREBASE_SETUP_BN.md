# Firebase প্রজেক্ট চালু করার ধাপ

পুরোনো অ্যাপ বন্ধ, তাই নতুন অ্যাপ একই প্রজেক্টে (`projecturi-00360`) চলবে। **খ** অংশের deploy
চালালে পুরোনো নিরাপত্তার নিয়ম বদলে যাবে, কারো ফোনে পুরোনো অ্যাপ থাকলে সেটা আর কাজ করবে না।

## ক. ব্রাউজারে

1. **Blaze** প্ল্যান চালু আছে কি না দেখুন (বাম পাশের নিচে)। না থাকলে **Upgrade**, কার্ড লাগবে।
   **Budget alert** ৫ ডলারে দিন। এটা শুধু জানায়, খরচ বন্ধ করে না।
2. **Authentication > Sign-in method** এ **Email/Password** আর **Anonymous** দুটোই চালু করুন।
   Anonymous লাগে ওয়েবসাইটে লগইন ছাড়া ট্র্যাক করতে।
3. **Storage** চালু না থাকলে **Get started**। Location **asia-south1**।
4. **Project settings (চাকা) > General > Your apps > Add app > Web (`</>`)**। যেকোনো নাম দিন।
   `firebaseConfig` থেকে `apiKey`, `authDomain`, `projectId`, `appId` রাখুন। এগুলো গোপন না।
   **Service account key কাউকে দেবেন না, চ্যাটেও না।**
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

**৩. সার্ভারের কোড আর নিয়ম তুলুন**

```bash
npx firebase-tools@14 deploy --project projecturi-00360
```

- `WEB_API_KEY` চাইলে ক অংশের ৪ নম্বর ধাপের `apiKey` দিন।
- `sendChatNotification(us-central1)` মুছবে কি না জিজ্ঞেস করলে `y` দিন। ওটা পুরোনো অ্যাপের, নতুনটা
  Mumbai-তে বসবে। অন্য কোনো নাম দেখালে `N` দিয়ে আগে জানান।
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

প্রজেক্টের মানগুলো ওই ফাইলে বসানোই আছে। এবার `npx expo start`। ফোনে Expo Go দিয়ে QR কোড স্ক্যান করুন।

## ঘ. নিজেকে অ্যাডমিন করা

1. অ্যাপে অ্যাকাউন্ট খুলুন।
2. Firebase Console-এ **Authentication > Users** থেকে নিজের **User UID** কপি করুন।
3. **Firestore Database > Start collection**। Collection ID: `Admins`। Document ID: ওই UID।
   কোনো ঘর ভরা লাগবে না। Save।
4. কয়েক সেকেন্ডের মধ্যে অ্যাপের অ্যাকাউন্ট পাতায় **হাব** চলে আসবে।

নিজের পরিচয় নিজে যাচাই করা যায় না। তাই বহন পরীক্ষা করতে অন্তত দুইটা অ্যাকাউন্ট লাগবে।
