# cPanel-এ ছবি রাখার ব্যবস্থা

পরিচয় যাচাইয়ের NID ও সেলফি আপনার cPanel হোস্টিংয়ে থাকবে। Firebase Storage লাগবে না।

ছবি আগে সার্ভারে তালা দেওয়া (এনক্রিপ্ট) হয়, তারপর cPanel-এ যায়। খোলার চাবি cPanel-এ থাকে না।
তাই হোস্টিংয়ের পাসওয়ার্ড কারও হাতে গেলেও তিনি ছবি দেখতে পারবেন না।

## ১. দুটো চাবি বানান

`docs/FIREBASE_SETUP_BN.md`-এর খ অংশের ১ নম্বর ধাপের পর একই ফোল্ডারে চালান:

```bash
node functions/tools/keys.js
```

`MEDIA_KEY` আর `PHOTO_KEY` নামে দুটো লম্বা লেখা আসবে। **দুটোই গোপন**, চ্যাটে বা GitHub-এ দেবেন না।
`PHOTO_KEY` নিরাপদ জায়গায় লিখে রাখুন। এটা হারালে আগের কোনো ছবি আর খোলা যাবে না।

## ২. cPanel-এ দুটো ফাইল

**File Manager** খুলে:

1. `cpanel/uri-media-config.php` ফাইলটা **হোম ফোল্ডারে** আপলোড করুন, অর্থাৎ `public_html`-এর
   পাশে, ভেতরে নয়। তারপর Edit চেপে `'key' => ''`-এর খালি জায়গায় `MEDIA_KEY` বসিয়ে Save করুন।
2. `public_html`-এর ভেতরে `media` নামে ফোল্ডার বানিয়ে সেখানে `cpanel/media/index.php` আপলোড করুন।

```
হোম ফোল্ডার
├── uri-media-config.php      ← চাবি এখানে
├── uri-media-files           ← ছবি এখানে জমবে, নিজে থেকেই তৈরি হবে
└── public_html
    └── media
        └── index.php
```

**ঠিক হলো কি না:** ব্রাউজারে `https://আপনার-ডোমেইন/media/index.php` খুলুন।

| যা দেখবেন | মানে |
|---|---|
| `not allowed` | সব ঠিক আছে। বাইরের কেউ ঢুকতে পারবে না, এটাই হওয়ার কথা। |
| `key is not set` | চাবি বসানো হয়নি |
| `uri-media-config.php not found` | ফাইলটা হোম ফোল্ডারে নেই |
| `must be outside the public folder` | ফাইলটা `public_html`-এর ভেতরে চলে গেছে |

ঠিকানা `https` দিয়ে খুলতে হবে। না খুললে cPanel-এর **SSL/TLS Status** থেকে **Run AutoSSL** দিন।

## ৩. Firebase-কে চাবি দিন

```bash
npx firebase-tools@14 functions:secrets:set MEDIA_KEY --project projecturi-00360
npx firebase-tools@14 functions:secrets:set PHOTO_KEY --project projecturi-00360
```

জিজ্ঞেস করলে চাবি পেস্ট করে Enter দিন। লেখার সময় পর্দায় কিছু দেখা যাবে না, এটাই স্বাভাবিক।

এরপর `firebase deploy` চালালে `MEDIA_URL` চাইবে। সেখানে দিন
`https://আপনার-ডোমেইন/media/index.php`।

## মনে রাখুন

- cPanel-এর ব্যাকআপে ছবিগুলোও থাকে, তবে তালা দেওয়া অবস্থায়।
- হোস্টিং বদলালে `uri-media-files` ফোল্ডার আর ওপরের দুটো ফাইল নতুন জায়গায় নিন, তারপর নতুন
  `MEDIA_URL` দিয়ে আবার deploy করুন।
- হোস্টিং বন্ধ থাকলে শুধু পরিচয় যাচাই থেমে থাকবে। পার্সেল, চ্যাট ও ট্র্যাকিং চলবে।
