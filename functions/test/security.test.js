const { test, before, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawn } = require("node:child_process");
const {
  initializeTestEnvironment, assertFails, assertSucceeds,
} = require("@firebase/rules-unit-testing");
const {
  doc, collection, deleteDoc, deleteField, getDoc, getDocs, increment, setDoc, updateDoc, query, where, limit, serverTimestamp, writeBatch,
} = require("firebase/firestore");

process.env.GCLOUD_PROJECT = "demo-uri";
process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: "demo-uri" });
process.env.WEB_API_KEY = "demo";
process.env.MEDIA_URL = "http://127.0.0.1:8099/media/index.php";
process.env.MEDIA_KEY = "m".repeat(64);
process.env.PHOTO_KEY = "p".repeat(64);
const fns = require("../index.js");
const adminDb = require("firebase-admin/firestore").getFirestore();
const adminAuth = require("firebase-admin/auth").getAuth();

let env;
const token = (role, provider = "password") => ({
  ...(typeof role === "string" ? { role } : role), firebase: { sign_in_provider: provider },
});
const as = (uid, role, provider) => env.authenticatedContext(uid, token(role, provider)).firestore();
const call = (name, uid, data, role, provider) =>
  fns[name].run({ auth: uid ? { uid, token: token(role, provider) } : undefined, data });
/** A branch manager has a hub in the login too. */
const manager = (hub) => ({ role: "branch_manager", hub });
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

// The real PHP of cpanel/media, in a folder laid out like a cPanel account.
const home = fs.mkdtempSync(path.join(os.tmpdir(), "uri-media-"));
const store = path.join(home, "uri-media-files");
let php;
async function startMedia() {
  fs.mkdirSync(path.join(home, "public_html/media"), { recursive: true });
  fs.copyFileSync(path.join(__dirname, "../../cpanel/media/index.php"), path.join(home, "public_html/media/index.php"));
  fs.writeFileSync(path.join(home, "uri-media-config.php"), `<?php return ['key' => '${process.env.MEDIA_KEY}'];`);
  php = spawn("php", ["-S", "127.0.0.1:8099", "-t", path.join(home, "public_html")], { stdio: "ignore" });
  await new Promise((ok, no) => { php.once("error", () => no(new Error("The tests need PHP."))); php.once("spawn", ok); });
  for (let i = 0; i < 50 && !(await fetch("http://127.0.0.1:8099/media/").catch(() => null)); i++) await new Promise((next) => setTimeout(next, 50));
}
const kept = (folder) => (fs.existsSync(path.join(store, folder)) ? fs.readdirSync(path.join(store, folder), { recursive: true }).filter((f) => f.endsWith(".bin")) : []);

before(async () => {
  await startMedia();
  env = await initializeTestEnvironment({
    projectId: "demo-uri",
    firestore: { rules: fs.readFileSync(path.join(__dirname, "../../firestore.rules"), "utf8") },
  });
});
after(async () => {
  php.kill();
  fs.rmSync(home, { recursive: true, force: true });
  await env.cleanup();
});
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

/** Agreed on 250, paid from the wallet. */
async function paidH2h() {
  const id = await acceptedH2h();
  await adminDb.doc("users/sender").update({ balance: 250 });
  await call("payForParcel", "sender", { parcelDocId: id, method: "wallet" });
  return id;
}
/** What the wallet log of a person adds up to. */
const logged = async (uid) => (await adminDb.collection("WalletLog").where("userId", "==", uid).get()).docs.reduce((sum, d) => sum + d.data().amount, 0);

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
  await denied(call("setUserRole", "staff", { targetUid: uid, role: "branch_manager" }, "admin"), "invalid-argument");
  await call("setUserRole", "staff", { targetUid: uid, role: "branch_manager", pointId: "Dhaka Hub" }, "admin");
  assert.deepEqual((await adminAuth.getUser(uid)).customClaims, { role: "branch_manager", hub: "Dhaka Hub" });
  assert.equal((await read(`users/${uid}`)).pointId, "Dhaka Hub");
  await call("setUserRole", "staff", { targetUid: uid, role: null }, "admin");
  assert.equal((await adminAuth.getUser(uid)).customClaims.hub, undefined);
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
  await assertFails(getDoc(doc(as("staff", manager("Dhaka Hub")), "Kyc/other")));

  await denied(call("kycPhotos", "rider", { targetUid: "other" }), "permission-denied");
  await denied(call("reviewKyc", "rider", { targetUid: "other" }), "permission-denied");
  await denied(call("reviewKyc", "other", { targetUid: "other" }, "admin"), "permission-denied");
  await denied(call("kycPhotos", "staff", { targetUid: "other" }, manager("Dhaka Hub")), "permission-denied");
  const photos = await call("kycPhotos", "staff", { targetUid: "other" }, "admin");
  assert.equal(photos.selfie, `data:image/jpeg;base64,${jpeg}`);
  const views = await adminDb.collection("KycViews").get();
  assert.deepEqual(views.docs.map((d) => [d.data().staffId, d.data().personId]), [["staff", "other"]]);

  // Rejected, sent again: the first photos are deleted.
  assert.equal(kept(sent.folder).length, 3);
  await denied(call("reviewKyc", "staff", { targetUid: "other" }, manager("Dhaka Hub")), "permission-denied");
  await call("reviewKyc", "staff", { targetUid: "other", reason: "photo" }, "admin");
  await denied(call("reviewKyc", "staff", { targetUid: "other" }, "admin"), "failed-precondition", "decided");
  await call("startKyc", "other");
  await call("submitKyc", "other", form);
  assert.equal(kept(sent.folder).length, 0);
  assert.equal(kept("kyc/other").length, 3);
  await call("reviewKyc", "staff", { targetUid: "other" }, "admin");
  assert.equal((await read("Kyc/other")).status, "approved");
});

test("photos on cPanel: encrypted, and only for signed requests", async () => {
  const { savePhoto, readPhoto, removePhotos } = require("../media");
  const { createHash, createHmac } = require("node:crypto");
  const photo = Buffer.from("the text on a card");
  await savePhoto("kyc/a/1/front", photo);
  await savePhoto("kyc/b/1/front", photo);
  const file = path.join(store, "kyc/a/1/front.bin");
  assert.ok(!fs.readFileSync(file).includes("text on a card"));
  assert.deepEqual(await readPhoto("kyc/a/1/front"), photo);

  const ask = (action, at, { key = process.env.MEDIA_KEY, time = Math.floor(Date.now() / 1000), method = "POST", body = "" } = {}) => fetch("http://127.0.0.1:8099/media/", {
    method, ...(method === "POST" && { body }), headers: {
      "X-Uri-Action": action, "X-Uri-Path": at, "X-Uri-Time": String(time),
      "X-Uri-Sign": createHmac("sha256", key).update([action, at, time, createHash("sha256").update("").digest("hex")].join("\n")).digest("hex"),
    },
  }).then((r) => r.status);
  assert.equal(await ask("get", "kyc/a/1/front"), 200);
  assert.equal(await ask("get", "kyc/a/1/front", { key: "wrong" }), 403);
  assert.equal(await ask("get", "kyc/a/1/front", { time: Math.floor(Date.now() / 1000) - 600 }), 403);
  assert.equal(await ask("put", "kyc/a/1/front", { body: "swapped" }), 403);
  assert.equal(await ask("get", "kyc/a/1/front", { method: "GET" }), 403);
  for (const at of ["../uri-media-config", "kyc/../../x", "/etc/passwd", "kyc/a.php", "", "kyc/a\n"]) assert.ok((await ask("get", at.trim() === at ? at : "kyc/a/")) >= 400, at);

  // A photo moved to another person's place does not open.
  fs.copyFileSync(file, path.join(store, "kyc/b/1/front.bin"));
  await assert.rejects(readPhoto("kyc/b/1/front"));
  await removePhotos("kyc/a/1");
  await denied(readPhoto("kyc/a/1/front"), "not-found");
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
  await assertSucceeds(getDocs(query(collection(as("staff", "admin"), "Parcels"), limit(50))));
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
  const id = await paidH2h();
  const code = await deliveryCode(id);
  await assertSucceeds(getDoc(doc(as("sender"), `DeliveryCodes/${id}`)));
  await assertSucceeds(getDocs(query(collection(as("sender"), "DeliveryCodes"), where("userId", "==", "sender"))));
  await assertFails(getDoc(doc(as("rider"), `DeliveryCodes/${id}`)));
  await assertFails(updateDoc(doc(as("sender"), `DeliveryCodes/${id}`), { tries: 0 }));

  const deliver = { parcelDocId: id, status: "Delivered" };
  await call("confirmDeliveryAndSettle", "rider", { ...deliver, status: "Picked Up" });
  await denied(call("confirmDeliveryAndSettle", "rider", deliver), "permission-denied", "code");
  // A rider who is also staff cannot skip it.
  await denied(call("confirmDeliveryAndSettle", "rider", deliver, "admin"), "permission-denied", "code");
  const wrong = code === "1000" ? "1001" : "1000";
  for (let i = 0; i < 3; i++) await denied(call("confirmDeliveryAndSettle", "rider", { ...deliver, code: wrong }), "permission-denied", "code");
  await denied(call("confirmDeliveryAndSettle", "rider", { ...deliver, code }), "resource-exhausted", "locked");
  assert.equal((await call("confirmDeliveryAndSettle", "staff", deliver, "admin")).settled, true);
});

test("the recipient's code pays the rider at once, exactly once", async () => {
  await call("saveMoneySettings", "staff", { commission: 10, codCharge: 1 }, "admin");
  const id = await paidH2h();
  assert.deepEqual((await read(`Parcels/${id}`)).payment.riderGets, 225);
  const deliver = { parcelDocId: id, status: "Delivered", code: await deliveryCode(id) };
  await denied(call("confirmDeliveryAndSettle", "other", deliver), "permission-denied");
  assert.equal((await call("confirmDeliveryAndSettle", "rider", deliver)).settled, true);
  assert.equal(await balance("rider"), 225);
  assert.equal((await read(`Parcels/${id}`)).forStaff, false);
  for (const [uid, role] of [["rider"], ["staff", "admin"]]) assert.equal((await call("confirmDeliveryAndSettle", uid, deliver, role)).settled, false);
  assert.deepEqual([await balance("rider"), await logged("rider")], [225, 225]);
});

test("a hand to hand parcel does not move before it is paid", async () => {
  const id = await acceptedH2h();
  const pick = () => call("confirmDeliveryAndSettle", "rider", { parcelDocId: id, status: "Picked Up" });
  const pay = (data, uid = "sender") => call("payForParcel", uid, { parcelDocId: id, method: "bKash", transactionId: "abc1234567", ...data });
  const check = (paymentId, received, uid = "staff", role = "admin") => call("checkPayment", uid, { paymentId, received }, role);
  await denied(pick(), "failed-precondition", "unpaid");
  await denied(call("confirmDeliveryAndSettle", "staff", { parcelDocId: id, status: "Delivered" }, "admin"), "failed-precondition", "unpaid");
  await denied(pay({ method: "wallet" }), "failed-precondition", "balance");
  await denied(pay({}), "failed-precondition"); // URI has no number yet
  await denied(call("saveMoneySettings", "staff", { commission: 0, codCharge: 1 }, manager("Dhaka Hub")), "permission-denied");
  await denied(call("saveMoneySettings", "staff", { commission: 80, codCharge: 1 }, "admin"), "invalid-argument");
  await call("saveMoneySettings", "staff", { commission: 0, codCharge: 1, numbers: { bKash: "01712345678" } }, "admin");
  await denied(pay({ transactionId: "x y" }), "invalid-argument");
  await denied(pay({}, "other"), "permission-denied");

  // Nothing arrived: the sender tries again, with the same number too.
  await pay({});
  await denied(pay({}), "failed-precondition", "changed");
  await denied(pick(), "failed-precondition", "unpaid");
  await denied(call("cancelMatch", "sender", { parcelDocId: id }), "failed-precondition", "changed");
  await denied(check("bKash_ABC1234567", 250, "staff", manager("Dhaka Hub")), "permission-denied");
  await denied(check("bKash_ABC1234567", 250, "sender"), "permission-denied");
  assert.equal((await check("bKash_ABC1234567", 0)).result, "missing");
  assert.deepEqual([(await read(`Parcels/${id}`)).payment.status, (await read(`Parcels/${id}`)).payment.problem], ["due", "missing"]);

  // Too little arrived: it waits in the wallet, and the rest completes it.
  await pay({});
  assert.equal((await check("bKash_ABC1234567", 100)).result, "short");
  assert.equal(await balance("sender"), 100);
  await denied(pay({}), "already-exists", "used");
  await pay({ transactionId: "DEF1234567" });
  assert.equal((await check("bKash_DEF1234567", 160)).result, "paid");
  await denied(check("bKash_DEF1234567", 160), "failed-precondition", "decided");
  assert.deepEqual([await balance("sender"), await logged("sender")], [10, 10]);
  await pick();

  await assertSucceeds(getDoc(doc(as("sender"), "Payments/bKash_DEF1234567")));
  await assertSucceeds(getDocs(query(collection(as("sender"), "WalletLog"), where("userId", "==", "sender"))));
  for (const at of ["Payments/bKash_DEF1234567"]) await assertFails(getDoc(doc(as("rider"), at)));
  await assertFails(getDocs(query(collection(as("rider"), "WalletLog"), where("userId", "==", "sender"))));
  await assertFails(setDoc(doc(as("sender"), "Payments/x"), { userId: "sender", status: "received" }));
  await assertFails(setDoc(doc(as("staff", "admin"), "Settings/money"), { commission: 0 }));
  await assertSucceeds(getDoc(doc(as("rider"), "Settings/money")));
});

test("money held in a waiting withdrawal cannot pay for a parcel", async () => {
  const id = await acceptedH2h();
  await adminDb.doc("users/sender").update({ balance: 300 });
  await call("requestWithdrawal", "sender", { amount: 100, method: "bKash", phone: "01711111100" });
  await denied(call("payForParcel", "sender", { parcelDocId: id, method: "wallet" }), "failed-precondition", "balance");
  // But money sent for the parcel goes to the parcel, whatever else is waiting.
  await call("saveMoneySettings", "staff", { commission: 0, codCharge: 1, numbers: { bKash: "01712345678" } }, "admin");
  await adminDb.doc("users/sender").update({ balance: 100 });
  await call("payForParcel", "sender", { parcelDocId: id, method: "bKash", transactionId: "HELD123456" });
  assert.equal((await call("checkPayment", "staff", { paymentId: "bKash_HELD123456", received: 250 }, "admin")).result, "paid");
  assert.equal(await balance("sender"), 100);
});

test("before paying, both can step back. After paying, staff return the money", async () => {
  const id = await acceptedH2h();
  await denied(call("cancelMatch", "other", { parcelDocId: id }), "permission-denied");
  await call("cancelMatch", "rider", { parcelDocId: id });
  let p = await read(`Parcels/${id}`);
  assert.deepEqual([p.status, p.riderId, p.payment], ["Pending", null, null]);
  await call("sendOffer", "rider", { parcelDocId: id, charge: 250 });
  await call("acceptDeliveryRequest", "sender", { parcelDocId: id, requesterId: "rider", charge: 250 });
  await adminDb.doc("users/sender").update({ balance: 250 });
  await call("payForParcel", "sender", { parcelDocId: id, method: "wallet" });
  assert.equal(await balance("sender"), 0);
  await denied(call("cancelMatch", "sender", { parcelDocId: id }), "failed-precondition", "changed");
  await call("setParcelStatus", "staff", { parcelDocId: id, status: "Canceled" }, "admin");
  p = await read(`Parcels/${id}`);
  assert.deepEqual([await balance("sender"), p.payment], [250, null]);
  // Reopened and cancelled again: nothing is returned twice.
  await call("setParcelStatus", "staff", { parcelDocId: id, status: "Pending" }, "admin");
  await call("setParcelStatus", "staff", { parcelDocId: id, status: "Canceled" }, "admin");
  assert.equal(await balance("sender"), 250);
});

test("a transfer that staff check after the parcel was cancelled stays in the wallet", async () => {
  await call("saveMoneySettings", "staff", { commission: 0, codCharge: 1, numbers: { Nagad: "01712345678" } }, "admin");
  const id = await acceptedH2h();
  await call("payForParcel", "sender", { parcelDocId: id, method: "Nagad", transactionId: "NGD123456" });
  await call("setParcelStatus", "staff", { parcelDocId: id, status: "Canceled" }, "admin");
  assert.equal((await call("checkPayment", "staff", { paymentId: "Nagad_NGD123456", received: 250 }, "admin")).result, "wallet");
  assert.equal(await balance("sender"), 250);
});

test("official COD goes to the sender once, after approval", async () => {
  const { id } = await call("createParcel", "sender", official);
  const deliver = { parcelDocId: id, status: "Delivered" };
  await denied(call("confirmDeliveryAndSettle", "staff", deliver, "admin"), "failed-precondition");
  await call("setParcelStatus", "staff", { parcelDocId: id, status: "Approved" }, "admin");
  await call("confirmDeliveryAndSettle", "staff", deliver, "admin");
  await call("confirmDeliveryAndSettle", "staff", deliver, "admin");
  // 1% stays with URI.
  assert.deepEqual([await balance("sender"), await logged("sender"), (await read(`Parcels/${id}`)).codCharge], [495, 495, 5]);
  await denied(call("setParcelStatus", "staff", { parcelDocId: id, status: "Approved" }, "admin"), "failed-precondition");
});

test("staff assign a rider: an account is linked only when its identity is approved", async () => {
  const { id } = await call("createParcel", "sender", h2h);
  const assign = (phone) => call("assignRider", "staff", { parcelDocId: id, name: "Rider", phone }, "admin");
  await denied(call("assignRider", "rider", { parcelDocId: id, name: "R", phone: "01711111101" }), "permission-denied");
  assert.equal((await assign("01711111102")).linked, false);
  assert.equal((await read(`Parcels/${id}`)).status, "Approved");
  assert.equal((await assign("01711111101")).linked, true);
  assert.equal((await read(`Parcels/${id}`)).riderId, "rider");
  // Reopened: no rider, and riders can offer again.
  await call("setParcelStatus", "staff", { parcelDocId: id, status: "Pending" }, "admin");
  await call("sendOffer", "rider", { parcelDocId: id, charge: 250 });
});

test("a branch manager works only on parcels of their own hub", async () => {
  const [dhaka, khulna] = [manager("Dhaka Hub"), manager("Khulna Hub")];
  const work = (role) => getDocs(query(collection(as("staff", role), "Parcels"), where("forStaff", "==", true), where("hub", "in", [role.hub, "any"])));
  const { id, parcelId } = await call("createParcel", "sender", official);
  const { id: other } = await call("createParcel", "sender", h2h);
  const step = (role, status, point = "") => call("confirmDeliveryAndSettle", "staff", { parcelDocId: id, status, point }, role);

  // A new booking belongs to no hub yet: every hub may take it.
  assert.equal((await assertSucceeds(work(khulna))).size, 1);
  await call("setParcelStatus", "staff", { parcelDocId: id, status: "Approved" }, dhaka);
  await denied(step(dhaka, "Picked Up", "From Khulna Hub"), "permission-denied", "hub");
  await step(dhaka, "Picked Up", "From Dhaka Hub");

  // Now it is at Dhaka, and Khulna can neither see nor change it.
  assert.equal((await work(khulna)).size, 0);
  assert.equal((await work(dhaka)).size, 1);
  await assertFails(getDoc(doc(as("staff", khulna), `Parcels/${id}`)));
  await assertFails(getDoc(doc(as("staff", dhaka), `Parcels/${other}`)));
  await assertFails(getDocs(query(collection(as("staff", dhaka), "Parcels"), where("forStaff", "==", true))));
  await assertFails(getDocs(query(collection(as("staff", dhaka), "Parcels"), where("hub", "in", ["Khulna Hub", "any"]))));
  for (const [name, data] of [["setParcelStatus", { status: "Canceled" }], ["assignRider", { name: "R", phone: "01711111101" }],
    ["editReceiver", { receiverName: "N", receiverMobile: "01799999999", deliveryAddress: "A" }]]) {
    await denied(call(name, "staff", { parcelDocId: id, ...data }, khulna), "permission-denied", "hub");
  }
  await denied(step(khulna, "Delivered", "At Khulna Hub"), "permission-denied", "hub");
  await denied(step(manager(undefined), "Delivered"), "permission-denied", "hub");

  // It arrives in Khulna without having been sent there: found by number, then received.
  assert.deepEqual(await call("findParcel", "staff", { parcelId }, khulna), { id, status: "Picked Up", hub: "Dhaka Hub" });
  await denied(call("findParcel", "sender", { parcelId }), "permission-denied");
  await step(khulna, "Received In", "Khulna Hub");
  await assertSucceeds(getDoc(doc(as("staff", khulna), `Parcels/${id}`)));
  await assertFails(getDoc(doc(as("staff", dhaka), `Parcels/${id}`)));
  assert.equal((await step(khulna, "Delivered", "At Khulna Hub")).settled, true);
  assert.equal(await balance("sender"), 495);

  // Accounts, withdrawals and reports are for admins.
  for (const name of ["users", "Kyc", "WithdrawRequests", "Reports"]) {
    await assertFails(getDocs(query(collection(as("staff", dhaka), name), limit(5))));
    await assertSucceeds(getDocs(query(collection(as("staff", "admin"), name), limit(5))));
  }
  await denied(call("approveUser", "staff", { targetUid: "sender" }, dhaka), "permission-denied");
  await assertFails(updateDoc(doc(as("staff", "admin"), "users/sender"), { pointId: "Dhaka Hub" }));
});

test("a hub that accepts a booking keeps it, and every decision is in the history", async () => {
  const [dhaka, khulna] = [manager("Dhaka Hub"), manager("Khulna Hub")];
  const { id } = await call("createParcel", "sender", official);
  const set = (status, role, more) => call("setParcelStatus", "staff", { parcelDocId: id, status, ...more }, role);
  // A manager cannot accept for another hub.
  await set("Approved", dhaka, { hub: "Khulna Hub" });
  assert.equal((await read(`Parcels/${id}`)).hub, "Dhaka Hub");
  await denied(set("Canceled", khulna), "permission-denied", "hub");
  await denied(set("Approved", dhaka), "failed-precondition");
  await set("Canceled", dhaka);
  await set("Pending", dhaka);
  assert.equal((await read(`Parcels/${id}`)).hub, "any");
  await set("Approved", "admin", { hub: "Khulna Hub" });
  const p = await read(`Parcels/${id}`);
  assert.equal(p.hub, "Khulna Hub");
  assert.deepEqual(p.history.map((h) => [h.location, h.by]), [["Approved", "staff"], ["Canceled", "staff"], ["Reopened", "staff"], ["Approved", "staff"]]);
});

test("a parcel that came back is closed by its sender or staff, without money", async () => {
  const id = await paidH2h();
  const back = (uid, role) => call("confirmReturn", uid, { parcelDocId: id }, role);
  await denied(back("sender"), "failed-precondition");
  await call("confirmDeliveryAndSettle", "rider", { parcelDocId: id, status: "Picked Up" });
  await call("confirmDeliveryAndSettle", "rider", { parcelDocId: id, status: "Return To" });
  for (const [uid, role] of [["rider"], ["other"], ["rider", "admin"]]) await denied(back(uid, role), "permission-denied");
  await denied(back("staff", manager("Dhaka Hub")), "permission-denied", "hub");
  await back("sender");
  const p = await read(`Parcels/${id}`);
  assert.deepEqual([p.status, p.forStaff, p.riderPaid, await balance("rider"), await balance("sender")], ["Returned", true, false, 0, 0]);
  const share = (riderShare, role = "admin", uid = "staff") => call("settleReturn", uid, { parcelDocId: id, riderShare }, role);
  await denied(share(100, manager("Dhaka Hub")), "permission-denied");
  await denied(share(100, "admin", "rider"), "permission-denied");
  await denied(share(251), "invalid-argument");
  await share(100);
  await denied(share(100), "failed-precondition", "decided");
  assert.deepEqual([await balance("rider"), await balance("sender"), (await read(`Parcels/${id}`)).forStaff], [100, 150, false]);
  assert.equal(await read(`LiveLocations/${id}`), undefined);
  for (const status of ["Delivered", "Picked Up"]) await denied(call("confirmDeliveryAndSettle", "staff", { parcelDocId: id, status }, "admin"), "failed-precondition");
  await denied(call("setParcelStatus", "staff", { parcelDocId: id, status: "Pending" }, "admin"), "failed-precondition");
});

test("admins stop an account and close reports", async () => {
  await call("register", null, person);
  const { uid } = await adminAuth.getUserByEmail(person.email);
  const stop = (data, role = "admin", by = "staff") => call("setSuspended", by, { targetUid: uid, suspended: true, reason: "Fraud", ...data }, role);
  await denied(stop({}, manager("Dhaka Hub")), "permission-denied");
  await denied(stop({ targetUid: "staff" }), "permission-denied");
  await denied(stop({ reason: "" }), "invalid-argument");
  assert.equal((await adminAuth.getUser(uid)).disabled, false);
  await stop({});
  assert.equal((await adminAuth.getUser(uid)).disabled, true);
  assert.equal((await read(`users/${uid}`)).suspended.reason, "Fraud");
  await assertFails(updateDoc(doc(as(uid), `users/${uid}`), { suspended: deleteField() }));
  await denied(call("emailForPhone", null, { phone: person.phone, password: person.password }), "permission-denied", "suspended");
  await stop({ suspended: false });
  assert.deepEqual(await call("emailForPhone", null, { phone: person.phone, password: person.password }), { email: "rumana@example.com" });
  assert.equal((await read(`users/${uid}`)).suspended, undefined);

  await assertSucceeds(setDoc(doc(as("sender"), "Reports/r1"), { reporterId: "sender", reportedUserId: "rider", chatId: "c", reason: "Money", timestamp: serverTimestamp() }));
  await assertFails(updateDoc(doc(as("staff", "admin"), "Reports/r1"), { note: "x" }));
  await denied(call("closeReport", "staff", { reportId: "r1", note: "x" }, manager("Dhaka Hub")), "permission-denied");
  await call("closeReport", "staff", { reportId: "r1", note: "Called both" }, "admin");
  await denied(call("closeReport", "staff", { reportId: "r1", note: "again" }, "admin"), "failed-precondition", "decided");
  assert.equal((await read("Reports/r1")).closedBy, "staff");
});

test("the rider's place is shown only on the way, and only to the sender", async () => {
  const id = await paidH2h();
  const at = `LiveLocations/${id}`;
  const here = (more = {}) => ({ lat: 23.78, lng: 90.4, accuracy: 12, at: serverTimestamp(), ...more });
  await assertFails(updateDoc(doc(as("rider"), at), here()));
  await call("confirmDeliveryAndSettle", "rider", { parcelDocId: id, status: "Picked Up" });
  await assertSucceeds(updateDoc(doc(as("rider"), at), here()));
  assert.equal((await assertSucceeds(getDoc(doc(as("sender"), at)))).data().lat, 23.78);
  await assertSucceeds(getDoc(doc(as("staff", "admin"), at)));
  for (const db of [as("other"), as("staff", manager("Dhaka Hub")), as("anon", null, "anonymous")]) await assertFails(getDoc(doc(db, at)));
  await assertFails(getDocs(query(collection(as("other"), "LiveLocations"), limit(5))));

  await assertFails(updateDoc(doc(as("sender"), at), here()));
  await assertFails(updateDoc(doc(as("other"), at), here()));
  await assertFails(deleteDoc(doc(as("rider"), at)));
  for (const bad of [{ lat: 100 }, { lng: "90" }, { at: new Date(0) }, { riderId: "other" }, { note: "x" }]) {
    await assertFails(updateDoc(doc(as("rider"), at), here(bad)));
  }
  // The rider stops sharing: the place is gone, not just old.
  await assertSucceeds(updateDoc(doc(as("rider"), at), { lat: deleteField(), lng: deleteField(), accuracy: deleteField(), at: deleteField() }));
  assert.equal((await read(at)).lat, undefined);
  await assertSucceeds(updateDoc(doc(as("rider"), at), here()));

  // Another rider does not inherit the last place, and nothing is left after the delivery.
  await adminDb.doc("Kyc/other").set({ status: "approved" });
  await call("assignRider", "staff", { parcelDocId: id, name: "Other", phone: "01711111102" }, "admin");
  assert.deepEqual(await read(at), { userId: "sender", riderId: "other" });
  await assertFails(updateDoc(doc(as("rider"), at), here()));
  await call("confirmDeliveryAndSettle", "staff", { parcelDocId: id, status: "Delivered" }, "admin");
  assert.equal(await read(at), undefined);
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

  // Approving takes it from the wallet. Sending it is noted once, with its transaction ID.
  const pay = (data, role = "admin", uid = "staff") => call("markWithdrawalPaid", uid, { requestId: id, transactionId: "ck7a8b9c0d", ...data }, role);
  await denied(pay({}, manager("Dhaka Hub")), "permission-denied");
  await denied(pay({}, "admin", "sender"), "permission-denied");
  await denied(pay({ transactionId: "x y" }), "invalid-argument");
  await denied(pay({ requestId: "legacy" }), "failed-precondition");
  await pay({});
  const paid = await read(`WithdrawRequests/${id}`);
  assert.deepEqual([paid.paid, paid.transactionId, paid.paidBy, paid.status], [true, "CK7A8B9C0D", "staff", "Approved"]);
  await denied(pay({ transactionId: "ANOTHER1" }), "failed-precondition", "decided");
  const next = await ask(50);
  await call("decideWithdrawal", "staff", { requestId: next.id, decision: "approved" }, "admin");
  await denied(pay({ requestId: next.id }), "already-exists", "used");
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

test("a message rings on the other phone, and a dead phone is forgotten", async () => {
  const messaging = require("firebase-admin/messaging").getMessaging();
  const sent = [];
  const real = messaging.send;
  messaging.send = async (m) => { sent.push(m); if (m.token === "dead") throw Object.assign(new Error("gone"), { code: "messaging/registration-token-not-registered" }); };
  try {
    await adminDb.doc("Chats/c1").set({ members: ["rider", "sender"], names: { sender: "Farhana", rider: "Tanvir" } });
    const ring = (message) => fns.sendChatNotification.run({ params: { chatId: "c1" }, data: { data: () => ({ senderId: "sender", receiverId: "rider", message }) } });
    await ring("no phone yet");
    assert.equal(sent.length, 0);
    await adminDb.doc("users/rider").update({ fcmToken: "phone" });
    await ring("x".repeat(500));
    assert.deepEqual([sent[0].token, sent[0].notification.title, sent[0].notification.body.length, JSON.parse(sent[0].data.body)], ["phone", "Farhana", 200, { path: "/chat/c1" }]);
    await adminDb.doc("users/rider").update({ fcmToken: "dead" });
    await ring("hi");
    assert.equal((await read("users/rider")).fcmToken, undefined);
  } finally {
    messaging.send = real;
  }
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
