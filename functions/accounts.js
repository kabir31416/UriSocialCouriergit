const { FieldValue } = require("firebase-admin/firestore");
const { defineString } = require("firebase-functions/params");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onDocumentCreated } = require("firebase-functions/v2/firestore");
const { randomInt } = require("node:crypto");
const { db, auth, users, refuse, requireRole, requireText, requireId, requireMobile } = require("./lib");

const VALID_ROLES = ["admin", "branch_manager", "rider"];
const webApiKey = defineString("WEB_API_KEY", {
  description: "Firebase Console > Project settings > Your apps > apiKey. Checks passwords when someone logs in with a phone number.",
});

/** One account for each email, phone number and NID. */
exports.register = onCall(async ({ data }) => {
  const name = requireText(data, "name", 100);
  const phone = requireMobile(data, "phone");
  const email = requireText(data, "email", 200).toLowerCase();
  const nid = requireText(data, "nid", 13);
  const dob = requireText(data, "dob", 10);
  // Not trimmed: spaces are part of a password.
  const password = data.password;
  if (typeof password !== "string" || password.length < 6 || password.length > 200) {
    throw new HttpsError("invalid-argument", "password must have at least 6 characters.");
  }
  if (!/^(\d{10}|\d{13})$/.test(nid) || !/^\d{2}-\d{2}-\d{4}$/.test(dob)) {
    throw new HttpsError("invalid-argument", "nid or dob is not valid.");
  }

  let uid;
  try {
    ({ uid } = await auth.createUser({ email, password, displayName: name }));
  } catch (error) {
    if (error.code === "auth/email-already-exists") throw refuse("already-exists", "email", "Email already used.");
    if (error.code === "auth/invalid-email") throw new HttpsError("invalid-argument", "email is not valid.");
    throw error;
  }
  try {
    await db.runTransaction(async (tx) => {
      const [samePhone, sameNid] = await Promise.all([
        tx.get(users.where("phone", "==", phone).limit(1)),
        tx.get(users.where("nid", "==", nid).limit(1)),
      ]);
      if (!samePhone.empty) throw refuse("already-exists", "phone", "Phone number already used.");
      if (!sameNid.empty) throw refuse("already-exists", "nid", "NID already used.");
      tx.create(users.doc(uid), {
        userId: `UR${randomInt(100000, 1000000)}`, name, phone, email, nid, dob,
        balance: 0, status: "pending", createdAt: FieldValue.serverTimestamp(),
      });
    });
  } catch (error) {
    // Without a profile the login is useless and would keep the email taken.
    await auth.deleteUser(uid);
    throw error;
  }
  return { ok: true };
});

/**
 * Firebase logs in with an email. This returns the email of a phone number, but
 * only to someone who also knows the password: phone numbers are easy to guess.
 */
exports.emailForPhone = onCall(async ({ data }) => {
  const phone = requireMobile(data, "phone");
  const password = data.password;
  if (typeof password !== "string" || !password) throw new HttpsError("invalid-argument", "password is required.");
  const wrong = () => refuse("unauthenticated", "login", "Phone number or password is wrong.");

  const found = await users.where("phone", "==", phone).limit(1).get();
  if (found.empty) throw wrong();
  const { email } = found.docs[0].data();

  const emulator = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const host = emulator ? `http://${emulator}/identitytoolkit.googleapis.com` : "https://identitytoolkit.googleapis.com";
  const response = await fetch(`${host}/v1/accounts:signInWithPassword?key=${webApiKey.value()}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, returnSecureToken: false }),
  });
  if (response.ok) return { email };

  const reason = (await response.json().catch(() => null))?.error?.message ?? "";
  if (reason.startsWith("USER_DISABLED")) throw refuse("permission-denied", "suspended", "This account is suspended.");
  if (reason.startsWith("TOO_MANY_ATTEMPTS")) throw refuse("resource-exhausted", "tries", "Too many attempts.");
  if (/^(INVALID_LOGIN_CREDENTIALS|INVALID_PASSWORD|EMAIL_NOT_FOUND)/.test(reason)) throw wrong();
  // Most likely WEB_API_KEY is wrong. Never log the phone number or password.
  console.error("Password check failed:", response.status, reason);
  throw new HttpsError("internal", "Could not check the password.");
});

// Roles live in the login token (custom claims), which firestore.rules read.
// users.role is a copy, for lists and so that the apps notice a change.
async function grantRole(uid, role, extra = {}) {
  const { customClaims } = await auth.getUser(uid);
  const { role: _role, hub: _hub, ...claims } = customClaims || {};
  await auth.setCustomUserClaims(uid, { ...claims, ...(role && { role }), ...(extra.pointId && { hub: extra.pointId }) });
  await users.doc(uid).update({ role: role || FieldValue.delete(), ...extra });
}

/**
 * The first admin: the project's owner adds a document to `Admins` in the
 * Firebase Console, with the person's UID as its ID. No app can write there.
 */
exports.grantFirstAdmin = onDocumentCreated("Admins/{uid}", ({ params }) => grantRole(params.uid, "admin"));

exports.setUserRole = onCall(async (request) => {
  requireRole(request, ["admin"]);
  const targetUid = requireId(request.data, "targetUid");
  const { role } = request.data;
  if (role !== null && !VALID_ROLES.includes(role)) {
    throw new HttpsError("invalid-argument", `role must be one of ${VALID_ROLES.join(", ")} or null to clear it.`);
  }
  // The hub is part of the login too: it decides which parcels a manager may see.
  await grantRole(targetUid, role, { pointId: role === "branch_manager" ? requireText(request.data, "pointId", 100) : null });
  return { ok: true, targetUid, role };
});

exports.approveUser = onCall(async (request) => {
  const uid = requireRole(request, ["admin"]);
  const targetUid = requireId(request.data, "targetUid");
  await users.doc(targetUid).update({ status: "active", approvedBy: uid, approvedAt: FieldValue.serverTimestamp() });
  return { ok: true, targetUid, status: "active" };
});

/** Stops someone who misuses the service. They are logged out within an hour at most, and cannot log in until an admin allows it. */
exports.setSuspended = onCall(async (request) => {
  const uid = requireRole(request, ["admin"]);
  const targetUid = requireId(request.data, "targetUid");
  const { suspended } = request.data;
  if (typeof suspended !== "boolean") throw new HttpsError("invalid-argument", "suspended must be true or false.");
  if (targetUid === uid) throw new HttpsError("permission-denied", "You cannot suspend yourself.");
  const reason = suspended && requireText(request.data, "reason", 300);
  await auth.updateUser(targetUid, { disabled: suspended });
  if (suspended) await auth.revokeRefreshTokens(targetUid);
  await users.doc(targetUid).update(suspended
    ? { suspended: { by: uid, at: FieldValue.serverTimestamp(), reason } }
    : { suspended: FieldValue.delete() });
  return { ok: true };
});

/** Notes what was done about a report from a chat. */
exports.closeReport = onCall(async (request) => {
  const uid = requireRole(request, ["admin"]);
  const ref = db.collection("Reports").doc(requireId(request.data, "reportId"));
  const note = requireText(request.data, "note", 500);
  await db.runTransaction(async (tx) => {
    const report = await tx.get(ref);
    if (!report.exists) throw new HttpsError("not-found", "Report not found.");
    if (report.data().closedAt) throw refuse("failed-precondition", "decided", "Already closed.");
    tx.update(ref, { note, closedBy: uid, closedAt: FieldValue.serverTimestamp() });
  });
  return { ok: true };
});
