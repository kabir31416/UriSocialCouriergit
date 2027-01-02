const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore } = require("firebase-admin/firestore");
const { setGlobalOptions } = require("firebase-functions/v2");
const { HttpsError } = require("firebase-functions/v2/https");

initializeApp();
// The clients name the same region: src/data/firebase.ts in the mobile app and
// src/lib/firebase.ts in the admin panel. Mumbai is the closest to Bangladesh.
setGlobalOptions({ region: "asia-south1", maxInstances: 10 });

const db = getFirestore();
const auth = getAuth();
const users = db.collection("users");
const parcels = db.collection("Parcels");
const identities = db.collection("Kyc");
/** Where the rider of a parcel is now, for as long as the parcel is on its way. */
const lives = db.collection("LiveLocations");

const STAFF = ["admin", "branch_manager"];
const MOBILE = /^01[3-9]\d{8}$/;

/** An error the apps can explain: they translate `reason`, never the message. */
const refuse = (code, reason, message) => new HttpsError(code, message, { reason });

function requireSignedIn(request) {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in required.");
  return request.auth.uid;
}

function requireMember(request) {
  const uid = requireSignedIn(request);
  if (request.auth.token.firebase?.sign_in_provider === "anonymous") {
    throw new HttpsError("permission-denied", "A registered account is required.");
  }
  return uid;
}

function requireRole(request, roles) {
  const uid = requireMember(request);
  if (!roles.includes(request.auth.token.role)) {
    throw new HttpsError("permission-denied", `This action requires one of: ${roles.join(", ")}.`);
  }
  return uid;
}

function requireText(data, field, max = 500) {
  const value = data?.[field];
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new HttpsError("invalid-argument", `${field} is required (max ${max} characters).`);
  }
  return value.trim();
}

const optionalText = (data, field, max = 500) =>
  typeof data?.[field] === "string" ? data[field].trim().slice(0, max) : "";

/** A document ID or a user ID. A slash would point at another document. */
function requireId(data, field) {
  const value = requireText(data, field, 128);
  if (value.includes("/")) throw new HttpsError("invalid-argument", `${field} is not valid.`);
  return value;
}

function requireMobile(data, field) {
  const value = requireText(data, field, 20);
  if (!MOBILE.test(value)) throw new HttpsError("invalid-argument", `${field} must be 01XXXXXXXXX.`);
  return value;
}

function requireAmount(data, field, { min = 0, max = 1000000 } = {}) {
  const value = data?.[field];
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new HttpsError("invalid-argument", `${field} must be between ${min} and ${max}.`);
  }
  return value;
}

/** Before a sender and a rider agree, each sees only the other's first name. */
const firstName = (name) => (name || "").trim().split(/\s+/)[0];

const isApproved = (identity) => identity.exists && identity.data().status === "approved";

/** Carrying needs an identity that staff have approved. */
function requireApproved(identity) {
  if (!isApproved(identity)) throw refuse("failed-precondition", "kyc", "Identity not approved.");
}

/** Every hub sees a new hub delivery until one takes it. */
const ANY_HUB = "any";
/** The hub that has the parcel, that it was sent to, or that accepted the booking. Places read "From Dhaka Hub", "Dhaka Hub" or "At Dhaka Hub". */
const hubOf = (p) => (p.currentLocation || "").replace(/^(From|At) /, "") || p.takenBy || (p.parcelCat === "Official" ? ANY_HUB : null);

/** Finished for good: nothing about it can change any more, except that staff reopen a cancelled one. */
const CLOSED = ["Delivered", "Returned", "Canceled"];

/** Admins work on every parcel, branch managers on those of their own hub. The rules say the same. */
function requireDesk(request, p) {
  const { role, hub } = request.auth.token;
  if (role === "admin" || (role === "branch_manager" && hub && [hub, ANY_HUB].includes(hubOf(p)))) return;
  throw refuse("permission-denied", "hub", "This parcel is not at your hub.");
}

/** True while riders may still offer to carry it. */
const isOpen = (p) => p.parcelCat === "H2h" && p.status === "Pending" && !p.riderId;

module.exports = {
  db, auth, users, parcels, identities, lives, STAFF, refuse, CLOSED, hubOf, requireDesk, requireSignedIn, requireMember, requireRole,
  requireText, optionalText, requireId, requireMobile, requireAmount, firstName, isApproved, requireApproved, isOpen,
};
