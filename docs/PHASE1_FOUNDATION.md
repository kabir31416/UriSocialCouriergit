# Phase 1 Foundation: Roles, Security Rules & Server-Trusted Money Logic

> **Do not deploy this to `projecturi-00360` while the legacy Android app is
> in use.** The rules block access that app depends on: login by phone number,
> parcel creation, tracking, hub processing, the H2H marketplace and
> withdrawals. Develop against a separate Firebase project, then deploy to
> production and retire the old app at the same time.
>
> The live project's current rules are not in this repository. Save a copy
> from the Firebase console before replacing them.

This is the shared backend for `uri-courier-mobile` (React Native) and
`uri-courier-admin-web` (Next.js). It addresses the money, role and personal
data findings in `URI_COURIER_DATA_STRUCTURE.md`.

## What is here

| File | Purpose |
|---|---|
| `firestore.rules` | Role-aware access control for every collection. Denies direct client writes to money fields entirely. |
| `firestore.indexes.json` | Composite indexes for the compound queries the apps will run |
| `functions/index.js` | Callable functions, see below |
| `functions/test/` | Security tests, run against the Firestore emulator |
| `firebase.json` | Now points at the rules/indexes files so `firebase deploy` picks them up |

## Role model

Roles are **Firebase Auth custom claims** (`request.auth.token.role`), not a
plain Firestore field a client can edit:

- `admin` — full access; the only role that can call `setUserRole`
- `branch_manager` — hub/parcel processing, user approval, withdrawal decisions
- `rider` — no extra Firestore privilege today (any customer can also act as
  an H2H traveler in this business model); kept as a claim for future use
- *(no claim)* — default, plain customer

A matching `role` field is mirrored onto `users/{uid}` by `setUserRole` purely
for convenience (e.g., an admin-panel table that lists "all branch managers"
can query `users.where("role","==","branch_manager")`), but **the security
rules never trust that Firestore field** — they always read the custom claim.

### Bootstrapping the first admin

`setUserRole` can only be called by an existing admin — which is a
chicken-and-egg problem for the very first one. Do this once, from a trusted
machine, with the Firebase service account key for `projecturi-00360`:

```js
// bootstrap-admin.js — run once with `node bootstrap-admin.js <uid>`, then delete it.
const admin = require("firebase-admin");
admin.initializeApp({ credential: admin.credential.cert(require("./serviceAccountKey.json")) });

const uid = process.argv[2];
admin.auth().setCustomUserClaims(uid, { role: "admin" })
  .then(() => admin.firestore().collection("users").doc(uid).update({ role: "admin" }))
  .then(() => console.log("Done. This uid is now an admin."));
```

Never commit `serviceAccountKey.json` to any repository (download it fresh
from Firebase Console → Project Settings → Service Accounts, keep it local,
delete the bootstrap script after the one-time run).

## Cloud Functions

Clients cannot write parcels, balances or withdrawals directly.

| Function | Caller | Notes |
|---|---|---|
| `createParcel({parcelCat, ...})` | registered user | Allocates the parcel ID and sets the official charge (100) |
| `listOpenH2hParcels({pickupDistrict?, deliveryDistrict?})` | registered user | Marketplace view without contact details; jobs under 48 hours old |
| `acceptDeliveryRequest({parcelDocId, requesterId})` | parcel's sender | Assigns the rider and applies their proposed charge |
| `confirmDeliveryAndSettle({parcelDocId, status, point?})` | assigned rider or staff | Riders report status; wallets move only when staff who are not the sender or rider confirm `Delivered` |
| `getParcelTrackingPublic({parcelId})` | anyone, including anonymous sessions | Status and timeline only |
| `requestWithdrawal({amount, method, phone})` | registered user | Balance is unchanged until approval |
| `decideWithdrawal({requestId, decision})` | staff, not the requester | `requestId` is the Firestore document ID |
| `setUserRole({targetUid, role, pointId?})` | admin | |
| `approveUser({targetUid})` | staff | |

A rider asks for an H2H job by creating
`Parcels/{id}/DeliveryRequests/{their own uid}` with `requesterId`,
`status: "pending"`, `timestamp: serverTimestamp()` and an optional
`proposedCharge`.

## Open items

- **Existing withdrawal requests** have negative amounts and were already
  deducted from the wallet. `decideWithdrawal` refuses to approve or reject
  them; settle them by hand.
- **H2H payment:** settling credits the rider's wallet, but nothing charges the
  sender. Staff must collect that money before confirming until a payment
  method is chosen.
- **Delivery OTP** is not implemented. The legacy OTP was generated on the
  phone; a replacement must run in a Cloud Function.
- **Account approval** (`status: "pending"`) is recorded but does not yet block
  anything.
- **Leaked credentials** need rotating: the SMS API key in the legacy source,
  and the committed signing keystore. Removing them from the code is not
  enough, because they remain in git history.

## Testing

```bash
npm install -g firebase-tools   # current versions need Java 25+
cd functions && npm install && npm test
```

The tests in `functions/test/` run the rules and the parcel, settlement,
withdrawal and tracking functions against the Firestore emulator. They do not
cover `setUserRole` or `approveUser`, which were checked by hand through the
admin panel. The composite indexes and a real deployment are untested: the
emulator does not enforce indexes.
