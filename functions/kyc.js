const { randomInt, randomUUID } = require("node:crypto");
const { FieldValue } = require("firebase-admin/firestore");
const { getStorage } = require("firebase-admin/storage");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { db, users, identities, STAFF, refuse, requireMember, requireRole, requireId, requireText, requireMobile } = require("./lib");

const SHOTS = ["front", "back", "selfie"];
const REASONS = ["photo", "mismatch", "selfie", "guarantor"];
const MAX_PHOTO = 4 * 1024 * 1024;

const mayApply = (identity) => {
  if (["pending", "approved"].includes(identity.data()?.status)) {
    throw new HttpsError("failed-precondition", "Already sent or approved.");
  }
};

/** The code to write on paper in the selfie. Chosen here, so that an old photo cannot be prepared for it. */
exports.startKyc = onCall(async (request) => {
  const ref = identities.doc(requireMember(request));
  const identity = await ref.get();
  mayApply(identity);
  const code = identity.data()?.nextCode ?? String(randomInt(1000, 10000));
  await ref.set({ nextCode: code }, { merge: true });
  return { code };
});

function readPhoto(data, shot) {
  const bytes = Buffer.from(typeof data?.[shot] === "string" ? data[shot] : "", "base64");
  const isJpeg = bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (!isJpeg || bytes.length > MAX_PHOTO) throw new HttpsError("invalid-argument", `${shot} must be a JPEG under 4 MB.`);
  return bytes;
}

// Photos pass through these functions only. storage.rules close the bucket to every app.
exports.submitKyc = onCall({ memory: "512MiB" }, async (request) => {
  const uid = requireMember(request);
  const photos = SHOTS.map((shot) => [shot, readPhoto(request.data, shot)]);
  const guarantor = {
    name: requireText(request.data.guarantor, "name", 100),
    phone: requireMobile(request.data.guarantor, "phone"),
  };
  const ref = identities.doc(uid);
  const [identity, user] = await db.getAll(ref, users.doc(uid));
  mayApply(identity);
  if (!user.exists) throw new HttpsError("failed-precondition", "Complete your profile first.");
  if (!identity.data()?.nextCode) throw new HttpsError("failed-precondition", "Call startKyc first.");
  if (guarantor.phone === user.data().phone) throw new HttpsError("invalid-argument", "The guarantor must be someone else.");

  // A new folder each time, so that photos cannot change while staff look at them.
  const bucket = getStorage().bucket();
  const folder = `kyc/${uid}/${randomUUID()}`;
  await Promise.all(photos.map(([shot, bytes]) =>
    bucket.file(`${folder}/${shot}.jpg`).save(bytes, { contentType: "image/jpeg", resumable: false })
  ));
  const { name, phone, nid, dob, userId } = user.data();
  const old = await db.runTransaction(async (tx) => {
    const now = await tx.get(ref);
    mayApply(now);
    tx.set(ref, {
      status: "pending", code: now.data().nextCode, folder, guarantor,
      person: { name, phone, nid, dob, userId }, submittedAt: FieldValue.serverTimestamp(),
    });
    return now.data().folder;
  }).catch(async (error) => {
    await bucket.deleteFiles({ prefix: `${folder}/` });
    throw error;
  });
  if (old) await bucket.deleteFiles({ prefix: `${old}/` });
  return { ok: true };
});

/** Every look at someone's card is recorded in KycViews. */
exports.kycPhotos = onCall({ memory: "512MiB" }, async (request) => {
  const uid = requireRole(request, STAFF);
  const personId = requireId(request.data, "targetUid");
  if (personId === uid) throw new HttpsError("permission-denied", "You cannot check yourself.");
  const identity = await identities.doc(personId).get();
  const folder = identity.data()?.folder;
  if (!folder) throw new HttpsError("not-found", "No photos.");
  await db.collection("KycViews").add({ staffId: uid, personId, at: FieldValue.serverTimestamp() });
  const bucket = getStorage().bucket();
  const photos = await Promise.all(SHOTS.map(async (shot) => {
    const [bytes] = await bucket.file(`${folder}/${shot}.jpg`).download();
    return [shot, `data:image/jpeg;base64,${bytes.toString("base64")}`];
  }));
  return Object.fromEntries(photos);
});

/** Without a reason the person is approved. */
exports.reviewKyc = onCall(async (request) => {
  const uid = requireRole(request, STAFF);
  const personId = requireId(request.data, "targetUid");
  const reason = request.data.reason ?? null;
  if (reason !== null && !REASONS.includes(reason)) throw new HttpsError("invalid-argument", "Unknown reason.");
  if (personId === uid) throw new HttpsError("permission-denied", "You cannot check yourself.");
  await db.runTransaction(async (tx) => {
    const identity = await tx.get(identities.doc(personId));
    if (identity.data()?.status !== "pending") throw refuse("failed-precondition", "decided", "Already decided.");
    tx.update(identity.ref, {
      status: reason ? "rejected" : "approved", ...(reason && { reason }),
      reviewedBy: uid, reviewedAt: FieldValue.serverTimestamp(),
    });
  });
  return { ok: true };
});
