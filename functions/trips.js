const { FieldValue, Timestamp } = require("firebase-admin/firestore");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { db, users, identities, requireMember, requireText, optionalText, requireAmount, requireApproved, firstName } = require("./lib");

const YEAR = 365 * 24 * 60 * 60 * 1000;

/** Everyone with an account can read trips, so they hold a first name and no phone number. */
exports.addRoute = onCall(async (request) => {
  const uid = requireMember(request);
  const { data } = request;
  const [identity, user] = await db.getAll(identities.doc(uid), users.doc(uid));
  requireApproved(identity);
  const at = requireAmount(data, "at", { max: Date.now() + YEAR });
  if (at < Date.now()) throw new HttpsError("invalid-argument", "at must be in the future.");

  const place = (end) => ({
    [`${end}District`]: requireText(data, `${end}District`, 100),
    [`${end}Upazila`]: requireText(data, `${end}Upazila`, 100),
    [`${end}Address`]: requireText(data, `${end}Address`, 300),
  });
  const ref = await db.collection("Routes").add({
    ...place("start"), ...place("end"), departAt: Timestamp.fromMillis(at),
    maxWeight: requireAmount(data, "maxWeight", { min: 0.01, max: 1000 }), note: optionalText(data, "note"),
    userId: uid, userName: firstName(user.data()?.name), verified: true, timestamp: FieldValue.serverTimestamp(),
  });
  return { ok: true, id: ref.id };
});
