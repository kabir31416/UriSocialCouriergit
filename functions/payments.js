const { FieldValue, Timestamp } = require("firebase-admin/firestore");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { db, users, parcels, refuse, requireMember, requireRole, requireText, requireId, requireMobile, requireAmount } = require("./lib");
const { payments, moneySettings, METHODS, ratesFor, moveMoney, heldBack, isPaid } = require("./money");
const { notify } = require("./notify");

const taka = (amount) => `৳${amount.toLocaleString("en-IN")}`;
const tellRider = (p) => notify(p.riderId, {
  title: "পার্সেলটি এখন নিতে পারেন", body: `প্রেরক পার্সেল ${p.parcelId}-এর টাকা দিয়েছেন। পৌঁছে দিলে আপনি ${taka(p.payment.riderGets)} পাবেন।`,
  data: { path: `/job/${p.parcelId}` }, tag: `pay-${p.parcelId}`,
});
const tellSender = (p, title, body) => notify(p.userId, { title, body, data: { path: `/parcel/${p.parcelId}` }, tag: `pay-${p.parcelId}` });

/**
 * The sender pays the agreed charge: from the wallet at once, or by sending it
 * to URI with bKash, Nagad or Rocket and giving the transaction ID, which staff check.
 */
exports.payForParcel = onCall(async (request) => {
  const uid = requireMember(request);
  const parcelRef = parcels.doc(requireId(request.data, "parcelDocId"));
  const { method } = request.data;
  const byWallet = method === "wallet";
  if (!byWallet && !METHODS.includes(method)) throw new HttpsError("invalid-argument", "Unsupported method.");
  const transactionId = byWallet ? null : requireText(request.data, "transactionId", 40).toUpperCase();
  if (!byWallet && !/^[A-Z0-9]{6,40}$/.test(transactionId)) throw new HttpsError("invalid-argument", "transactionId is not valid.");

  const paid = await db.runTransaction(async (tx) => {
    const ref = byWallet ? null : payments.doc(`${method}_${transactionId}`);
    const [parcel, user, old] = await tx.getAll(parcelRef, users.doc(uid), ...(ref ? [ref] : []));
    const p = parcel.data();
    if (!p || p.userId !== uid) throw new HttpsError("permission-denied", "Only the sender can do this.");
    if (p.status !== "Approved" || p.payment?.status !== "due") throw refuse("failed-precondition", "changed", "Nothing to pay now.");

    const { problem: _problem, ...payment } = p.payment;
    if (byWallet) {
      const held = await heldBack(tx, uid);
      if (p.payment.amount > (user.data()?.balance || 0) - held) throw refuse("failed-precondition", "balance", "The wallet does not hold this much.");
      moveMoney(tx, uid, -p.payment.amount, "parcel", p.parcelId);
      tx.update(parcelRef, { payment: { ...payment, status: "paid", method, paidAt: Timestamp.now() } });
      return p;
    }
    const { numbers } = await ratesFor(tx);
    if (!numbers[method]) throw new HttpsError("failed-precondition", `URI takes no ${method} payments.`);
    // One transfer pays once. Only its own sender may send in a refused one again.
    if (old.exists && !(old.data().status === "rejected" && old.data().userId === uid)) throw refuse("already-exists", "used", "This transaction ID was already used.");
    tx.set(ref, {
      parcelDocId: parcelRef.id, parcelId: p.parcelId, userId: uid, senderName: p.senderName || "", senderPhone: p.senderPhone || "",
      amount: p.payment.amount, method, transactionId, to: numbers[method], status: "sent", at: FieldValue.serverTimestamp(),
    });
    tx.update(parcelRef, { payment: { ...payment, status: "sent", method, transactionId, id: ref.id } });
    return null;
  });
  if (paid) await tellRider(paid);
  return { ok: true, paid: !!paid };
});

/**
 * An admin looked for the transfer in URI's own account. What arrived goes to the
 * sender's wallet, and the charge is taken from there. So money that came too late,
 * or too little of it, is never lost.
 */
exports.checkPayment = onCall(async (request) => {
  const uid = requireRole(request, ["admin"]);
  const ref = payments.doc(requireId(request.data, "paymentId"));
  const received = requireAmount(request.data, "received", { min: 0 });
  const { p, result } = await db.runTransaction(async (tx) => {
    const payment = await tx.get(ref);
    const pay = payment.data();
    if (pay?.status !== "sent") throw refuse("failed-precondition", "decided", "Already checked.");
    if (pay.userId === uid) throw new HttpsError("permission-denied", "You cannot check your own payment.");
    const parcelRef = parcels.doc(pay.parcelDocId);
    const [parcel, user] = await tx.getAll(parcelRef, users.doc(pay.userId));
    const held = await heldBack(tx, pay.userId);
    const p = parcel.data();
    const waiting = p?.status === "Approved" && p.payment?.status === "sent" && p.payment.id === ref.id;

    tx.update(ref, { status: received ? "received" : "rejected", received, checkedBy: uid, checkedAt: FieldValue.serverTimestamp() });
    moveMoney(tx, pay.userId, received, "payment", pay.parcelId);
    if (!waiting) return { p, result: received ? "wallet" : "closed" };
    const { id: _id, transactionId: _trx, method: _method, ...rest } = p.payment;
    // The full charge was sent for this parcel. Less than that may be made up from what the wallet has free.
    if (received && (received >= p.payment.amount || (user.data()?.balance || 0) + received - held >= p.payment.amount)) {
      moveMoney(tx, pay.userId, -p.payment.amount, "parcel", pay.parcelId);
      tx.update(parcelRef, { payment: { ...p.payment, status: "paid", paidAt: Timestamp.now() } });
      return { p, result: "paid" };
    }
    tx.update(parcelRef, { payment: { ...rest, status: "due", problem: received ? "short" : "missing" } });
    return { p, result: received ? "short" : "missing" };
  });
  if (result === "paid") {
    await Promise.all([tellRider(p), tellSender(p, "টাকা পেয়েছি", `পার্সেল ${p.parcelId}-এর টাকা বুঝে পেয়েছি। যাত্রী এখন পার্সেল নিতে পারবেন।`)]);
  } else if (result === "missing") {
    await tellSender(p, "টাকা মেলেনি", `পার্সেল ${p.parcelId}-এর লেনদেন নম্বরে কোনো টাকা পাওয়া যায়নি। নম্বরটি আবার দেখে দিন।`);
  } else if (result === "short") {
    await tellSender(p, "টাকা কম এসেছে", `${taka(received)} পেয়েছি, সেটি আপনার ওয়ালেটে আছে। বাকি টাকা পাঠালে পার্সেল ${p.parcelId} এগোবে।`);
  }
  return { ok: true, result };
});

/** A parcel came back after it was paid for. An admin decides what the rider gets for the way. The rest returns to the sender. */
exports.settleReturn = onCall(async (request) => {
  const uid = requireRole(request, ["admin"]);
  const ref = parcels.doc(requireId(request.data, "parcelDocId"));
  const riderShare = requireAmount(request.data, "riderShare");
  const p = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const p = snap.data();
    if (p?.status !== "Returned" || !isPaid(p)) throw refuse("failed-precondition", "decided", "Nothing to settle.");
    if ([p.userId, p.riderId].includes(uid)) throw new HttpsError("permission-denied", "You are part of this parcel.");
    if (riderShare > (p.riderId ? p.payment.amount : 0)) throw new HttpsError("invalid-argument", "riderShare is too high.");
    if (riderShare) moveMoney(tx, p.riderId, riderShare, "earning", p.parcelId);
    moveMoney(tx, p.userId, p.payment.amount - riderShare, "refund", p.parcelId);
    tx.update(ref, { payment: { ...p.payment, status: "settled", riderGets: riderShare, commission: 0, settledBy: uid }, riderPaid: riderShare > 0, forStaff: false });
    return p;
  });
  await tellSender(p, "ফেরত পার্সেলের হিসাব", `পার্সেল ${p.parcelId}-এর ${taka(p.payment.amount - riderShare)} আপনার ওয়ালেটে ফেরত এসেছে।`);
  return { ok: true };
});

/** Where senders pay, and what URI keeps. Parcels already agreed keep their shares. */
exports.saveMoneySettings = onCall(async (request) => {
  const uid = requireRole(request, ["admin"]);
  const numbers = {};
  for (const method of METHODS) if (request.data?.numbers?.[method]) numbers[method] = requireMobile(request.data.numbers, method);
  await moneySettings.set({
    numbers, commission: requireAmount(request.data, "commission", { max: 50 }), codCharge: requireAmount(request.data, "codCharge", { max: 10 }),
    changedBy: uid, changedAt: FieldValue.serverTimestamp(),
  });
  return { ok: true };
});
