# URI Courier: UI/UX implementation report

31 December 2026. App code: `kabir31416/uri-courier-mobile`, branch
`claude/wizardly-hopper-n10xnj`. The design follows
`URI_COURIER_PRODUCT_AUDIT_AND_UX_STRATEGY.md` (recommendations R1 to R33).

## Summary

- The whole app has been redesigned around five tabs, in Bangla with an English
  switch. The logo, brand colours, skyline and rider picture are the originals.
- Every screen works from end to end **on sample data**. Firebase is not
  connected, so nothing is saved after the app closes.
- All automated checks pass, and the Android and iOS bundles build. **It has not
  been run on a real phone.** That is the most important check left.
- It cannot be released yet. Section 7 lists what the server must provide
  first. Codes at pickup and delivery, and cancelling a parcel, matter most.

![Eight of the new screens](docs/ui-rebuild-screens.png)

## 1. What changed

| Before | Now |
| --- | --- |
| A home page of picture tiles leading to separate Sender and Rider pages | Five tabs: Home, Parcels, Carry, Inbox, Account |
| Two booking forms, one per service | One flow in four short steps. An unfinished booking is kept |
| Three places to follow a parcel, each with its own wording | One parcel page that opens with one sentence: where it is now |
| Status codes such as "Received In" | Plain words: "At Dhaka hub", "2 riders have offered" |
| English only | Bangla first, with an English switch. Districts and thanas too |
| District, then thana, from two long lists | One search that understands Bangla and English |
| Riders saw no clear next step | One button for the next step, always at the bottom |
| Staff tools mixed in with the rest | A separate Hub with work lists, visible to staff only |
| Pages went blank or did nothing when something failed | Loading, empty, error and offline states with a way forward |
| "Coming soon" buttons | Removed. Every button does something |

The journey line (two places joined by a line that fills as the parcel moves)
appears wherever a parcel does.

**Added after the first review:**

- **Delivery banner.** Home and login open with a moving scene: someone cycles a
  URI parcel past a river, a bridge and a village. It is drawn in code, so it
  adds no picture files, and it stays still for people who ask their phone for
  less motion.
- **Travel pass profile.** The account page shows a pass with the person's
  details, how much they have sent and carried, and a stamp for every district
  their parcels reached.
- **Identity check (KYC).** People photograph both sides of their NID card, take
  a selfie holding a code on paper, and name someone who knows them. Staff
  compare everything in the Hub, then approve or say what to fix. Approved
  people get "Identity checked by URI" next to their name on offers and trips.
  Photos come from the camera only, not the gallery. **Carrying requires an
  approved check**: offers, trips and chats with the sender of an open request
  stay closed until then. Sending does not need it.
- **Softer surfaces, four shortcuts on Home, and Kohinoor Bangla.** iPhones
  include that font. Android shows Hind Siliguri, from the same foundry, until
  URI has a licence and the files (`src/fonts.ts`).

**Three faults were fixed along the way:**

- A rider's own price was thrown away, and the sender's price was used.
- Tracking a stranger's parcel showed the receiver's phone number.
- Expired hand to hand requests never told the sender. Home now says so and
  offers to post again.

## 2. Screens

| Area | Screens |
| --- | --- |
| Tabs | Home, Parcels, Carry, Inbox, Account |
| Sending | Send (route, parcel, receiver, check), parcel page with offers, tracking by number, trips by riders, trip page |
| Carrying | Parcel request, carrying job, post a trip |
| Account | Login, sign up (four steps), wallet, my details, identity check, help |
| Shared | Chat, scan |
| Staff | Hub work lists, hub parcel page with label, identity checks |

These replace 27 older pages. Nothing they did was dropped, except buttons that
had no function and the "lot" field. "Lot" is still in the data, set to 1, but
people are no longer asked for it.

## 3. New components

| File | Contents |
| --- | --- |
| `src/theme.ts` | Design tokens: colours by purpose, status tones, type scale, spacing |
| `src/i18n/` | Every text in both languages, and the language switch |
| `components/ui.tsx` | Page, button, panel, chips, segments, notice, empty state, loading skeleton |
| `components/form.tsx` | Text and password fields, place search, From and To picker |
| `components/sheet.tsx` | Bottom sheet and confirmation |
| `components/parcel.tsx` | Journey line, parcel, request and trip cards, timeline, contact |
| `components/delivery-scene.tsx` | The moving banner |
| `components/kyc.tsx`, `camera.tsx` | Identity check card, photos and camera |
| `components/icon.tsx` | One outline icon set in place of picture icons |
| `lib/use-form.ts`, `use-steps.ts`, `use-action.ts` | Validation, multi-step forms, progress and error handling |
| `lib/parcel.ts`, `wallet.ts`, `send.ts` | Status wording, money and booking rules, kept apart from screens so they can be tested |

Four packages were added: an icon set, the Hind Siliguri font, on-device storage
(language, chosen hub and booking draft) and network state (offline message).

## 4. Reused

- The project structure, Expo Router and the central store
- QR code and barcode drawing, camera scanning, the phone's own date picker
- The district and thana list, sample data and data types
- Logo, skyline and rider picture

## 5. Business logic that did not change

- Field values and status names match `functions/index.js`.
- Hand to hand: the sender sets a price, riders offer, the sender chooses.
  Requests stay open for 48 hours.
- Regular parcels cost ৳100, set by the server, with optional cash on delivery.
- Money moves only when staff who are not the sender or rider confirm delivery.
- The 1% charge on withdrawals is as it was in the original app.
- Login by email or mobile number with a password. Sign up still needs an NID
  and date of birth, because the database rules do not allow adding them later.
- The Hub opens only for staff accounts.

Two rules became stricter. Before a match, both sides see only a first name and a
thana (R15). Only people with an approved identity can carry.

## 6. Incomplete features

These are in the app but use a stand-in, and must not go live as they are.

| Feature | Now |
| --- | --- |
| All data | Sample data in memory |
| Login | Accepts any well-formed details |
| Sign up and delivery codes | Always `1234`. No SMS is sent |
| Identity check | Photos stay on the phone and staff see drawn samples. The code comes from the app |
| "Forgot password" | Opens the help page |
| Delete account | Opens an email to URI |

These approved ideas were left out because no server function exists, and faking
them would mislead people:

- Pickup code (R14), notifications for offers and deliveries (R17), urgent
  deadlines (R18), cancelling by the sender (R19), ratings and claims (R23) and
  seller tools (R24)
- Parcel photos, live location and bKash payment

## 7. What the backend must provide

| Priority | Needed | Why |
| --- | --- | --- |
| Before launch | Delivery and pickup codes checked by the server | The rider can otherwise mark anything delivered |
| Before launch | Identity checks: private photo storage, one account per NID, a code chosen by the server, a log of who opened which photo, and a rule that staff cannot approve themselves | Otherwise the check mark means nothing, and ID photos could leak |
| Before launch | Refuse offers and trips from people without an approved identity (`sendRequest`, trips), and riders assigned by staff who have none | The app blocks its own buttons, but only the server can enforce the rule |
| Before launch | SMS code for sign up and password reset | Phone numbers are not verified |
| Before launch | Let a sender cancel, and close a request that was posted again | The app can only point to customer care |
| Before launch | Save value, second phone number and lot in `createParcel` | They are typed but would be lost |
| Before launch | Login by mobile number | The server cannot look up an account by phone |
| Before launch | A way to open a chat with the sender of an open request | The list rightly hides who the sender is, so the app cannot start the chat |
| Before launch | Hold money back when a withdrawal is requested | The server compares each request with the full balance, so the same money can be requested twice. The app now holds it back, but the server must too |
| Before launch | Decline an offer | There is no function for it |
| Before launch | Let staff edit receiver details | The rules allow only the sender |
| Decision | How long ID photos are kept, and who may open them | People must be told before they agree. Ask a lawyer about the current data protection rules |
| Decision | Whether the 1% charge is real | The server does not apply it |
| Decision | How URI collects the ৳100 and the rider's charge | Neither is collected today |
| Soon | A staff page for chat reports | Reports are stored, but there is no page to read them |
| Soon | Link an assigned rider to their account | The rider cannot see the job or be paid |
| Soon | Tracking without login | `getParcelTrackingPublic` requires it, so receivers without an account cannot track |

## 8. Test results

Run on the final version of the code.

| Check | Result |
| --- | --- |
| TypeScript and lint | No errors |
| Unit tests (`npm test`) | 16 of 16 passed |
| Complete user journeys in a browser | 17 of 17 passed |
| Android and iOS JavaScript bundles | Both build: 3.8 MB and 3.4 MB |
| Accessibility, 23 pages | Every button and field has a name, buttons are at least 44 px, text contrast is at least 4.5:1 |
| Text enlarged 1.5 times, 23 pages | Nothing cut off |
| Screen widths 320, 360, 412 and 834 | No page is wider than the screen |

The 17 journeys cover login and logout, sign up, the identity check from
sending photos to the first offer, its review by staff, both kinds of booking, offers,
expired requests, offering to carry, the carrying job, trips, wallet, chat,
staff work, tracking, going offline, and switching to English. They include
wrong input, the back button in the middle of a form, and a customer trying to
open the staff area.

Testing found that going back between form steps froze the app. That is fixed.
An animation library that added 0.9 MB to the Android bundle was also taken out.

**Not tested**, because this environment has no phone or emulator:

- Any real Android or iOS device
- The camera for scanning and for the identity check, the phone's date picker, and calls or email
- The on-screen keyboard, screen readers and swipe gestures
- Speed on a low-cost phone (R31), above all the moving banner
- Kohinoor Bangla on an iPhone

## 9. Remaining issues

1. Try the app on one low-cost Android phone with Expo Go before building more.
2. A person who knows the places should check the Bangla names of all districts
   and thanas. They were typed in, not taken from an official list.
3. Store release still needs a package name, signing keys and build settings
   (R12).
4. The store redraws every open screen on each change (R28). This is fine for
   sample data and should change when Firebase is connected.
5. Crash reports (R32) and automatic checks on every push (R33) are not set up.

## Next step

Connect a separate development Firebase project, starting with login, booking and
offers. Each action in `src/data/store.tsx` stands for one server call, so the
screens should need little change.
