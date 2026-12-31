const { randomInt } = require("node:crypto");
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

function requireMember(request) {
  const uid = requireSignedIn(request);
  const provider = request.auth.token.firebase?.sign_in_provider;
  if (provider === "anonymous") {
    throw new HttpsError("permission-denied", "A registered account is required.");
  }
  return uid;
}

function requireText(data, field, max = 500) {
  const value = data[field];
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new HttpsError("invalid-argument", `${field} is required (max ${max} characters).`);
  }
  return value.trim();
}

function requireAmount(data, field, { min = 0, max = 1000000 } = {}) {
  const value = data[field];
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new HttpsError("invalid-argument", `${field} must be between ${min} and ${max}.`);
  }
  return value;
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
  const uid = requireMember(request);
  const { method, phone } = request.data || {};
  const amount = requireAmount(request.data || {}, "amount", { min: 1 });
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
    if (reqData.wruserId === request.auth.uid) {
      throw new HttpsError("permission-denied", "You cannot decide your own withdrawal.");
    }
    // The legacy app stored negative amounts and debited the wallet up front,
    // so running those through this path would pay the user twice.
    if (!Number.isFinite(reqData.amount) || reqData.amount <= 0) {
      throw new HttpsError(
        "failed-precondition",
        "Legacy or invalid request: settle it manually."
      );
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
// Parcels
// ─────────────────────────────────────────────────────────────────────────

const OFFICIAL_DELIVERY_CHARGE = 100;
const H2H_OPEN_MS = 48 * 60 * 60 * 1000;

exports.createParcel = onCall(async (request) => {
  const uid = requireMember(request);
  const data = request.data || {};
  const { parcelCat } = data;
  if (!["Official", "H2h"].includes(parcelCat)) {
    throw new HttpsError("invalid-argument", "parcelCat must be Official or H2h.");
  }
  const isH2h = parcelCat === "H2h";

  const parcel = {
    parcelCat,
    userId: uid,
    receiverName: requireText(data, "receiverName", 100),
    receiverMobile: requireText(data, "receiverMobile", 20),
    deliveryDistrict: requireText(data, "deliveryDistrict", 100),
    deliveryUpazila: requireText(data, "deliveryUpazila", 100),
    deliveryAddress: requireText(data, "deliveryAddress"),
    parcelType: requireText(data, "parcelType", 100),
    weight: requireAmount(data, "weight", { min: 0.01, max: 1000 }),
    note: typeof data.note === "string" ? data.note.slice(0, 500) : "",
    cod: isH2h ? 0 : requireAmount(data, "cod"),
    deliveryCharge: isH2h ? requireAmount(data, "deliveryCharge") : OFFICIAL_DELIVERY_CHARGE,
    riderId: null,
    status: "Pending",
    isCodPaid: false,
    riderPaid: false,
    timestamp: FieldValue.serverTimestamp(),
  };
  if (isH2h) {
    parcel.pickupDistrict = requireText(data, "pickupDistrict", 100);
    parcel.pickupUpazila = requireText(data, "pickupUpazila", 100);
    parcel.pickupAddress = requireText(data, "pickupAddress");
    parcel.description = typeof data.description === "string" ? data.description.slice(0, 500) : "";
  } else {
    parcel.deliveryType = requireText(data, "deliveryType", 100);
  }

  const ref = db.collection("Parcels").doc();
  await db.runTransaction(async (tx) => {
    const sender = await tx.get(db.collection("users").doc(uid));
    if (!sender.exists) throw new HttpsError("failed-precondition", "Complete your profile first.");

    let parcelId;
    for (let attempt = 0; attempt < 5 && !parcelId; attempt++) {
      const candidate = String(randomInt(100000, 1000000));
      const clash = await tx.get(
        db.collection("Parcels").where("parcelId", "==", candidate).limit(1)
      );
      if (clash.empty) parcelId = candidate;
    }
    if (!parcelId) throw new HttpsError("resource-exhausted", "Could not allocate a parcel ID.");

    parcel.parcelId = parcelId;
    parcel.senderName = sender.data().name || "";
    parcel.senderPhone = sender.data().phone || "";
    tx.set(ref, parcel);
  });

  return { ok: true, id: ref.id, parcelId: parcel.parcelId };
});

// Travelers browse here instead of reading Parcels, which holds contact details.
exports.listOpenH2hParcels = onCall(async (request) => {
  const uid = requireMember(request);
  const { pickupDistrict, deliveryDistrict } = request.data || {};

  let query = db.collection("Parcels")
    .where("parcelCat", "==", "H2h")
    .where("status", "==", "Pending")
    .where("riderId", "==", null)
    .where("timestamp", ">", new Date(Date.now() - H2H_OPEN_MS));
  if (pickupDistrict) query = query.where("pickupDistrict", "==", pickupDistrict);
  if (deliveryDistrict) query = query.where("deliveryDistrict", "==", deliveryDistrict);

  const snap = await query.orderBy("timestamp", "desc").limit(50).get();
  return {
    parcels: snap.docs
      .filter((d) => d.data().userId !== uid)
      .map((d) => {
        const p = d.data();
        return {
          id: d.id,
          parcelId: p.parcelId,
          pickupDistrict: p.pickupDistrict,
          pickupUpazila: p.pickupUpazila,
          deliveryDistrict: p.deliveryDistrict,
          deliveryUpazila: p.deliveryUpazila,
          parcelType: p.parcelType,
          description: p.description,
          weight: p.weight,
          deliveryCharge: p.deliveryCharge,
          createdAt: p.timestamp.toMillis(),
        };
      }),
  };
});

exports.acceptDeliveryRequest = onCall(async (request) => {
  const uid = requireMember(request);
  const docId = requireText(request.data || {}, "parcelDocId", 100);
  const riderId = requireText(request.data || {}, "requesterId", 128);

  const parcelRef = db.collection("Parcels").doc(docId);
  const requestRef = parcelRef.collection("DeliveryRequests").doc(riderId);

  await db.runTransaction(async (tx) => {
    const [parcelSnap, requestSnap, riderSnap] = await tx.getAll(
      parcelRef, requestRef, db.collection("users").doc(riderId)
    );
    if (!parcelSnap.exists || parcelSnap.data().userId !== uid) {
      throw new HttpsError("permission-denied", "Only the sender can accept a request.");
    }
    if (parcelSnap.data().riderId || parcelSnap.data().status !== "Pending") {
      throw new HttpsError("failed-precondition", "This parcel is no longer open.");
    }
    if (!requestSnap.exists || !riderSnap.exists) {
      throw new HttpsError("not-found", "Delivery request not found.");
    }

    const { proposedCharge } = requestSnap.data();
    tx.update(parcelRef, {
      riderId,
      riderName: riderSnap.data().name || "",
      riderMobile: riderSnap.data().phone || "",
      status: "Approved",
      deliveryCharge: proposedCharge ?? parcelSnap.data().deliveryCharge,
    });
    tx.update(requestRef, { status: "accepted" });
  });

  return { ok: true };
});

// Riders can report progress, including delivery, but wallets move only when
// uninvolved staff confirm. Otherwise a sender and rider could invent a COD
// amount and pay themselves.
exports.confirmDeliveryAndSettle = onCall(async (request) => {
  const callerUid = requireMember(request);
  const { parcelDocId: docId, status, point } = request.data || {};

  const ALLOWED_STATUSES = ["Picked Up", "Received In", "Sent To", "Delivered", "Return To"];
  if (!docId || typeof docId !== "string" || !ALLOWED_STATUSES.includes(status)) {
    throw new HttpsError(
      "invalid-argument",
      `parcelDocId is required and status must be one of ${ALLOWED_STATUSES.join(", ")}.`
    );
  }
  const place = typeof point === "string" ? point.trim().slice(0, 100) : "";
  const isStaff = ["admin", "branch_manager"].includes(request.auth.token.role);
  const parcelRef = db.collection("Parcels").doc(docId);

  const settled = await db.runTransaction(async (tx) => {
    const snap = await tx.get(parcelRef);
    if (!snap.exists) throw new HttpsError("not-found", "Parcel not found.");
    const parcel = snap.data();

    const isParty = [parcel.userId, parcel.riderId].includes(callerUid);
    if (!isStaff && parcel.riderId !== callerUid) {
      throw new HttpsError("permission-denied", "Not authorized to update this parcel.");
    }
    if (["Pending", "Canceled"].includes(parcel.status)) {
      throw new HttpsError("failed-precondition", `Parcel is ${parcel.status}.`);
    }
    if (parcel.status === "Delivered" && status !== "Delivered") {
      throw new HttpsError("failed-precondition", "Parcel is already delivered.");
    }

    const updates = { status };
    if (place) updates.currentLocation = place;

    const credits = new Map();
    if (status === "Delivered" && isStaff && !isParty) {
      if (parcel.cod > 0 && parcel.isCodPaid !== true) {
        credits.set(parcel.userId, parcel.cod);
        updates.isCodPaid = true;
      }
      if (parcel.parcelCat === "H2h" && parcel.riderId && parcel.deliveryCharge > 0
          && parcel.riderPaid !== true) {
        credits.set(parcel.riderId, (credits.get(parcel.riderId) || 0) + parcel.deliveryCharge);
        updates.riderPaid = true;
      }
    }

    for (const [userId, amount] of credits) {
      tx.update(db.collection("users").doc(userId), { balance: FieldValue.increment(amount) });
    }
    tx.update(parcelRef, updates);
    if (parcel.status !== "Delivered") {
      tx.set(parcelRef.collection("TrackingHistory").doc(), {
        location: `${status} ${place}`.trim(),
        timestamp: FieldValue.serverTimestamp(),
        updatedBy: callerUid,
      });
    }
    return credits.size > 0;
  });

  return { ok: true, status, settled };
});

// Open to anonymous sessions and parcel IDs are only six digits, so assume
// anyone can enumerate this: return nothing that identifies a person.
exports.getParcelTrackingPublic = onCall(async (request) => {
  requireSignedIn(request);
  const parcelId = requireText(request.data || {}, "parcelId", 20);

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
    .limit(100)
    .get();

  return {
    parcelId: data.parcelId,
    status: data.status,
    currentLocation: data.currentLocation || null,
    deliveryDistrict: data.deliveryDistrict || null,
    history: historySnap.docs.map((d) => {
      const { location = "", timestamp } = d.data();
      return {
        // Legacy entries read "Rider Assigned: <name> (<phone>)".
        location: location.startsWith("Rider Assigned") ? "Rider Assigned" : location,
        at: timestamp ? timestamp.toMillis() : null,
      };
    }),
  };
});
