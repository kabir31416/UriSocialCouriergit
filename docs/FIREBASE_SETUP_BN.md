# Firebase প্রজেক্ট চালু করার ধাপ

পুরোনো অ্যাপ বন্ধ, তাই নতুন অ্যাপ একই প্রজেক্টে (`projecturi-00360`) চলবে। **খ** অংশের deploy
চালালে পুরোনো নিরাপত্তার নিয়ম বদলে যাবে, কারো ফোনে পুরোনো অ্যাপ থাকলে সেটা আর কাজ করবে না।

## ক. ব্রাউজারে

1. **Location দেখুন।** <https://console.cloud.google.com/firestore/databases?project=projecturi-00360>
   পাতায় `(default)` ডেটাবেজের পাশে Location লেখা আছে। `asia-south1` হলে সবচেয়ে ভালো। অন্য কিছু হলে
   আগে জানান। তৈরি হওয়া ডেটাবেজের Location বদলানো যায় না।
2. **পুরোনো নিয়মের কপি রাখুন।** [Firebase Console](https://console.firebase.google.com/project/projecturi-00360)
   থেকে **Firestore Database > Rules** এর পুরো লেখাটা একটা ফাইলে রাখুন। **Storage > Rules** থাকলে
   সেটাও।
3. **ডেটার ব্যাকআপ নিন।** Google Cloud Console-এ **Firestore > Import/Export > Export**।
4. **পুরোনো ব্যালেন্স দেখুন।** পুরোনো অ্যাপে ব্যালেন্স ফোন থেকেই লেখা যেত, তাই সেগুলো ভুল হতে পারে।
   নতুন অ্যাপে ওই টাকা তোলার আবেদন করা যাবে। deploy করার আগে ঠিক করুন কোনটা থাকবে।
5. **Blaze** প্ল্যান চালু আছে কি না দেখুন (বাম পাশের নিচে)। না থাকলে **Upgrade**, কার্ড লাগবে।
   **Budget alert** ৫ ডলারে দিন। এটা শুধু জানায়, খরচ বন্ধ করে না।
6. **Authentication > Sign-in method** এ **Email/Password** আর **Anonymous** দুটোই চালু করুন।
   Anonymous লাগে ওয়েবসাইটে লগইন ছাড়া ট্র্যাক করতে।
7. **Storage** চালু না থাকলে **Get started**। Location **asia-south1**।
8. **Project settings (চাকা) > General > Your apps > Add app > Web (`</>`)**। যেকোনো নাম দিন।
   `firebaseConfig` থেকে `apiKey`, `authDomain`, `projectId`, `appId` রাখুন। এগুলো গোপন না।
   **Service account key কাউকে দেবেন না, চ্যাটেও না।**

## খ. কম্পিউটারে (একবার)

ক অংশ শেষ না করে এটা চালাবেন না। Node.js 22 লাগবে (<https://nodejs.org>)। তারপর টার্মিনালে:

```bash
git clone https://github.com/kabir31416/UriSocialCouriergit
cd UriSocialCouriergit
git checkout claude/wizardly-hopper-n10xnj
npm --prefix functions install
npx firebase-tools@14 login
npx firebase-tools@14 deploy --project projecturi-00360
```

- `WEB_API_KEY` চাইলে ৮ নম্বর ধাপের `apiKey` দিন।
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

`.env.local` খুলে চারটা মান বসান, তারপর `npx expo start`। ফোনে Expo Go দিয়ে QR কোড স্ক্যান করুন।

## ঘ. নিজেকে অ্যাডমিন করা

1. অ্যাপে অ্যাকাউন্ট খুলুন।
2. Firebase Console-এ **Authentication > Users** থেকে নিজের **User UID** কপি করুন।
3. **Firestore Database > Start collection**। Collection ID: `Admins`। Document ID: ওই UID।
   কোনো ঘর ভরা লাগবে না। Save।
4. কয়েক সেকেন্ডের মধ্যে অ্যাপের অ্যাকাউন্ট পাতায় **হাব** চলে আসবে।

নিজের পরিচয় নিজে যাচাই করা যায় না। তাই বহন পরীক্ষা করতে অন্তত দুইটা অ্যাকাউন্ট লাগবে।
