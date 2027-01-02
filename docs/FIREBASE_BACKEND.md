# Firebase backend

> The project is `projecturi-00360`, which the old Android app used until it was
> retired. Deploying replaces that project's rules, so an old app still installed
> on a phone stops working. Everything the old app stored was test data, so the
> setup guide starts with an empty database in Mumbai.

The shared backend of `uri-courier-mobile` (Expo) and `uri-courier-admin-web`
(Next.js). Setting up a project, step by step in Bangla: `FIREBASE_SETUP_BN.md`.

## Files

| File | Contents |
|---|---|
| `functions/accounts.js` | Sign up, login by phone number, roles |
| `functions/kyc.js`, `media.js` | Identity check, and its photos on the cPanel host |
| `cpanel/` | The photo store for that host. Setup in Bangla: `CPANEL_MEDIA_BN.md` |
| `functions/parcels.js` | Booking, offers, progress, settlement, tracking |
| `functions/payments.js`, `money.js` | Paying for a parcel; every change of a wallet |
| `functions/trips.js`, `chats.js`, `wallet.js`, `notify.js` | Trips, chats, withdrawals, phone notifications |
| `functions/lib.js` | Region (`asia-south1`) and shared checks |
| `firestore.rules`, `firestore.indexes.json` | What apps may read and write directly |
| `functions/test/` | Security tests on the emulators |

## Functions

Refusals carry a `reason` in the error's details, which the apps translate.

| Function | Who | Notes |
|---|---|---|
| `register` | anyone | One account for each email, phone number and NID |
| `emailForPhone({phone, password})` | anyone | The email of a phone number, only with the right password |
| `startKyc`, `submitKyc` | registered user | The server picks the code for the selfie. Photos are JPEG in base64, up to 4 MB each |
| `kycPhotos({targetUid})` | admin, not oneself | Every call is recorded in `KycViews` |
| `reviewKyc({targetUid, reason?})` | admin, not oneself | Without a reason the person is approved |
| `createParcel` | registered user | Allocates the number, sets the regular charge (100), makes the delivery code |
| `listOpenH2hParcels` | registered user | No contact details; under 48 hours old; latest 100 |
| `sendOffer({parcelDocId, charge})` | approved identity | Again to change the charge |
| `rejectOffer`, `acceptDeliveryRequest({parcelDocId, requesterId, charge})` | sender | `charge` must be what the rider asks now |
| `cancelMatch({parcelDocId})` | sender or rider, before payment | The request opens again |
| `payForParcel({parcelDocId, method, transactionId?})` | sender | `wallet` pays at once. bKash, Nagad and Rocket need the transaction ID, which an admin checks |
| `checkPayment({paymentId, received})` | admin, not the payer | What arrived goes to the sender's wallet and the charge is taken from it. 0 means nothing arrived |
| `settleReturn({parcelDocId, riderShare})` | admin, not part of it | Shares out the charge of a parcel that came back |
| `saveMoneySettings({numbers, commission, codCharge})` | admin | Where senders pay, and what URI keeps in percent |
| `editReceiver` | sender while pending, staff until delivered | |
| `setParcelStatus({parcelDocId, status, hub?})` | staff | Pending, Approved, Canceled. The hub that accepts keeps the booking; a manager accepts for their own |
| `confirmReturn({parcelDocId})` | sender or staff, not the rider | A parcel on its way back has arrived. No money moves |
| `assignRider({parcelDocId, name, phone})` | staff | Links an account only if its identity is approved |
| `confirmDeliveryAndSettle({parcelDocId, status, point?, code?})` | assigned rider or staff | The rider needs `code` to deliver, five tries. A paid hand to hand parcel pays the rider at once. COD moves only when staff who are not the sender or rider confirm |
| `addRoute` | approved identity | |
| `openChat({parcelDocId, personId?})` | sender, rider, or approved identity on an open parcel | |
| `getParcelTrackingPublic({parcelId})` | anyone, including anonymous sessions | Status and timeline only |
| `findParcel({parcelId})` | staff | Where a parcel is, for one that reached the wrong hub |
| `requestWithdrawal`, `decideWithdrawal({requestId, decision})` | user; admin, not the requester | The amount is held until decided |
| `markWithdrawalPaid({requestId, transactionId})` | admin, not the requester | After sending the money by hand. A transaction ID counts once |
| `setUserRole({targetUid, role, pointId?})`, `approveUser` | admin | A branch manager needs `pointId`, the hub |
| `setSuspended({targetUid, suspended, reason?})` | admin, not oneself | Stops the login of an account or allows it again |
| `closeReport({reportId, note})` | admin | Notes what was done about a report from a chat |
| `sendChatNotification` | runs by itself | For each chat message, to `users.fcmToken` of the receiver |

The apps write only these directly: messages and read marks, blocks, reports,
deleting one's own trip, the phone's address for notifications, and the place of
a rider who carries a parcel.

## Data

Collections keep the names in `URI_COURIER_DATA_STRUCTURE.md`. What is new or
different from the old app:

- `Parcels.history` and `Parcels.offers` replace the `TrackingHistory` and
  `DeliveryRequests` subcollections, so one read shows a whole parcel. Old
  tracking entries have to be copied into `history` when the live data moves.
- `Parcels.forStaff` is true while staff have something to do.
- `Parcels.parcelValue` was `ParcelValue`.
- `DeliveryCodes/{parcel}`: the receiver's code, readable only by the sender.
- `Parcels.hub` is the hub that has the parcel or that it was sent to, `any` for a
  hub delivery that no hub has accepted yet, and null for a hand to hand parcel
  between people.
- `LiveLocations/{parcel}`: where the rider is now: `lat`, `lng`, `accuracy`, `at`.
  The server makes it when the parcel is collected and deletes it when the parcel
  arrives, is cancelled or is left at a hub. Only the latest place is kept. The
  sender and admins can read it, and the rider can empty it.
- `Parcels.payment` (hand to hand): `status` is due, sent, paid or settled, with
  `amount`, `commission` and `riderGets`, fixed when sender and rider agree.
- `Payments/{method_transactionId}`: one transfer, so an ID can count only once.
- `WalletLog`: every change of `users.balance`. The two must always agree.
- `Settings/money`: numbers and rates.
- `Parcels.takenBy` is the hub that accepted a booking. Status `Returned` ends a
  parcel that went back.
- `users.suspended` holds who stopped an account, when and why.
- `WithdrawRequests.paid` is false from the approval until someone has sent the
  money and entered `transactionId`.
- `Kyc/{uid}`, `KycViews`: identity checks and who looked at them.
- `Chats` have `members`, `names`, `unread` and `cleared` maps. "Delete chat"
  hides it from one person instead of deleting it for both.
- `Routes.departAt` is a time instead of text. No phone number is stored there.

## Roles

Roles are custom claims in the login token (`admin`, `branch_manager`, `rider`).
A branch manager also has `hub`. `users.role` and `users.pointId` are copies for
lists; the rules never trust them. `rider` gives no
extra rights: anyone with an approved identity can carry.

Admins see and change everything. Branch managers read and change only parcels
whose `hub` is theirs or `any`. Accounts, identity checks, withdrawals and reports
are for admins. A new role reaches an open login within an hour at most.

The first admin: in the Firebase Console, add a document to the `Admins`
collection with the person's UID (Authentication > Users) as its ID. No app can
write there. After that, admins give roles in the admin panel.

## Open items

- **SMS**: there is no gateway yet. Phone numbers are not confirmed at sign up,
  and the sender passes the delivery code on. Both need solving before launch:
  anyone can now register someone else's number.
- **Payments are checked by hand.** A payment gateway would confirm them by itself.
  Whether URI may hold this money needs an answer from Bangladesh Bank or a lawyer.
- **Push notifications** reach Android only. iPhones need an APNs key and a token
  that Firebase accepts. Offers and status changes send none yet.
- **Maps** come from OpenFreeMap, which is free but promises no uptime. To change
  it, edit `STYLE` in `src/components/map-page.ts` of the app and in
  `src/components/portal/live-map.tsx` of the admin panel.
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
npm test        # rules and functions on the emulators. Needs PHP for the photo store
npm run serve   # emulators for the apps, project demo-uri
```

For identity photos on the emulators, put any `MEDIA_KEY` and `PHOTO_KEY` in
`functions/.secret.local`, `MEDIA_URL` in `functions/.env.demo-uri`, and run
`cpanel/media` with `php -S`. See `startMedia` in the tests for the folders.

The emulators do not check indexes, so a missing one shows up only on a real
project, as `failed-precondition` in the app's log.
