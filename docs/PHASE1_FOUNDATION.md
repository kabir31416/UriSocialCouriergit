# Phase 1 Foundation — Roles, Security Rules & Server-Trusted Money Logic

This is the shared backend foundation for the rebuild described in the
project plan: a **React Native** app (`uri-courier-mobile`, repo to be
created) and a **Next.js admin/branch-manager panel + public website**
(`uri-courier-admin-web`, repo to be created), both talking to the
**same existing Firebase project** (`projecturi-00360`) — no database
migration, no new backend server.

It directly fixes the Critical/High findings from
`URI_COURIER_DATA_STRUCTURE.md` (Sections 18, 19, 21):
money fields trusted from the client, no role enforcement anywhere,
`Rdc`/`riderId`/`isCodPaid` logic that could never actually work, and
unrestricted PII exposure via "track by parcel ID."

## What was added in this commit

| File | Purpose |
|---|---|
| `firestore.rules` | Role-aware access control for every collection. Denies direct client writes to money fields entirely. |
| `firestore.indexes.json` | Composite indexes for the compound queries the apps will run (owner+timestamp, pointId+role, etc.) |
| `functions/index.js` (additions) | `setUserRole`, `approveUser`, `requestWithdrawal`, `decideWithdrawal`, `confirmDeliveryAndSettle`, `getParcelTrackingPublic` — see below |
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

## Money now only moves through Cloud Functions

Both new apps (mobile + admin panel) **must call these callable functions
instead of writing `balance`/`isCodPaid`/withdrawal fields directly** —
`firestore.rules` denies those writes from any client, by design:

| Function | Caller | Replaces |
|---|---|---|
| `requestWithdrawal({amount, method, phone})` | any signed-in user | `WalletActivity`'s direct `.add()` + immediate balance debit (which the legacy app never reversed on rejection — fixed here: balance only changes on approval) |
| `decideWithdrawal({requestId, decision})` | admin / branch_manager | the (missing) approval screen — legacy app had no code path that ever changed `WithdrawRequests.status` |
| `confirmDeliveryAndSettle({parcelId, status, point})` | staff, or the assigned rider | `HubActivity`/`ParcelStatusActivity`/`UriStatus`'s client-side COD and rider-balance crediting (which used the never-populated `Rdc`/`riderId` fields — this function uses `deliveryCharge`/`riderId` consistently end to end) |
| `getParcelTrackingPublic({parcelId})` | any signed-in user | `TrackActivity`'s raw document read (which exposed full sender/receiver PII to anyone who could scan/guess a parcel ID) — returns status + timeline only |
| `setUserRole({targetUid, role, pointId})` | admin only | the never-functional `isAdmin`/`role` fields |
| `approveUser({targetUid})` | admin / branch_manager | the missing `ApprovePendingUsersActivity` (declared in the old Android manifest, source never existed) — flips `users.status` from `"pending"` to `"active"` |

## Schema notes for the new apps (do this from day one, don't inherit the old bugs)

- Create H2H parcels with **`riderId: null` explicitly set** (not omitted) —
  the security rule that lets a rider claim an open job reads this field.
- Use **`deliveryCharge`** as the single field name for the delivery fee on
  both official and H2H parcels. Do not introduce a second `Rdc` field — that
  split field name is exactly the bug documented in
  `URI_COURIER_DATA_STRUCTURE.md` Section 6.2/19.
- Any Firestore **list query must include `.limit(n)` with `n <= 50`** —
  `firestore.rules` enforces this ceiling so no screen can accidentally pull
  an entire unbounded collection (the audit flagged every legacy list screen
  for doing exactly that).
- Don't write `oneSignalPlayerId` and `playerId` as two different fields for
  the same thing — pick one push-token field name and use it consistently in
  both the write path (profile/home screen) and the read path (notification
  senders).

## ⚠️ Not yet validated against a live Firebase project

I do not have Firebase CLI credentials or network access to
`firebase.googleapis.com` from this session, so **these rules and functions
have not been run through the Firestore emulator or a real deploy.** Before
relying on this in production:

```bash
firebase login
firebase emulators:start --only firestore,functions   # smoke-test rules + functions locally
firebase deploy --only firestore:rules,firestore:indexes,functions
```

`node --check functions/index.js` passes (plain JS syntax is valid) and the
two JSON config files parse correctly — that is the extent of what could be
verified here.

## Next steps (Phase 1 plan)

1. ✅ Firestore rules + indexes + money/role Cloud Functions (this commit)
2. ⬜ Create `uri-courier-mobile` (React Native) and `uri-courier-admin-web`
   (Next.js) repos — **blocked on you**: this session's GitHub integration
   can push to existing repos but cannot create new ones (`403 Resource not
   accessible by integration`). Create two empty repos under `kabir31416`
   with those names and I'll scaffold both.
3. ⬜ React Native app: auth, official parcel booking, H2H marketplace,
   tracking (via `getParcelTrackingPublic`), chat, wallet.
4. ⬜ Next.js admin panel: pending-user approval, parcel oversight, branch
   management, withdrawal decisions (via `decideWithdrawal`).
5. ⬜ Public website: landing page, public tracking, sender/rider signup.
6. ⬜ iOS build from the same React Native codebase.
