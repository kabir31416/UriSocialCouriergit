const { FieldValue } = require("firebase-admin/firestore");
const { db, users } = require("./lib");

const payments = db.collection("Payments");
const withdrawals = db.collection("WithdrawRequests");
const walletLog = db.collection("WalletLog");
const moneySettings = db.collection("Settings").doc("money");
const METHODS = ["bKash", "Nagad", "Rocket"];

/** What URI keeps, in percent, and where senders pay. Admins change it in the portal. The app and the portal start from the same rates. */
async function ratesFor(tx) {
  const saved = (await tx.get(moneySettings)).data() || {};
  return { commission: 10, codCharge: 1, numbers: {}, ...saved };
}

/** Every change of a wallet goes through here, so that the log adds up to the balance. */
function moveMoney(tx, userId, amount, kind, parcelId = null) {
  if (!amount) return;
  tx.update(users.doc(userId), { balance: FieldValue.increment(amount) });
  tx.create(walletLog.doc(), { userId, amount, kind, parcelId, at: FieldValue.serverTimestamp() });
}

/** Waiting withdrawals are promised already, so the money in them cannot be used again. */
async function heldBack(tx, userId) {
  const waiting = await tx.get(withdrawals.where("wruserId", "==", userId).where("status", "==", "Pending"));
  return waiting.docs.reduce((sum, d) => sum + Math.max(0, d.data().amount), 0);
}

/** A sender pays a hand to hand parcel in full before the rider collects it. The shares are fixed when they agree. */
function paymentFor(charge, { commission }) {
  const kept = Math.round((charge * commission) / 100);
  return { status: "due", amount: charge, commission: kept, riderGets: charge - kept };
}

const isPaid = (p) => p.payment?.status === "paid";

/** The parcel does not go ahead: a paid charge returns to the sender's wallet. Resolves to what the parcel keeps about it. */
function refund(tx, p) {
  if (isPaid(p)) moveMoney(tx, p.userId, p.payment.amount, "refund", p.parcelId);
  return null;
}

module.exports = { payments, withdrawals, moneySettings, METHODS, ratesFor, moveMoney, heldBack, paymentFor, isPaid, refund };
