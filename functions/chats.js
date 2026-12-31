const { FieldValue, Timestamp } = require("firebase-admin/firestore");
const { getMessaging } = require("firebase-admin/messaging");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onDocumentCreated } = require("firebase-functions/v2/firestore");
const { db, users, parcels, identities, refuse, requireMember, requireId, requireApproved, firstName, isOpen } = require("./lib");

/**
 * Opens the chat of two people about one parcel. A rider may not know who the
 * sender is yet, so the server finds them. Messages are written by the apps.
 */
exports.openChat = onCall(async (request) => {
  const uid = requireMember(request);
  const parcel = await parcels.doc(requireId(request.data, "parcelDocId")).get();
  if (!parcel.exists) throw new HttpsError("not-found", "Parcel not found.");
  const { userId, riderId, parcelId, offers = {} } = parcel.data();

  let other = userId;
  if (userId === uid) {
    other = requireId(request.data, "personId");
    if (other !== riderId && !offers[other] && !(await hasTrip(other))) {
      throw new HttpsError("permission-denied", "This person has nothing to do with the parcel.");
    }
  } else if (riderId !== uid) {
    if (!isOpen(parcel.data())) throw refuse("failed-precondition", "gone", "This parcel is no longer open.");
    requireApproved(await identities.doc(uid).get());
  }
  if (other === uid) throw new HttpsError("invalid-argument", "You cannot chat with yourself.");

  const members = [uid, other].sort();
  const ref = db.collection("Chats").doc(`${members.join("_")}_${parcelId}`);
  await db.runTransaction(async (tx) => {
    const [chat, ...people] = await tx.getAll(ref, ...members.map((id) => users.doc(id)));
    if (chat.exists) return;
    tx.create(ref, {
      members, parcelId, names: Object.fromEntries(people.map((p) => [p.id, firstName(p.data()?.name)])),
      unread: {}, cleared: {}, createdAt: FieldValue.serverTimestamp(),
    });
  });
  return { id: ref.id };
});

async function hasTrip(uid) {
  const trips = await db.collection("Routes").where("userId", "==", uid).get();
  return trips.docs.some((d) => d.data().departAt > Timestamp.now());
}

exports.sendChatNotification = onDocumentCreated("Chats/{chatId}/Messages/{messageId}", async (event) => {
  if (!event.data) return;
  const { receiverId, message } = event.data.data();
  const receiver = await users.doc(receiverId).get();
  const token = receiver.data()?.fcmToken;
  if (!token) return;
  await getMessaging().send({ notification: { title: "New message", body: message || "📩 New Message" }, token });
});
