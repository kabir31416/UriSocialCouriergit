const { FieldValue } = require("firebase-admin/firestore");
const { getMessaging } = require("firebase-admin/messaging");
const { db, users } = require("./lib");

const GONE = ["messaging/registration-token-not-registered", "messaging/invalid-registration-token"];

/**
 * Shows a notification on someone's phone, also while the app is closed. `data`
 * is what the app opens when it is tapped (src/lib/notifications.ts there). One
 * `tag` keeps one notification. Never fails: what it tells about has happened already.
 */
async function notify(uid, { title, body, data, tag, channel = "updates" }) {
  if (!uid) return;
  try {
    const user = await users.doc(uid).get();
    const token = user.data()?.fcmToken;
    if (!token) return;
    try {
      await getMessaging().send({
        token, notification: { title, body: body.slice(0, 200) },
        // `body` is where the app looks for data.
        data: { body: JSON.stringify(data), tag, channelId: channel },
        android: { priority: "high", notification: { channelId: channel, tag, color: "#086471", defaultSound: true } },
      });
    } catch (error) {
      if (!GONE.includes(error.code)) throw error;
      // The app was removed from that phone. Keep the token if a new phone has replaced it meanwhile.
      await db.runTransaction(async (tx) => {
        const now = await tx.get(user.ref);
        if (now.data()?.fcmToken === token) tx.update(user.ref, { fcmToken: FieldValue.delete() });
      });
    }
  } catch (error) {
    console.error("Notification not sent:", error.code ?? error.message);
  }
}

module.exports = { notify };
