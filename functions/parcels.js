const { randomInt } = require("node:crypto");
const { FieldPath, FieldValue, Timestamp } = require("firebase-admin/firestore");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const {
  db, users, parcels, identities, lives, STAFF, refuse, CLOSED, hubOf, requireDesk, requireSignedIn, requireMember, requireRole,
  requireText, optionalText, requireId, requireMobile, requireAmount, firstName, isApproved, requireApproved, isOpen,
} = require("./lib");
const { ratesFor, moveMoney, paymentFor, isPaid, refund } = require("./money");
const { notify } = require("./notify");

const OFFICIAL_DELIVERY_CHARGE = 100;
const OPEN_FOR = 48 * 60 * 60 * 1000;
const MAX_OFFERS = 50;
const MAX_HISTORY = 200;
const MAX_CODE_TRIES = 5;

/** The code the receiver gives the rider. Only the sender can read it. */
const deliveryCodes = db.collection("DeliveryCodes");

const event = (location, uid) => FieldValue.arrayUnion({ location, at: Timestamp.now(), by: uid });

/** Money a finished delivery still has to move. The sender has paid the rider's share before the parcel left. */
const owes = (p) => ({
  cod: p.cod > 0 && p.isCodPaid !== true,
  rider: !!p.riderId && isPaid(p) && p.riderPaid !== true,
});

/** True while URI staff have something to do. Their work list is a query on this field. */
function needsStaff(p) {
  if (p.status === "Canceled") return false;
  // It came back after it was paid for: someone has to decide who gets the money.
  if (p.status === "Returned") return isPaid(p);
  // A hand to hand parcel waits for its sender to choose a rider.
  if (p.status === "Pending") return p.parcelCat === "Official";
  return p.status !== "Delivered" || owes(p).cod || owes(p).rider;
}

/** True while the sender may watch the rider on the map: from collecting the parcel until handing it over. */
const isLive = (p) => !!p.riderId && ["Picked Up", "Sent To", "Return To"].includes(p.status);

/** Saves changes, with what follows from them: who has work to do, which hub it concerns, and the live location. */
function saveParcel(tx, ref, before, updates) {
  const after = { ...before, ...updates };
  tx.update(ref, { ...updates, forStaff: needsStaff(after), hub: hubOf(after) });
  const live = lives.doc(ref.id);
  if (!isLive(after)) {
    // Nobody needs to know where the rider was once the parcel has arrived.
    if (isLive(before)) tx.delete(live);
  } else if (!isLive(before) || before.riderId !== after.riderId) {
    tx.set(live, { userId: after.userId, riderId: after.riderId });
  }
}

/** Reads the parcel and applies what `change` returns. */
const changeParcel = (docId, change) =>
  db.runTransaction(async (tx) => {
    const ref = parcels.doc(docId);
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError("not-found", "Parcel not found.");
    saveParcel(tx, ref, snap.data(), await change(snap.data(), tx));
  });

exports.createParcel = onCall(async (request) => {
  const uid = requireMember(request);
  const { data } = request;
  const { parcelCat } = data || {};
  if (!["Official", "H2h"].includes(parcelCat)) {
    throw new HttpsError("invalid-argument", "parcelCat must be Official or H2h.");
  }
  const isH2h = parcelCat === "H2h";

  const parcel = {
    parcelCat,
    userId: uid,
    receiverName: requireText(data, "receiverName", 100),
    receiverMobile: requireMobile(data, "receiverMobile"),
    deliveryDistrict: requireText(data, "deliveryDistrict", 100),
    deliveryUpazila: requireText(data, "deliveryUpazila", 100),
    deliveryAddress: requireText(data, "deliveryAddress"),
    parcelType: requireText(data, "parcelType", 100),
    weight: requireAmount(data, "weight", { min: 0.01, max: 1000 }),
    note: optionalText(data, "note"),
    cod: isH2h ? 0 : requireAmount(data, "cod"),
    deliveryCharge: isH2h ? requireAmount(data, "deliveryCharge", { min: 1 }) : OFFICIAL_DELIVERY_CHARGE,
    deliveryType: isH2h ? "Hand To Hand" : requireText(data, "deliveryType", 100),
    riderId: null,
    status: "Pending",
    offers: {},
    history: [],
    isCodPaid: false,
    riderPaid: false,
    timestamp: FieldValue.serverTimestamp(),
  };
  if (data.altPhone) parcel.altPhone = requireMobile(data, "altPhone");
  if (isH2h) {
    parcel.pickupDistrict = requireText(data, "pickupDistrict", 100);
    parcel.pickupUpazila = requireText(data, "pickupUpazila", 100);
    parcel.pickupAddress = requireText(data, "pickupAddress");
    parcel.description = optionalText(data, "description");
    parcel.parcelValue = requireAmount({ value: data.parcelValue ?? 0 }, "value");
  }
  parcel.forStaff = needsStaff(parcel);
  parcel.hub = hubOf(parcel);

  const ref = parcels.doc();
  await db.runTransaction(async (tx) => {
    const sender = await tx.get(users.doc(uid));
    if (!sender.exists) throw new HttpsError("failed-precondition", "Complete your profile first.");

    let parcelId;
    for (let attempt = 0; attempt < 5 && !parcelId; attempt++) {
      const candidate = String(randomInt(100000, 1000000));
      const clash = await tx.get(parcels.where("parcelId", "==", candidate).limit(1));
      if (clash.empty) parcelId = candidate;
    }
    if (!parcelId) throw new HttpsError("resource-exhausted", "Could not allocate a parcel ID.");

    parcel.parcelId = parcelId;
    parcel.senderName = sender.data().name || "";
    parcel.senderPhone = sender.data().phone || "";
    tx.create(ref, parcel);
    tx.create(deliveryCodes.doc(ref.id), { userId: uid, code: String(randomInt(1000, 10000)), tries: 0 });
  });

  return { ok: true, id: ref.id, parcelId: parcel.parcelId };
});

// Travelers browse here instead of reading Parcels, which holds contact details.
exports.listOpenH2hParcels = onCall(async (request) => {
  const uid = requireMember(request);
  const { pickupDistrict, deliveryDistrict } = request.data || {};

  let query = parcels
    .where("parcelCat", "==", "H2h")
    .where("status", "==", "Pending")
    .where("riderId", "==", null)
    .where("timestamp", ">", new Date(Date.now() - OPEN_FOR));
  if (pickupDistrict) query = query.where("pickupDistrict", "==", pickupDistrict);
  if (deliveryDistrict) query = query.where("deliveryDistrict", "==", deliveryDistrict);

  const snap = await query.orderBy("timestamp", "desc").limit(100).get();
  return {
    parcels: snap.docs
      .filter((d) => d.data().userId !== uid && d.data().offers?.[uid]?.status !== "rejected")
      .map((d) => {
        const p = d.data();
        return {
          id: d.id,
          parcelId: p.parcelId,
          pickupDistrict: p.pickupDistrict,
          pickupUpazila: p.pickupUpazila,
          deliveryDistrict: p.deliveryDistrict,
          deliveryUpazila: p.deliveryUpazila,
          parcelType: p.parcelType,
          description: p.description,
          weight: p.weight,
          deliveryCharge: p.deliveryCharge,
          createdAt: p.timestamp.toMillis(),
          myCharge: p.offers?.[uid]?.charge ?? null,
        };
      }),
  };
});

/** A rider asks to carry a parcel, or changes the charge they asked for. */
exports.sendOffer = onCall(async (request) => {
  const uid = requireMember(request);
  const docId = requireId(request.data, "parcelDocId");
  const charge = requireAmount(request.data, "charge", { min: 1 });
  await db.runTransaction(async (tx) => {
    const [parcel, identity, rider] = await tx.getAll(parcels.doc(docId), identities.doc(uid), users.doc(uid));
    requireApproved(identity);
    const p = parcel.data();
    if (!p || !isOpen(p) || p.offers?.[uid]?.status === "rejected") {
      throw refuse("failed-precondition", "gone", "This parcel is no longer open.");
    }
    if (p.userId === uid) throw new HttpsError("permission-denied", "This is your own parcel.");
    if (!p.offers?.[uid] && Object.keys(p.offers || {}).length >= MAX_OFFERS) {
      throw refuse("resource-exhausted", "gone", "This parcel has enough offers.");
    }
    tx.update(parcel.ref, new FieldPath("offers", uid), {
      name: firstName(rider.data()?.name), charge, status: "pending", at: Timestamp.now(),
    });
  });
  return { ok: true };
});

function requireOwnPending(p, uid) {
  if (p.userId !== uid) throw new HttpsError("permission-denied", "Only the sender can do this.");
  if (p.riderId || p.status !== "Pending") throw refuse("failed-precondition", "gone", "This parcel is no longer open.");
}

exports.rejectOffer = onCall(async (request) => {
  const uid = requireMember(request);
  const docId = requireId(request.data, "parcelDocId");
  const riderId = requireId(request.data, "requesterId");
  await db.runTransaction(async (tx) => {
    const parcel = await tx.get(parcels.doc(docId));
    requireOwnPending(parcel.data() || {}, uid);
    if (parcel.data().offers?.[riderId]) tx.update(parcel.ref, new FieldPath("offers", riderId, "status"), "rejected");
  });
  return { ok: true };
});

exports.acceptDeliveryRequest = onCall(async (request) => {
  const uid = requireMember(request);
  const docId = requireId(request.data, "parcelDocId");
  const riderId = requireId(request.data, "requesterId");
  await changeParcel(docId, async (p, tx) => {
    requireOwnPending(p, uid);
    const offer = p.offers?.[riderId];
    const [rider, rates] = await Promise.all([tx.get(users.doc(riderId)), ratesFor(tx)]);
    if (offer?.status !== "pending" || !rider.exists) throw new HttpsError("not-found", "Offer not found.");
    // The rider may have changed the charge after the sender last saw it.
    if (request.data.charge !== offer.charge) throw refuse("aborted", "changed", "The charge has changed.");
    return {
      riderId, riderName: rider.data().name || "", riderMobile: rider.data().phone || "",
      status: "Approved", deliveryCharge: offer.charge, payment: paymentFor(offer.charge, rates), offers: {}, history: event("Request accepted", uid),
    };
  });
  const { parcelId } = (await parcels.doc(docId).get()).data();
  await notify(riderId, {
    title: "আপনার প্রস্তাব গ্রহণ করা হয়েছে", body: `পার্সেল ${parcelId} আপনি নিয়ে যাবেন। প্রেরক টাকা দিলে জানিয়ে দেব, তারপর পার্সেলটি নেবেন।`,
    data: { path: `/job/${parcelId}` }, tag: `pay-${parcelId}`,
  });
  return { ok: true };
});

/** Back to the offers, as long as nothing has been paid. The sender wants someone else, or the rider cannot go after all. */
exports.cancelMatch = onCall(async (request) => {
  const uid = requireMember(request);
  const docId = requireId(request.data, "parcelDocId");
  let other;
  await changeParcel(docId, (p) => {
    if (![p.userId, p.riderId].includes(uid)) throw new HttpsError("permission-denied", "You are not part of this parcel.");
    if (p.status !== "Approved" || p.payment?.status !== "due") throw refuse("failed-precondition", "changed", "It is too late for that.");
    other = { uid: uid === p.userId ? p.riderId : p.userId, sender: uid !== p.userId, parcelId: p.parcelId };
    return { status: "Pending", history: event("Reopened", uid), riderId: null, riderName: "", riderMobile: "", payment: null };
  });
  await notify(other.uid, other.sender
    ? { title: "যাত্রী যেতে পারছেন না", body: `পার্সেল ${other.parcelId}-এর জন্য আবার যাত্রী খোঁজা হচ্ছে। নতুন প্রস্তাব এলে বেছে নিন।`, data: { path: `/parcel/${other.parcelId}` }, tag: `pay-${other.parcelId}` }
    : { title: "প্রেরক মত বদলেছেন", body: `পার্সেল ${other.parcelId} আপনাকে আর নিতে হবে না।`, data: { path: "/carry" }, tag: `pay-${other.parcelId}` });
  return { ok: true };
});

exports.editReceiver = onCall(async (request) => {
  const uid = requireMember(request);
  const updates = {
    receiverName: requireText(request.data, "receiverName", 100),
    receiverMobile: requireMobile(request.data, "receiverMobile"),
    deliveryAddress: requireText(request.data, "deliveryAddress"),
  };
  const isStaff = STAFF.includes(request.auth.token.role);
  await changeParcel(requireId(request.data, "parcelDocId"), (p) => {
    if (!isStaff && p.userId !== uid) throw new HttpsError("permission-denied", "Only the sender can do this.");
    if (p.userId !== uid) requireDesk(request, p);
    const open = isStaff ? !CLOSED.includes(p.status) : p.status === "Pending";
    if (!open) throw new HttpsError("failed-precondition", `Parcel is ${p.status}.`);
    return updates;
  });
  return { ok: true };
});

/** Accept, cancel or reopen. Progress goes through confirmDeliveryAndSettle. */
exports.setParcelStatus = onCall(async (request) => {
  const uid = requireRole(request, STAFF);
  const { status } = request.data || {};
  if (!["Pending", "Approved", "Canceled"].includes(status)) {
    throw new HttpsError("invalid-argument", "status must be Pending, Approved or Canceled.");
  }
  // The hub that accepts a booking collects it. A manager accepts for their own.
  const hub = request.auth.token.hub || optionalText(request.data, "hub", 100);
  await changeParcel(requireId(request.data, "parcelDocId"), (p, tx) => {
    requireDesk(request, p);
    if (["Delivered", "Returned"].includes(p.status) || p.status === status) throw new HttpsError("failed-precondition", `Parcel is ${p.status}.`);
    const h2h = p.parcelCat === "H2h";
    // A hand to hand parcel starts when its sender chooses a rider.
    if (h2h && status === "Approved") throw new HttpsError("failed-precondition", "The sender chooses the rider.");
    return {
      status, history: event({ Pending: "Reopened", Approved: "Approved", Canceled: "Canceled" }[status], uid),
      ...(status === "Approved" && !h2h && hub && { takenBy: hub }),
      ...(p.payment && { payment: refund(tx, p) }),
      // Waiting for a hub or a rider again, like a new one.
      ...(status === "Pending" && (h2h ? { riderId: null, riderName: "", riderMobile: "" } : { takenBy: null })),
    };
  });
  return { ok: true };
});

exports.assignRider = onCall(async (request) => {
  const uid = requireRole(request, STAFF);
  const riderName = requireText(request.data, "name", 100);
  const riderMobile = requireMobile(request.data, "phone");
  // An account sees the parcel and earns from it, so link one only if its owner is known.
  const account = (await users.where("phone", "==", riderMobile).limit(1).get()).docs[0];
  const linked = account && isApproved(await identities.doc(account.id).get()) ? account.id : null;
  await changeParcel(requireId(request.data, "parcelDocId"), async (p, tx) => {
    const rates = await ratesFor(tx);
    requireDesk(request, p);
    if (CLOSED.includes(p.status)) throw new HttpsError("failed-precondition", `Parcel is ${p.status}.`);
    if (linked && linked === p.userId) throw new HttpsError("failed-precondition", "The sender cannot be the rider.");
    return {
      riderId: linked, riderName, riderMobile, history: event("Rider Assigned", uid),
      // Riders must no longer see it as open.
      ...(p.parcelCat === "H2h" && p.status === "Pending" && { status: "Approved", offers: {}, payment: paymentFor(p.deliveryCharge, rates) }),
    };
  });
  return { ok: true, linked: linked !== null };
});

/** A branch manager answers only for their own hub. A parcel that turns up there can always be received. */
function requireOwnDesk(request, p, status, place) {
  const { role, hub } = request.auth.token;
  if (role === "admin") return;
  if (!(status === "Received In" && place === hub && p.status !== "Delivered")) requireDesk(request, p);
  const allowed = { "Picked Up": place === `From ${hub}`, "Received In": place === hub, "Sent To": place !== hub, Delivered: !place || place === `At ${hub}`, "Return To": !place };
  if (!allowed[status]) throw refuse("permission-denied", "hub", "This is not your hub.");
}

/**
 * Finds a parcel by its number for staff. Branch managers cannot read parcels
 * of other hubs, but one may arrive at their desk by mistake.
 */
exports.findParcel = onCall(async (request) => {
  requireRole(request, STAFF);
  const found = await parcels.where("parcelId", "==", requireText(request.data, "parcelId", 20)).limit(1).get();
  if (found.empty) throw refuse("not-found", "none", "No parcel with this number.");
  const { status, hub } = found.docs[0].data();
  return { id: found.docs[0].id, status, hub: hub ?? null };
});

// A hand to hand parcel was paid for before it left, so the recipient's code is
// enough to pay the rider. Money collected at the door (COD) moves only when
// uninvolved staff confirm: a sender and rider could invent an amount.
exports.confirmDeliveryAndSettle = onCall(async (request) => {
  const uid = requireMember(request);
  const { status, code } = request.data || {};
  const docId = requireId(request.data, "parcelDocId");
  const ALLOWED_STATUSES = ["Picked Up", "Received In", "Sent To", "Delivered", "Return To"];
  if (!ALLOWED_STATUSES.includes(status)) {
    throw new HttpsError("invalid-argument", `status must be one of ${ALLOWED_STATUSES.join(", ")}.`);
  }
  const place = optionalText(request.data, "point", 100);
  const isStaff = STAFF.includes(request.auth.token.role);
  const parcelRef = parcels.doc(docId);
  const codeRef = deliveryCodes.doc(docId);

  const result = await db.runTransaction(async (tx) => {
    const [[snap, codeSnap], rates] = await Promise.all([tx.getAll(parcelRef, codeRef), ratesFor(tx)]);
    if (!snap.exists) throw new HttpsError("not-found", "Parcel not found.");
    const parcel = snap.data();

    const isParty = [parcel.userId, parcel.riderId].includes(uid);
    if (!isStaff && parcel.riderId !== uid) {
      throw new HttpsError("permission-denied", "Not authorized to update this parcel.");
    }
    if (parcel.riderId !== uid) requireOwnDesk(request, parcel, status, place);
    if (["Pending", "Canceled", "Returned"].includes(parcel.status)) {
      throw new HttpsError("failed-precondition", `Parcel is ${parcel.status}.`);
    }
    if (parcel.status === "Delivered" && status !== "Delivered") {
      throw new HttpsError("failed-precondition", "Parcel is already delivered.");
    }
    if (parcel.parcelCat === "H2h" && !isPaid(parcel)) throw refuse("failed-precondition", "unpaid", "The sender has not paid yet.");
    const isNews = parcel.status !== "Delivered";
    if (isNews && (parcel.history || []).length >= MAX_HISTORY) {
      throw new HttpsError("resource-exhausted", "Too many updates.");
    }

    // The rider proves the delivery with the receiver's code. Staff who are not
    // part of the parcel answer for it themselves.
    if (status === "Delivered" && isNews && !(isStaff && !isParty)) {
      const { code: expected, tries = 0 } = codeSnap.data() || {};
      if (tries >= MAX_CODE_TRIES) return { refused: "locked" };
      if (!expected || code !== expected) {
        // Returned, not thrown: throwing would undo the count.
        if (expected) tx.update(codeRef, { tries: tries + 1 });
        return { refused: "code" };
      }
    }

    const updates = { status };
    if (place) updates.currentLocation = place;
    if (isNews) updates.history = event(`${status} ${place}`.trim(), uid);

    // Whoever gets here with "Delivered" had the code or is uninvolved staff.
    const due = status === "Delivered" ? owes(parcel) : {};
    if (due.rider) {
      moveMoney(tx, parcel.riderId, parcel.payment.riderGets, "earning", parcel.parcelId);
      updates.riderPaid = true;
    }
    if (due.cod && isStaff && !isParty) {
      const kept = Math.round((parcel.cod * rates.codCharge) / 100);
      moveMoney(tx, parcel.userId, parcel.cod - kept, "cod", parcel.parcelId);
      Object.assign(updates, { isCodPaid: true, codCharge: kept });
    }
    saveParcel(tx, parcelRef, parcel, updates);
    return { settled: !!updates.riderPaid || !!updates.isCodPaid };
  });

  if (result.refused === "locked") throw refuse("resource-exhausted", "locked", "Too many wrong codes. Staff must confirm.");
  if (result.refused) throw refuse("permission-denied", "code", "Wrong delivery code.");
  return { ok: true, status, settled: result.settled };
});

/** The sender has the parcel back. The sender says so, or staff who handed it over. Who gets a paid charge is decided by settleReturn. */
exports.confirmReturn = onCall(async (request) => {
  const uid = requireMember(request);
  await changeParcel(requireId(request.data, "parcelDocId"), (p) => {
    if (p.userId !== uid) {
      if (!STAFF.includes(request.auth.token.role) || p.riderId === uid) throw new HttpsError("permission-denied", "Only the sender or staff can do this.");
      requireDesk(request, p);
    }
    if (p.status !== "Return To") throw new HttpsError("failed-precondition", `Parcel is ${p.status}.`);
    return { status: "Returned", history: event("Returned", uid) };
  });
  return { ok: true };
});

// Open to anonymous sessions and parcel IDs are only six digits, so assume
// anyone can enumerate this: return nothing that identifies a person.
exports.getParcelTrackingPublic = onCall(async (request) => {
  requireSignedIn(request);
  const parcelId = requireText(request.data, "parcelId", 20);
  const found = await parcels.where("parcelId", "==", parcelId).limit(1).get();
  if (found.empty) throw refuse("not-found", "none", "No parcel with this tracking number.");

  const p = found.docs[0].data();
  return {
    parcelId: p.parcelId,
    parcelCat: p.parcelCat,
    status: p.status,
    currentLocation: p.currentLocation || null,
    deliveryDistrict: p.deliveryDistrict || null,
    history: (p.history || []).map(({ location, at }) => ({
      // Imported legacy entries read "Rider Assigned: <name> (<phone>)".
      location: location.startsWith("Rider Assigned") ? "Rider Assigned" : location,
      at: at.toMillis(),
    })).reverse(),
  };
});
