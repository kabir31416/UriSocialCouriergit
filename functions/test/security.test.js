const { test, before, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  initializeTestEnvironment, assertFails, assertSucceeds,
} = require("@firebase/rules-unit-testing");
const {
  doc, collection, deleteDoc, getDoc, getDocs, increment, setDoc, updateDoc, query, where, limit, serverTimestamp, writeBatch,
} = require("firebase/firestore");

process.env.GCLOUD_PROJECT = "demo-uri";
process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: "demo-uri", storageBucket: "demo-uri.appspot.com" });
process.env.WEB_API_KEY = "demo";
const fns = require("../index.js");
const adminDb = require("firebase-admin/firestore").getFirestore();
const adminAuth = require("firebase-admin/auth").getAuth();
const bucket = require("firebase-admin/storage").getStorage().bucket();

let env;
const token = (role, provider = "password") => ({
  ...(role && { role }), firebase: { sign_in_provider: provider },
});
const as = (uid, role, provider) => env.authenticatedContext(uid, token(role, provider)).firestore();
const call = (name, uid, data, role, provider) =>
  fns[name].run({ auth: uid ? { uid, token: token(role, provider) } : undefined, data });
const denied = (promise, code, reason) =>
  assert.rejects(promise, (e) => e.code === code && (!reason || e.details?.reason === reason));
const read = async (at) => (await adminDb.doc(at).get()).data();
const balance = async (uid) => (await read(`users/${uid}`)).balance;
const deliveryCode = async (id) => (await read(`DeliveryCodes/${id}`)).code;

const h2h = {
  parcelCat: "H2h", receiverName: "R", receiverMobile: "01700000000",
  deliveryDistrict: "Rajshahi", deliveryUpazila: "Boalia", deliveryAddress: "secret addr",
  pickupDistrict: "Dhaka", pickupUpazila: "Savar", pickupAddress: "pickup addr",
  parcelType: "Medicine", weight: 1, deliveryCharge: 200, parcelValue: 900,
};
const official = { ...h2h, parcelCat: "Official", deliveryType: "Home Delivery", cod: 500 };
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]).toString("base64");
const trip = {
  startDistrict: "Dhaka", startUpazila: "Savar", startAddress: "Bus stand",
  endDistrict: "Rajshahi", endUpazila: "Boalia", endAddress: "Station", maxWeight: 5,
};

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-uri",
    firestore: { rules: fs.readFileSync(path.join(__dirname, "../../firestore.rules"), "utf8") },
    storage: { rules: fs.readFileSync(path.join(__dirname, "../../storage.rules"), "utf8") },
  });
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  const { users } = await adminAuth.listUsers();
  if (users.length) await adminAuth.deleteUsers(users.map((u) => u.uid));
  let n = 0;
  for (const uid of ["sender", "rider", "other", "staff"]) {
    await adminDb.doc(`users/${uid}`).set({
      userId: "UR100000", name: `${uid} Surname`, phone: `0171111110${n++}`, nid: `nid-${uid}`, dob: "01-01-1990", balance: 0, status: "active",
    });
  }
  await adminDb.doc("Kyc/rider").set({ status: "approved" });
});

async function acceptedH2h() {
  const { id } = await call("createParcel", "sender", h2h);
  await call("sendOffer", "rider", { parcelDocId: id, charge: 250 });
  await call("acceptDeliveryRequest", "sender", { parcelDocId: id, requesterId: "rider", charge: 250 });
  return id;
}

// ── Accounts ─────────────────────────────────────────────────────────────

const person = { name: "Rumana Islam", phone: "01712345678", email: "Rumana@Example.com", password: "abc 123", nid: "1234567890", dob: "12-05-1998" };

test("sign up makes one account for each email, phone and NID", async () => {
  await call("register", null, person);
  const user = (await adminAuth.getUserByEmail("rumana@example.com")).uid;
  const profile = await read(`users/${user}`);
  assert.equal(profile.balance, 0);
  assert.equal(profile.password, undefined);
  assert.match(profile.userId, /^UR\d{6}$/);

  const again = { name: "X", phone: "01812345678", email: "x@example.com", password: "abcdef", nid: "9999999999", dob: "01-01-1990" };
  await denied(call("register", null, { ...again, email: person.email }), "already-exists", "email");
  await denied(call("register", null, { ...again, phone: person.phone }), "already-exists", "phone");
  await denied(call("register", null, { ...again, nid: person.nid }), "already-exists", "nid");
  await denied(call("register", null, { ...again, password: "12345" }), "invalid-argument");
  // A refused sign up leaves no login behind, so the email can be used again.
  await call("register", null, again);
  await assertFails(setDoc(doc(as("newcomer"), "users/newcomer"), { name: "X", balance: 0, status: "pending" }));
});

test("a phone number gives its email only with the right password", async () => {
  await call("register", null, person);
  assert.deepEqual(await call("emailForPhone", null, { phone: person.phone, password: person.password }), { email: "rumana@example.com" });
  await denied(call("emailForPhone", null, { phone: person.phone, password: "wrong" }), "unauthenticated", "login");
  await denied(call("emailForPhone", null, { phone: "01900000000", password: "wrong" }), "unauthenticated", "login");
});

test("users cannot change their own balance, role, status or checked details", async () => {
  for (const patch of [{ balance: 999 }, { role: "admin" }, { status: "active2" }, { name: "X" }, { nid: "1" }, { dob: "1" }]) {
    await assertFails(updateDoc(doc(as("sender"), "users/sender"), patch));
  }
  await assertSucceeds(updateDoc(doc(as("sender"), "users/sender"), { fcmToken: "t" }));
  await assertFails(updateDoc(doc(as("staff", "admin"), "users/sender"), { balance: 999 }));
  await assertFails(getDoc(doc(as("other"), "users/sender")));
});

test("only admins give roles, and apps cannot make the first admin", async () => {
  await call("register", null, person);
  const { uid } = await adminAuth.getUserByEmail(person.email);
  await assertFails(setDoc(doc(as(uid), `Admins/${uid}`), {}));
  await assertFails(setDoc(doc(as("staff", "admin"), `Admins/${uid}`), {}));
  await denied(call("setUserRole", uid, { targetUid: uid, role: "admin" }), "permission-denied");
  await fns.grantFirstAdmin.run({ params: { uid } });
  assert.equal((await adminAuth.getUser(uid)).customClaims.role, "admin");
  assert.equal((await read(`users/${uid}`)).role, "admin");
  await call("setUserRole", "staff", { targetUid: uid, role: null }, "admin");
  assert.equal((await adminAuth.getUser(uid)).customClaims.role, undefined);
});

// ── Identity ─────────────────────────────────────────────────────────────

test("the identity check: server's code, private photos, no self-approval", async () => {
  const form = { front: jpeg, back: jpeg, selfie: jpeg, guarantor: { name: "G", phone: "01755555555" } };
  await denied(call("submitKyc", "other", form), "failed-precondition");
  const { code } = await call("startKyc", "other");
  assert.equal((await call("startKyc", "other")).code, code);
  await denied(call("submitKyc", "other", { ...form, selfie: Buffer.from("<html>").toString("base64") }), "invalid-argument");
  await denied(call("submitKyc", "other", { ...form, guarantor: { name: "G", phone: "01711111102" } }), "invalid-argument");
  await call("submitKyc", "other", { ...form, code: "0000" });
  const sent = await read("Kyc/other");
  assert.deepEqual([sent.status, sent.code, sent.person.nid], ["pending", code, "nid-other"]);
  await denied(call("submitKyc", "other", form), "failed-precondition");
  await denied(call("startKyc", "other"), "failed-precondition");

  await assertFails(updateDoc(doc(as("other"), "Kyc/other"), { status: "approved" }));
  await assertFails(getDoc(doc(as("rider"), "Kyc/other")));
  await assertFails(env.authenticatedContext("other", token()).storage().ref(`${sent.folder}/front.jpg`).getMetadata());
  await assertFails(env.authenticatedContext("staff", token("admin")).storage().ref(`${sent.folder}/front.jpg`).getMetadata());

  await denied(call("kycPhotos", "rider", { targetUid: "other" }), "permission-denied");
  await denied(call("reviewKyc", "rider", { targetUid: "other" }), "permission-denied");
  await denied(call("reviewKyc", "other", { targetUid: "other" }, "admin"), "permission-denied");
  const photos = await call("kycPhotos", "staff", { targetUid: "other" }, "branch_manager");
  assert.equal(photos.selfie, `data:image/jpeg;base64,${jpeg}`);
  const views = await adminDb.collection("KycViews").get();
  assert.deepEqual(views.docs.map((d) => [d.data().staffId, d.data().personId]), [["staff", "other"]]);

  // Rejected, sent again: the first photos are deleted.
  await call("reviewKyc", "staff", { targetUid: "other", reason: "photo" }, "branch_manager");
  await denied(call("reviewKyc", "staff", { targetUid: "other" }, "branch_manager"), "failed-precondition", "decided");
  await call("startKyc", "other");
  await call("submitKyc", "other", form);
  const [files] = await bucket.getFiles({ prefix: "kyc/other/" });
  assert.equal(files.length, 3);
  assert.ok(files.every((f) => !f.name.startsWith(sent.folder)));
  await call("reviewKyc", "staff", { targetUid: "other" }, "branch_manager");
  assert.equal((await read("Kyc/other")).status, "approved");
});

test("without an approved identity nobody can offer, post a trip or write to a sender", async () => {
  const { id } = await call("createParcel", "sender", h2h);
  const at = Date.now() + 3600000;
  for (const status of [undefined, "pending", "rejected"]) {
    if (status) await adminDb.doc("Kyc/other").set({ status });
    await denied(call("sendOffer", "other", { parcelDocId: id, charge: 100 }), "failed-precondition", "kyc");
    await denied(call("addRoute", "other", { ...trip, at }), "failed-precondition", "kyc");
    await denied(call("openChat", "other", { parcelDocId: id }), "failed-precondition", "kyc");
  }
  await assertFails(updateDoc(doc(as("other"), `Parcels/${id}`), { "offers.other": { charge: 1, status: "pending" } }));
  await assertFails(setDoc(doc(as("rider"), "Routes/x"), { userId: "rider" }));

  await denied(call("addRoute", "rider", { ...trip, at: Date.now() - 1000 }), "invalid-argument");
  const route = await call("addRoute", "rider", { ...trip, at });
  const seen = await assertSucceeds(getDoc(doc(as("other"), `Routes/${route.id}`)));
  assert.doesNotMatch(JSON.stringify(seen.data()), /Surname|0171/);
  await assertFails(deleteDoc(doc(as("other"), `Routes/${route.id}`)));
  await assertSucceeds(deleteDoc(doc(as("rider"), `Routes/${route.id}`)));
});

// ── Parcels ──────────────────────────────────────────────────────────────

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
  await adminDb.doc(`Parcels/${id}`).update({ history: [{ location: "Rider Assigned: Karim (01711111111)", at: new Date() }] });
  const market = await call("listOpenH2hParcels", "rider", { pickupDistrict: "Dhaka", deliveryDistrict: "Rajshahi" });
  assert.equal(market.parcels.length, 1);
  const tracking = await call("getParcelTrackingPublic", "anon", { parcelId }, null, "anonymous");
  assert.equal(tracking.history.length, 1);
  assert.doesNotMatch(JSON.stringify([market, tracking]), /017|addr|Surname|Karim/);
  await denied(call("listOpenH2hParcels", "anon", {}, null, "anonymous"), "permission-denied");
});

test("apps cannot write parcels, and only the right people edit the receiver", async () => {
  await assertFails(setDoc(doc(as("sender"), "Parcels/x"), { ...official, userId: "sender", status: "Pending" }));
  const { id } = await call("createParcel", "sender", official);
  for (const patch of [{ riderId: "sender" }, { cod: 1e6 }, { status: "Delivered" }, { riderPaid: true }, { note: "x" }]) {
    await assertFails(updateDoc(doc(as("sender"), `Parcels/${id}`), patch));
    await assertFails(updateDoc(doc(as("staff", "admin"), `Parcels/${id}`), patch));
  }
  const receiver = { parcelDocId: id, receiverName: "New", receiverMobile: "01799999999", deliveryAddress: "Road 2" };
  await denied(call("editReceiver", "other", receiver), "permission-denied");
  await call("editReceiver", "sender", receiver);
  assert.equal((await read(`Parcels/${id}`)).receiverName, "New");
  await call("setParcelStatus", "staff", { parcelDocId: id, status: "Approved" }, "admin");
  await denied(call("editReceiver", "sender", receiver), "failed-precondition");
  await call("editReceiver", "staff", receiver, "admin");
  await denied(call("setParcelStatus", "sender", { parcelDocId: id, status: "Canceled" }), "permission-denied");
});

test("offers: changed charges, refusals and one rider", async () => {
  await adminDb.doc("Kyc/other").set({ status: "approved" });
  await adminDb.doc("Kyc/sender").set({ status: "approved" });
  const { id } = await call("createParcel", "sender", h2h);
  await denied(call("sendOffer", "sender", { parcelDocId: id, charge: 1 }), "permission-denied");
  await call("sendOffer", "rider", { parcelDocId: id, charge: 250 });
  await call("sendOffer", "rider", { parcelDocId: id, charge: 900 });
  await call("sendOffer", "other", { parcelDocId: id, charge: 180 });
  assert.equal((await call("listOpenH2hParcels", "rider", {})).parcels[0].myCharge, 900);
  assert.equal((await read(`Parcels/${id}`)).offers.rider.name, "rider");

  const accept = { parcelDocId: id, requesterId: "rider", charge: 900 };
  await denied(call("acceptDeliveryRequest", "sender", { ...accept, charge: 250 }), "aborted", "changed");
  await denied(call("acceptDeliveryRequest", "other", accept), "permission-denied");
  await denied(call("rejectOffer", "rider", { parcelDocId: id, requesterId: "other" }), "permission-denied");
  await call("rejectOffer", "sender", { parcelDocId: id, requesterId: "other" });
  await denied(call("sendOffer", "other", { parcelDocId: id, charge: 170 }), "failed-precondition", "gone");
  assert.equal((await call("listOpenH2hParcels", "other", {})).parcels.length, 0);

  await call("acceptDeliveryRequest", "sender", accept);
  const p = await read(`Parcels/${id}`);
  assert.deepEqual([p.riderId, p.riderName, p.deliveryCharge, p.status, p.offers, p.forStaff], ["rider", "rider Surname", 900, "Approved", {}, true]);
  await assertSucceeds(getDoc(doc(as("rider"), `Parcels/${id}`)));
  await denied(call("acceptDeliveryRequest", "sender", accept), "failed-precondition", "gone");
});

test("the rider needs the receiver's code, which only the sender can see", async () => {
  const id = await acceptedH2h();
  const code = await deliveryCode(id);
  await assertSucceeds(getDoc(doc(as("sender"), `DeliveryCodes/${id}`)));
  await assertSucceeds(getDocs(query(collection(as("sender"), "DeliveryCodes"), where("userId", "==", "sender"))));
  await assertFails(getDoc(doc(as("rider"), `DeliveryCodes/${id}`)));
  await assertFails(updateDoc(doc(as("sender"), `DeliveryCodes/${id}`), { tries: 0 }));

  const deliver = { parcelDocId: id, status: "Delivered" };
  await call("confirmDeliveryAndSettle", "rider", { ...deliver, status: "Picked Up" });
  await denied(call("confirmDeliveryAndSettle", "rider", deliver), "permission-denied", "code");
  // A rider who is also staff cannot skip it.
  await denied(call("confirmDeliveryAndSettle", "rider", deliver, "branch_manager"), "permission-denied", "code");
  const wrong = code === "1000" ? "1001" : "1000";
  for (let i = 0; i < 3; i++) await denied(call("confirmDeliveryAndSettle", "rider", { ...deliver, code: wrong }), "permission-denied", "code");
  await denied(call("confirmDeliveryAndSettle", "rider", { ...deliver, code }), "resource-exhausted", "locked");
  assert.equal((await call("confirmDeliveryAndSettle", "staff", deliver, "admin")).settled, true);
});

test("a rider can deliver but only uninvolved staff settle, exactly once", async () => {
  const id = await acceptedH2h();
  const deliver = { parcelDocId: id, status: "Delivered", code: await deliveryCode(id) };
  await denied(call("confirmDeliveryAndSettle", "other", deliver), "permission-denied");
  assert.equal((await call("confirmDeliveryAndSettle", "rider", deliver)).settled, false);
  assert.equal((await call("confirmDeliveryAndSettle", "rider", deliver, "branch_manager")).settled, false);
  assert.equal(await balance("rider"), 0);
  assert.equal((await read(`Parcels/${id}`)).forStaff, true);
  assert.equal((await call("confirmDeliveryAndSettle", "staff", deliver, "admin")).settled, true);
  assert.equal((await call("confirmDeliveryAndSettle", "staff", deliver, "admin")).settled, false);
  assert.equal(await balance("rider"), 250);
  assert.equal((await read(`Parcels/${id}`)).forStaff, false);
});

test("official COD goes to the sender once, after approval", async () => {
  const { id } = await call("createParcel", "sender", official);
  const deliver = { parcelDocId: id, status: "Delivered" };
  await denied(call("confirmDeliveryAndSettle", "staff", deliver, "admin"), "failed-precondition");
  await call("setParcelStatus", "staff", { parcelDocId: id, status: "Approved" }, "admin");
  await call("confirmDeliveryAndSettle", "staff", deliver, "admin");
  await call("confirmDeliveryAndSettle", "staff", deliver, "admin");
  assert.equal(await balance("sender"), 500);
  await denied(call("setParcelStatus", "staff", { parcelDocId: id, status: "Approved" }, "admin"), "failed-precondition");
});

test("staff assign a rider: an account is linked only when its identity is approved", async () => {
  const { id } = await call("createParcel", "sender", h2h);
  const assign = (phone) => call("assignRider", "staff", { parcelDocId: id, name: "Rider", phone }, "branch_manager");
  await denied(call("assignRider", "rider", { parcelDocId: id, name: "R", phone: "01711111101" }), "permission-denied");
  assert.equal((await assign("01711111102")).linked, false);
  assert.equal((await read(`Parcels/${id}`)).status, "Approved");
  assert.equal((await assign("01711111101")).linked, true);
  assert.equal((await read(`Parcels/${id}`)).riderId, "rider");
  // Reopened: no rider, and riders can offer again.
  await call("setParcelStatus", "staff", { parcelDocId: id, status: "Pending" }, "branch_manager");
  await call("sendOffer", "rider", { parcelDocId: id, charge: 250 });
});

// ── Money and messages ───────────────────────────────────────────────────

test("withdrawals: no direct writes, held until decided, debit once on approval", async () => {
  await adminDb.doc("users/sender").update({ balance: 300 });
  const ask = (amount) => call("requestWithdrawal", "sender", { amount, method: "bKash", phone: "01711111100" });
  await assertFails(setDoc(doc(as("sender"), "WithdrawRequests/x"), { wruserId: "sender", amount: -500, status: "Pending" }));
  await denied(ask(-5), "invalid-argument");

  await adminDb.doc("WithdrawRequests/legacy").set({ wruserId: "sender", amount: -100, status: "Pending" });
  await denied(call("decideWithdrawal", "staff", { requestId: "legacy", decision: "approved" }, "admin"), "failed-precondition");

  const { id } = await ask(200);
  await denied(ask(101), "failed-precondition", "balance");
  await assertFails(getDocs(query(collection(as("other"), "WithdrawRequests"), limit(5))));
  await denied(call("decideWithdrawal", "sender", { requestId: id, decision: "approved" }, "admin"), "permission-denied");
  await call("decideWithdrawal", "staff", { requestId: id, decision: "approved" }, "admin");
  await denied(call("decideWithdrawal", "staff", { requestId: id, decision: "approved" }, "admin"), "failed-precondition");
  assert.equal(await balance("sender"), 100);
});

const say = (db, id, from, to, message) => {
  const batch = writeBatch(db);
  batch.set(doc(collection(db, `Chats/${id}/Messages`)), { senderId: from, receiverId: to, message, timestamp: serverTimestamp() });
  batch.update(doc(db, `Chats/${id}`), {
    lastMessage: message, lastSender: from, lastTimestamp: serverTimestamp(), [`unread.${to}`]: increment(1),
  });
  return batch.commit();
};

test("chats open only between people with a parcel in common", async () => {
  const { id: parcelDocId } = await call("createParcel", "sender", h2h);
  await denied(call("openChat", "sender", { parcelDocId, personId: "other" }), "permission-denied");
  await assertFails(setDoc(doc(as("sender"), "Chats/c"), { members: ["other", "sender"] }));
  const { id } = await call("openChat", "rider", { parcelDocId });
  await call("sendOffer", "rider", { parcelDocId, charge: 200 });
  assert.equal((await call("openChat", "sender", { parcelDocId, personId: "rider" })).id, id);
  assert.doesNotMatch(JSON.stringify(await read(`Chats/${id}`)), /Surname|0171/);
  // Someone with a trip can be asked before they offer.
  await adminDb.collection("Routes").add({ userId: "other", departAt: new Date(Date.now() + 1e6) });
  await call("openChat", "sender", { parcelDocId, personId: "other" });
});

test("chats are limited to participants, and blocks are enforced", async () => {
  const { id: parcelDocId } = await call("createParcel", "sender", h2h);
  const { id } = await call("openChat", "rider", { parcelDocId });
  const [sender, rider, other] = [as("sender"), as("rider"), as("other")];
  await assertSucceeds(say(sender, id, "sender", "rider", "hi"));
  assert.equal((await read(`Chats/${id}`)).unread.rider, 1);
  await assertSucceeds(updateDoc(doc(rider, `Chats/${id}`), { "unread.rider": 0 }));
  await assertSucceeds(updateDoc(doc(rider, `Chats/${id}`), { "cleared.rider": serverTimestamp() }));
  await assertFails(updateDoc(doc(rider, `Chats/${id}`), { "cleared.sender": serverTimestamp() }));
  await assertFails(updateDoc(doc(rider, `Chats/${id}`), { lastMessage: "forged", lastSender: "sender", lastTimestamp: serverTimestamp() }));
  await assertFails(updateDoc(doc(rider, `Chats/${id}`), { members: ["rider", "other"] }));
  await assertFails(getDocs(query(collection(other, "Chats"), limit(5))));
  await assertFails(getDocs(collection(other, `Chats/${id}/Messages`)));
  await assertFails(say(other, id, "other", "rider", "hi"));
  await assertFails(say(rider, id, "sender", "rider", "forged"));
  await assertSucceeds(getDocs(query(collection(sender, "Chats"), where("members", "array-contains", "sender"))));
  await assertSucceeds(setDoc(doc(rider, "Blocked/rider/users/sender"), { blocked: true }));
  await assertSucceeds(getDocs(collection(rider, "Blocked/rider/users")));
  await assertFails(getDocs(collection(sender, "Blocked/rider/users")));
  await assertFails(say(sender, id, "sender", "rider", "hello?"));
  await assertFails(updateDoc(doc(sender, `Chats/${id}`), { lastMessage: "hello?", lastSender: "sender", lastTimestamp: serverTimestamp() }));
});
