# Firebase backend

> The project is `projecturi-00360`, which the old Android app used until it was
> retired. Deploying replaces that project's rules, so an old app still installed
> on a phone stops working. The rules used until now are not in this repository:
> save a copy, and export the data, before the first deploy.
>
> The old app wrote `users.balance` from the phone, so old balances cannot be
> trusted, and `requestWithdrawal` would accept them. Check or clear them before
> anyone can log in to the new app.

The shared backend of `uri-courier-mobile` (Expo) and `uri-courier-admin-web`
(Next.js). Setting up a project, step by step in Bangla: `FIREBASE_SETUP_BN.md`.

## Files

| File | Contents |
|---|---|
| `functions/accounts.js` | Sign up, login by phone number, roles |
| `functions/kyc.js` | Identity check and its photos |
| `functions/parcels.js` | Booking, offers, progress, settlement, tracking |
| `functions/trips.js`, `chats.js`, `wallet.js` | Trips, chats, withdrawals |
| `functions/lib.js` | Region (`asia-south1`) and shared checks |
| `firestore.rules`, `storage.rules`, `firestore.indexes.json` | What apps may read and write directly |
| `functions/test/` | Security tests on the emulators |

## Functions

Refusals carry a `reason` in the error's details, which the apps translate.

| Function | Who | Notes |
|---|---|---|
| `register` | anyone | One account for each email, phone number and NID |
| `emailForPhone({phone, password})` | anyone | The email of a phone number, only with the right password |
| `startKyc`, `submitKyc` | registered user | The server picks the code for the selfie. Photos are JPEG in base64, up to 4 MB each |
| `kycPhotos({targetUid})` | staff, not oneself | Every call is recorded in `KycViews` |
| `reviewKyc({targetUid, reason?})` | staff, not oneself | Without a reason the person is approved |
| `createParcel` | registered user | Allocates the number, sets the regular charge (100), makes the delivery code |
| `listOpenH2hParcels` | registered user | No contact details; under 48 hours old; latest 100 |
| `sendOffer({parcelDocId, charge})` | approved identity | Again to change the charge |
| `rejectOffer`, `acceptDeliveryRequest({parcelDocId, requesterId, charge})` | sender | `charge` must be what the rider asks now |
| `editReceiver` | sender while pending, staff until delivered | |
| `setParcelStatus` | staff | Pending, Approved, Canceled |
| `assignRider({parcelDocId, name, phone})` | staff | Links an account only if its identity is approved |
| `confirmDeliveryAndSettle({parcelDocId, status, point?, code?})` | assigned rider or staff | The rider needs `code` to deliver, five tries. Wallets move only when staff who are not the sender or rider confirm |
| `addRoute` | approved identity | |
| `openChat({parcelDocId, personId?})` | sender, rider, or approved identity on an open parcel | |
| `getParcelTrackingPublic({parcelId})` | anyone, including anonymous sessions | Status and timeline only |
| `requestWithdrawal`, `decideWithdrawal({requestId, decision})` | user; staff, not the requester | The amount is held until decided |
| `setUserRole`, `approveUser` | admin; staff | |

The apps write only these directly: messages and read marks, blocks, reports,
deleting one's own trip.

## Data

Collections keep the names in `URI_COURIER_DATA_STRUCTURE.md`. What is new or
different from the old app:

- `Parcels.history` and `Parcels.offers` replace the `TrackingHistory` and
  `DeliveryRequests` subcollections, so one read shows a whole parcel. Old
  tracking entries have to be copied into `history` when the live data moves.
- `Parcels.forStaff` is true while staff have something to do.
- `Parcels.parcelValue` was `ParcelValue`.
- `DeliveryCodes/{parcel}`: the receiver's code, readable only by the sender.
- `Kyc/{uid}`, `KycViews`: identity checks and who looked at them.
- `Chats` have `members`, `names`, `unread` and `cleared` maps. "Delete chat"
  hides it from one person instead of deleting it for both.
- `Routes.departAt` is a time instead of text. No phone number is stored there.

## Roles

Roles are custom claims in the login token (`admin`, `branch_manager`, `rider`).
`users.role` is a copy for lists; the rules never trust it. `rider` gives no
extra rights: anyone with an approved identity can carry.

The first admin: in the Firebase Console, add a document to the `Admins`
collection with the person's UID (Authentication > Users) as its ID. No app can
write there. After that, admins give roles in the admin panel.

## Open items

- **SMS**: there is no gateway yet. Phone numbers are not confirmed at sign up,
  and the sender passes the delivery code on. Both need solving before launch:
  anyone can now register someone else's number.
- **H2H payment**: settling credits the rider's wallet, but nothing charges the
  sender. Staff must collect that money first.
- **Push notifications**: `sendChatNotification` is ready, but the new app does
  not register for them yet.
- **Abuse**: turn on App Check before launch. `register` and `emailForPhone`
  are open to anyone.
- **Photos** are kept until a new form replaces them. How long to keep them
  after a decision is not decided.
- **Account approval** (`status: "pending"`) is recorded but blocks nothing.
- **Old withdrawal requests** have negative amounts that were already deducted.
  `decideWithdrawal` refuses them; settle them by hand.
- **Leaked credentials** need rotating: the SMS API key in the old source and the
  committed signing keystore remain in git history.

## Working on it

```bash
npm install -g firebase-tools@14   # needs Java 11 or newer
cd functions && npm install
npm test        # rules and functions on the emulators
npm run serve   # emulators for the apps, project demo-uri
```

The emulators do not check indexes, so a missing one shows up only on a real
project, as `failed-precondition` in the app's log.
