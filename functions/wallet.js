const { randomInt } = require("node:crypto");
const { FieldValue } = require("firebase-admin/firestore");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { db, users, refuse, requireMember, requireRole, requireId, requireText, requireMobile, requireAmount } = require("./lib");

const requests = db.collection("WithdrawRequests");

// The wallet moves only when staff decide: approval debits it, rejection leaves
// it alone. Until then the amount is held back from further requests.
exports.requestWithdrawal = onCall(async (request) => {
  const uid = requireMember(request);
  const amount = requireAmount(request.data, "amount", { min: 1 });
  const phone = requireMobile(request.data, "phone");
  const { method } = request.data;
  if (!["bKash", "Nagad", "Rocket"].includes(method)) {
    throw new HttpsError("invalid-argument", "Unsupported payout method.");
  }

  const ref = requests.doc();
  const requestId = `WR${randomInt(100000, 1000000)}`;
  await db.runTransaction(async (tx) => {
    const [user, pending] = await Promise.all([
      tx.get(users.doc(uid)),
      tx.get(requests.where("wruserId", "==", uid).where("status", "==", "Pending")),
    ]);
    const held = pending.docs.reduce((sum, d) => sum + Math.max(0, d.data().amount), 0);
    if (amount + held > (user.data()?.balance || 0)) {
      throw refuse("failed-precondition", "balance", "Amount exceeds available balance.");
    }
    tx.create(ref, {
      requestId, wruserId: uid, method, phone, amount, status: "Pending", timestamp: FieldValue.serverTimestamp(),
    });
  });
  return { ok: true, id: ref.id, requestId };
});

exports.decideWithdrawal = onCall(async (request) => {
  const uid = requireRole(request, ["admin"]);
  const docId = requireId(request.data, "requestId");
  const { decision } = request.data;
  if (!["approved", "rejected"].includes(decision)) {
    throw new HttpsError("invalid-argument", "decision must be 'approved' or 'rejected'.");
  }

  const reqRef = requests.doc(docId);
  await db.runTransaction(async (tx) => {
    const reqSnap = await tx.get(reqRef);
    if (!reqSnap.exists) throw new HttpsError("not-found", "Withdrawal request not found.");
    const reqData = reqSnap.data();
    if (reqData.status !== "Pending") {
      throw new HttpsError("failed-precondition", "This request was already decided.");
    }
    if (reqData.wruserId === uid) {
      throw new HttpsError("permission-denied", "You cannot decide your own withdrawal.");
    }
    // The legacy app stored negative amounts and debited the wallet up front,
    // so running those through this path would pay the user twice.
    if (!Number.isFinite(reqData.amount) || reqData.amount <= 0) {
      throw new HttpsError("failed-precondition", "Legacy or invalid request: settle it manually.");
    }

    if (decision === "approved") {
      const userRef = users.doc(reqData.wruserId);
      const balance = (await tx.get(userRef)).data()?.balance || 0;
      if (reqData.amount > balance) {
        throw new HttpsError("failed-precondition", "User balance is insufficient.");
      }
      tx.update(userRef, { balance: balance - reqData.amount });
    }
    tx.update(reqRef, {
      status: decision === "approved" ? "Approved" : "Rejected",
      processedBy: uid,
      processedAt: FieldValue.serverTimestamp(),
      // Approval only takes the amount from the wallet. Someone still has to send it.
      ...(decision === "approved" && { paid: false }),
    });
  });
  return { ok: true, requestId: docId, decision };
});

/** Staff sent the money by hand and note the transaction ID of bKash, Nagad or Rocket. */
exports.markWithdrawalPaid = onCall(async (request) => {
  const uid = requireRole(request, ["admin"]);
  const ref = requests.doc(requireId(request.data, "requestId"));
  const transactionId = requireText(request.data, "transactionId", 40).toUpperCase();
  if (!/^[A-Z0-9]{6,40}$/.test(transactionId)) throw new HttpsError("invalid-argument", "transactionId is not valid.");
  await db.runTransaction(async (tx) => {
    const [request_, same] = await Promise.all([tx.get(ref), tx.get(requests.where("transactionId", "==", transactionId).limit(1))]);
    const r = request_.data();
    if (r?.status !== "Approved" || r.paid !== false) throw refuse("failed-precondition", "decided", "This request is not waiting to be paid.");
    if (r.wruserId === uid) throw new HttpsError("permission-denied", "You cannot settle your own withdrawal.");
    if (!same.empty) throw refuse("already-exists", "used", "This transaction ID belongs to another request.");
    tx.update(ref, { paid: true, transactionId, paidBy: uid, paidAt: FieldValue.serverTimestamp() });
  });
  return { ok: true };
});
