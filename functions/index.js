const { onDocumentCreated } = require("firebase-functions/v2/firestore");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getMessaging } = require("firebase-admin/messaging");
const { getAuth } = require("firebase-admin/auth");

initializeApp();
const db = getFirestore();
const auth = getAuth();

const VALID_ROLES = ["admin", "branch_manager", "rider"];

function requireSignedIn(request) {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Sign in required.");
  }
  return request.auth.uid;
}

function requireRole(request, roles) {
  const callerRole = request.auth && request.auth.token && request.auth.token.role;
  if (!request.auth || !roles.includes(callerRole)) {
    throw new HttpsError(
      "permission-denied",
      `This action requires one of: ${roles.join(", ")}.`
    );
  }
}

exports.sendChatNotification = onDocumentCreated(
  "Chats/{chatId}/Messages/{messageId}", // <-- এখানে সাবকলেকশন নাম 'Messages' capital M
  async (event) => {
    const snapshot = event.data;
    if (!snapshot) return;

    const messageData = snapshot.data();
    const senderId = messageData.senderId;
    const receiverId = messageData.receiverId;
    const messageText = messageData.message || "📩 New Message";

    const receiverDoc = await db.collection("users").doc(receiverId).get();
    const receiverToken = receiverDoc.exists ? receiverDoc.data().fcmToken : null;

    if (!receiverToken) return;

    await getMessaging().send({
      notification: { title: `New message`, body: messageText },
      token: receiverToken,
    });

    console.log(`Notification sent to ${receiverId}`);
  }
);

// ─────────────────────────────────────────────────────────────────────────
// Role & approval management (admin-only)
//
// Firestore rules deny clients from ever writing users.role / users.isAdmin
// / users.balance directly (see firestore.rules). These callable functions
// are the only way those fields change, and they run with Admin SDK
// privileges so they can also set the matching Firebase Auth custom claim
// that firestore.rules reads via request.auth.token.role.
// ─────────────────────────────────────────────────────────────────────────

exports.setUserRole = onCall(async (request) => {
  requireRole(request, ["admin"]);

  const { targetUid, role, pointId } = request.data || {};
  if (!targetUid || typeof targetUid !== "string") {
    throw new HttpsError("invalid-argument", "targetUid is required.");
  }
  if (role !== null && !VALID_ROLES.includes(role)) {
    throw new HttpsError(
      "invalid-argument",
      `role must be one of ${VALID_ROLES.join(", ")} or null to clear it.`
    );
  }

  const existing = await auth.getUser(targetUid);
  const claims = { ...(existing.customClaims || {}) };
  if (role === null) {
    delete claims.role;
  } else {
    claims.role = role;
  }
  await auth.setCustomUserClaims(targetUid, claims);

  const update = { role: role || FieldValue.delete() };
  if (pointId !== undefined) update.pointId = pointId;
  await db.collection("users").doc(targetUid).update(update);

  return { ok: true, targetUid, role: role || null };
});

exports.approveUser = onCall(async (request) => {
  requireRole(request, ["admin", "branch_manager"]);

  const { targetUid } = request.data || {};
  if (!targetUid || typeof targetUid !== "string") {
    throw new HttpsError("invalid-argument", "targetUid is required.");
  }

  await db.collection("users").doc(targetUid).update({
    status: "active",
    approvedBy: request.auth.uid,
    approvedAt: FieldValue.serverTimestamp(),
  });

  return { ok: true, targetUid, status: "active" };
});

// ─────────────────────────────────────────────────────────────────────────
// Wallet / withdrawal settlement
//
// Replaces the legacy app's behavior of debiting users.balance the moment
// a withdrawal is *requested* (so a rejected request permanently lost the
// user money, since nothing ever restored it — see
// URI_COURIER_DATA_STRUCTURE.md Section 13/19). Here, balance is untouched
// at request time and only moves, inside one transaction, when staff
// decide the request — approval debits balance, rejection debits nothing.
// ─────────────────────────────────────────────────────────────────────────

exports.requestWithdrawal = onCall(async (request) => {
  const uid = requireSignedIn(request);
  const { amount, method, phone } = request.data || {};

  if (typeof amount !== "number" || amount <= 0) {
    throw new HttpsError("invalid-argument", "amount must be a positive number.");
  }
  if (!["bKash", "Nagad", "Rocket"].includes(method)) {
    throw new HttpsError("invalid-argument", "Unsupported payout method.");
  }
  if (!phone || typeof phone !== "string") {
    throw new HttpsError("invalid-argument", "phone is required.");
  }

  const userRef = db.collection("users").doc(uid);
  const userSnap = await userRef.get();
  const balance = (userSnap.exists && userSnap.data().balance) || 0;
  if (amount > balance) {
    throw new HttpsError("failed-precondition", "Amount exceeds available balance.");
  }

  const requestId = "WR" + Math.floor(100000 + Math.random() * 900000);
  const ref = await db.collection("WithdrawRequests").add({
    requestId,
    wruserId: uid,
    method,
    phone,
    amount, // positive: the amount requested, not yet deducted
    status: "Pending",
    timestamp: FieldValue.serverTimestamp(),
  });

  return { ok: true, id: ref.id, requestId };
});

exports.decideWithdrawal = onCall(async (request) => {
  requireRole(request, ["admin", "branch_manager"]);

  const { requestId: docId, decision } = request.data || {};
  if (!docId || !["approved", "rejected"].includes(decision)) {
    throw new HttpsError(
      "invalid-argument",
      "requestId and decision ('approved'|'rejected') are required."
    );
  }

  const reqRef = db.collection("WithdrawRequests").doc(docId);

  await db.runTransaction(async (tx) => {
    const reqSnap = await tx.get(reqRef);
    if (!reqSnap.exists) throw new HttpsError("not-found", "Withdrawal request not found.");
    const reqData = reqSnap.data();
    if (reqData.status !== "Pending") {
      throw new HttpsError("failed-precondition", "This request was already decided.");
    }

    if (decision === "approved") {
      const userRef = db.collection("users").doc(reqData.wruserId);
      const userSnap = await tx.get(userRef);
      const balance = (userSnap.exists && userSnap.data().balance) || 0;
      if (reqData.amount > balance) {
        throw new HttpsError("failed-precondition", "User balance is insufficient.");
      }
      tx.update(userRef, { balance: balance - reqData.amount });
    }

    tx.update(reqRef, {
      status: decision === "approved" ? "Approved" : "Rejected",
      processedBy: request.auth.uid,
      processedAt: FieldValue.serverTimestamp(),
    });
  });

  return { ok: true, requestId: docId, decision };
});

// ─────────────────────────────────────────────────────────────────────────
// Delivery confirmation & settlement
//
// Replaces the legacy, broken crediting logic documented in
// URI_COURIER_DATA_STRUCTURE.md Section 6.2/8/19:
//   - Official parcels credited the SENDER's balance with `cod`, guarded
//     by `isCodPaid` (kept here, but now server-enforced via a
//     transaction instead of a trusted client write).
//   - H2H parcels were supposed to credit the RIDER's balance with the
//     delivery charge, but read it from a field ("Rdc") that no writer
//     ever populated, and from a `riderId` field nothing ever set. This
//     function uses the single correct field names (`riderId`,
//     `deliveryCharge`) end to end and a `riderPaid` idempotency guard.
// ─────────────────────────────────────────────────────────────────────────

exports.confirmDeliveryAndSettle = onCall(async (request) => {
  const callerUid = requireSignedIn(request);
  const { parcelId: docId, status, point } = request.data || {};

  const ALLOWED_STATUSES = ["Picked Up", "Received In", "Sent To", "Delivered", "Return To"];
  if (!docId || !ALLOWED_STATUSES.includes(status)) {
    throw new HttpsError(
      "invalid-argument",
      `parcelId is required and status must be one of ${ALLOWED_STATUSES.join(", ")}.`
    );
  }

  const parcelRef = db.collection("Parcels").doc(docId);

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(parcelRef);
    if (!snap.exists) throw new HttpsError("not-found", "Parcel not found.");
    const parcel = snap.data();

    const callerRole = request.auth.token && request.auth.token.role;
    const isStaff = callerRole === "admin" || callerRole === "branch_manager";
    const isAssignedRider = parcel.riderId === callerUid;
    if (!isStaff && !isAssignedRider) {
      throw new HttpsError("permission-denied", "Not authorized to update this parcel.");
    }

    const updates = { status, currentLocation: point || parcel.currentLocation || "" };

    if (status === "Delivered") {
      if (parcel.cod > 0 && parcel.isCodPaid !== true) {
        const senderRef = db.collection("users").doc(parcel.userId);
        const senderSnap = await tx.get(senderRef);
        const senderBalance = (senderSnap.exists && senderSnap.data().balance) || 0;
        tx.update(senderRef, { balance: senderBalance + parcel.cod });
        updates.isCodPaid = true;
      }

      if (parcel.parcelCat === "H2h" && parcel.riderId && parcel.deliveryCharge > 0
          && parcel.riderPaid !== true) {
        const riderRef = db.collection("users").doc(parcel.riderId);
        const riderSnap = await tx.get(riderRef);
        const riderBalance = (riderSnap.exists && riderSnap.data().balance) || 0;
        tx.update(riderRef, { balance: riderBalance + parcel.deliveryCharge });
        updates.riderPaid = true;
      }
    }

    tx.update(parcelRef, updates);

    const historyRef = parcelRef.collection("TrackingHistory").doc();
    tx.set(historyRef, {
      location: point ? `${status} ${point}`.trim() : status,
      timestamp: FieldValue.serverTimestamp(),
      updatedBy: callerUid,
    });
  });

  return { ok: true, parcelId: docId, status };
});

// ─────────────────────────────────────────────────────────────────────────
// Public tracking (redacted) — fixes the High-severity finding that any
// signed-in user could read a parcel's full sender/receiver PII just by
// knowing/scanning its parcelId. firestore.rules now denies that direct
// document read for non-owners/non-staff; this is the replacement path
// for the "track by CN#" feature, returning only status + timeline.
// ─────────────────────────────────────────────────────────────────────────

exports.getParcelTrackingPublic = onCall(async (request) => {
  requireSignedIn(request);

  const { parcelId } = request.data || {};
  if (!parcelId || typeof parcelId !== "string") {
    throw new HttpsError("invalid-argument", "parcelId is required.");
  }

  const query = await db.collection("Parcels")
    .where("parcelId", "==", parcelId)
    .limit(1)
    .get();

  if (query.empty) {
    throw new HttpsError("not-found", "No parcel with this tracking number.");
  }

  const doc = query.docs[0];
  const data = doc.data();

  const historySnap = await doc.ref
    .collection("TrackingHistory")
    .orderBy("timestamp", "desc")
    .get();

  return {
    parcelId: data.parcelId,
    status: data.status,
    parcelCat: data.parcelCat,
    currentLocation: data.currentLocation || null,
    deliveryDistrict: data.deliveryDistrict || null,
    deliveryUpazila: data.deliveryUpazila || null,
    history: historySnap.docs.map((d) => ({
      location: d.data().location,
      timestamp: d.data().timestamp,
    })),
  };
});
