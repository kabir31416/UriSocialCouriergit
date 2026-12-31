const { test, before, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  initializeTestEnvironment, assertFails, assertSucceeds,
} = require("@firebase/rules-unit-testing");
const {
  doc, collection, getDoc, getDocs, setDoc, updateDoc, query, where, limit, serverTimestamp,
} = require("firebase/firestore");

process.env.GCLOUD_PROJECT = "demo-uri";
const fns = require("../index.js");
const adminDb = require("firebase-admin/firestore").getFirestore();

let env;
const token = (role, provider = "password") => ({
  ...(role && { role }), firebase: { sign_in_provider: provider },
});
const as = (uid, role, provider) => env.authenticatedContext(uid, token(role, provider)).firestore();
const call = (name, uid, data, role, provider) =>
  fns[name].run({ auth: { uid, token: token(role, provider) }, data });
const denied = (promise, code) => assert.rejects(promise, (e) => e.code === code);
const balance = async (uid) => (await adminDb.doc(`users/${uid}`).get()).data().balance;

const h2h = {
  parcelCat: "H2h", receiverName: "R", receiverMobile: "01700000000",
  deliveryDistrict: "Rajshahi", deliveryUpazila: "Boalia", deliveryAddress: "secret addr",
  pickupDistrict: "Dhaka", pickupUpazila: "Savar", pickupAddress: "pickup addr",
  parcelType: "Medicine", weight: 1, deliveryCharge: 200,
};
const official = { ...h2h, parcelCat: "Official", deliveryType: "Home", cod: 500 };

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-uri",
    firestore: { rules: fs.readFileSync(path.join(__dirname, "../../firestore.rules"), "utf8") },
  });
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  for (const uid of ["sender", "rider", "other", "staff"]) {
    await adminDb.doc(`users/${uid}`).set({ name: uid, phone: `phone-${uid}`, balance: 0, status: "active" });
  }
});

async function acceptedH2h() {
  const { id } = await call("createParcel", "sender", h2h);
  await assertSucceeds(setDoc(doc(as("rider"), `Parcels/${id}/DeliveryRequests/rider`), {
    requesterId: "rider", status: "pending", timestamp: serverTimestamp(), proposedCharge: 250,
  }));
  await call("acceptDeliveryRequest", "sender", { parcelDocId: id, requesterId: "rider" });
  return id;
}

test("strangers and anonymous visitors cannot read or list parcels", async () => {
  const { id } = await call("createParcel", "sender", h2h);
  for (const db of [as("other"), as("anon", null, "anonymous")]) {
    await assertFails(getDoc(doc(db, `Parcels/${id}`)));
    await assertFails(getDocs(query(collection(db, "Parcels"), limit(50))));
    await assertFails(getDocs(query(collection(db, "Parcels"), where("parcelCat", "==", "H2h"), limit(5))));
  }
  await assertSucceeds(getDocs(query(collection(as("sender"), "Parcels"), where("userId", "==", "sender"))));
  await assertSucceeds(getDocs(query(collection(as("staff", "branch_manager"), "Parcels"), limit(50))));
});

test("marketplace and public tracking expose no contact details", async () => {
  const { id, parcelId } = await call("createParcel", "sender", h2h);
  await adminDb.collection(`Parcels/${id}/TrackingHistory`).add({
    location: "Rider Assigned: Karim (01711111111)", timestamp: new Date(),
  });
  const market = await call("listOpenH2hParcels", "rider", { pickupDistrict: "Dhaka", deliveryDistrict: "Rajshahi" });
  assert.equal(market.parcels.length, 1);
  const tracking = await call("getParcelTrackingPublic", "anon", { parcelId }, null, "anonymous");
  assert.equal(tracking.history.length, 1);
  assert.doesNotMatch(JSON.stringify([market, tracking]), /017|addr|phone-|Karim/);
  await denied(call("listOpenH2hParcels", "anon", {}, null, "anonymous"), "permission-denied");
});

test("clients cannot create parcels or touch rider and money fields", async () => {
  await assertFails(setDoc(doc(as("sender"), "Parcels/x"), { ...official, userId: "sender", status: "Pending" }));
  const { id } = await call("createParcel", "sender", official);
  for (const patch of [{ riderId: "sender" }, { cod: 1e6 }, { status: "Delivered" }, { riderPaid: true }]) {
    await assertFails(updateDoc(doc(as("sender"), `Parcels/${id}`), patch));
  }
  await assertFails(updateDoc(doc(as("other"), `Parcels/${id}`), { riderId: "other" }));
  await assertSucceeds(updateDoc(doc(as("sender"), `Parcels/${id}`), { note: "fragile" }));
});

test("users cannot change their own balance, role or status", async () => {
  for (const patch of [{ balance: 999 }, { role: "admin" }, { status: "active2" }, { isAdmin: true }]) {
    await assertFails(updateDoc(doc(as("sender"), "users/sender"), patch));
  }
  await assertFails(updateDoc(doc(as("staff", "admin"), "users/sender"), { balance: 999 }));
  await assertFails(getDoc(doc(as("other"), "users/sender")));
});

test("a rider can deliver but only uninvolved staff settle, exactly once", async () => {
  const id = await acceptedH2h();
  const deliver = { parcelDocId: id, status: "Delivered" };
  await denied(call("confirmDeliveryAndSettle", "other", deliver), "permission-denied");
  assert.equal((await call("confirmDeliveryAndSettle", "rider", deliver)).settled, false);
  assert.equal((await call("confirmDeliveryAndSettle", "rider", deliver, "branch_manager")).settled, false);
  assert.equal(await balance("rider"), 0);
  assert.equal((await call("confirmDeliveryAndSettle", "staff", deliver, "admin")).settled, true);
  assert.equal((await call("confirmDeliveryAndSettle", "staff", deliver, "admin")).settled, false);
  assert.equal(await balance("rider"), 250);
});

test("official COD goes to the sender once, after approval", async () => {
  const { id } = await call("createParcel", "sender", official);
  const deliver = { parcelDocId: id, status: "Delivered" };
  await denied(call("confirmDeliveryAndSettle", "staff", deliver, "admin"), "failed-precondition");
  await assertSucceeds(updateDoc(doc(as("staff", "admin"), `Parcels/${id}`), { status: "Approved" }));
  await call("confirmDeliveryAndSettle", "staff", deliver, "admin");
  await call("confirmDeliveryAndSettle", "staff", deliver, "admin");
  assert.equal(await balance("sender"), 500);
});

test("withdrawals: no direct writes, no negative amounts, debit once on approval", async () => {
  await adminDb.doc("users/sender").update({ balance: 300 });
  await assertFails(setDoc(doc(as("sender"), "WithdrawRequests/x"), { wruserId: "sender", amount: -500, status: "Pending" }));
  await denied(call("requestWithdrawal", "sender", { amount: -5, method: "bKash", phone: "1" }), "invalid-argument");

  await adminDb.doc("WithdrawRequests/legacy").set({ wruserId: "sender", amount: -100, status: "Pending" });
  await denied(call("decideWithdrawal", "staff", { requestId: "legacy", decision: "approved" }, "admin"), "failed-precondition");

  const { id } = await call("requestWithdrawal", "sender", { amount: 100, method: "bKash", phone: "1" });
  await assertFails(getDocs(query(collection(as("other"), "WithdrawRequests"), limit(5))));
  await denied(call("decideWithdrawal", "sender", { requestId: id, decision: "approved" }, "admin"), "permission-denied");
  await call("decideWithdrawal", "staff", { requestId: id, decision: "approved" }, "admin");
  await denied(call("decideWithdrawal", "staff", { requestId: id, decision: "approved" }, "admin"), "failed-precondition");
  assert.equal(await balance("sender"), 200);
});

test("chats are limited to participants, and blocks are enforced", async () => {
  const msg = { senderId: "sender", receiverId: "rider", message: "hi" };
  await assertSucceeds(setDoc(doc(as("sender"), "Chats/c"), { user1: "sender", user2: "rider" }));
  await assertSucceeds(setDoc(doc(as("sender"), "Chats/c/Messages/1"), msg));
  await assertFails(getDocs(query(collection(as("other"), "Chats"), limit(5))));
  await assertFails(getDocs(collection(as("other"), "Chats/c/Messages")));
  await assertFails(setDoc(doc(as("other"), "Chats/c/Messages/2"), { ...msg, senderId: "other" }));
  await assertSucceeds(setDoc(doc(as("rider"), "Blocked/rider/users/sender"), { blocked: true }));
  await assertFails(setDoc(doc(as("sender"), "Chats/c/Messages/3"), msg));
});
