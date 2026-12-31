# URI Courier: Product Audit and UX Strategy

**Status:** for approval. No application code was changed in this phase.
**Date:** 31 December 2026

**What was inspected**

| Part | Repository | State |
|---|---|---|
| Mobile app (Expo, React Native, TypeScript) | `uri-courier-mobile` | All 27 screens and all shared code read, and run in a browser |
| Backend (Firestore rules, Cloud Functions) | `UriSocialCouriergit` | Read. Written and tested on an emulator, not deployed |
| Admin website (Next.js) | `uri-courier-admin-web` | Read |
| Original Android app (Java) | `UriSocialCouriergit/app` | Read earlier, see `URI_COURIER_DATA_STRUCTURE.md` |

**How to read this document**

| Mark | Meaning |
|---|---|
| **Confirmed** | Seen in the code, or measured in the running app |
| **From you** | You told us; it is not written in the code |
| **Assumption** | A reasonable reading that nobody has confirmed |
| **Proposal** | Our recommendation. It does not exist today |

Priorities: **P0** = needed before launch. **P1** = soon after launch. **P2** = later. **P3** = only if you choose that business direction.

**Limits of this audit**

- The app was measured in a browser at 360 × 720 px, not on a real Android phone or iPhone. The camera scanner and date picker have not been tried on a device.
- The live Firebase project was not inspected. Its data, rules and user numbers are unknown to us.
- No real users were interviewed. Usability findings come from expert review.
- Competitor websites could not be opened from our workspace. Section 9.3 uses search results only, and says so.

---

## 1. Executive Summary

**What URI Courier is.** A courier service with two products in one app:

1. **Hand to hand (H2H):** a person already travelling from one district to another carries someone's parcel for an agreed charge.
2. **Regular parcel:** URI moves a parcel through its hubs, with cash on delivery (COD).

H2H is what makes URI different. The large couriers already do regular parcels at scale.

**Where the project stands.** The mobile app is a complete clickable prototype that follows your original Android app. It has 27 screens and uses sample data only. The backend and a basic admin website exist, but the mobile app is not connected to them.

**The five most important findings**

1. **The app is organised by feature, not by what people need to do.** Home offers 14 shortcuts of equal weight, and 6 of them do nothing for a normal customer. It never shows the user's own active parcels.
2. **The money rules are not decided.** In H2H, nobody is charged but the rider is credited. In regular parcels, the ৳100 delivery charge is stored but never collected or deducted. No screen design can fix this; it needs your decision.
3. **Private details are too open.** In the prototype, anyone who types a parcel number sees the receiver's name, phone and address. The new backend already prevents this, so the screens must change to match.
4. **Several screens cannot work with the backend as they are.** Section 3.4 lists 14 gaps. One example: a rider types their own price and the app throws it away.
5. **Trust is missing at the key moment.** People hand parcels to strangers with no handover code, proof, rider verification or rating. A delivery code exists only as a demo.

**What we recommend**

- Make H2H the main product and design the app around it.
- Replace the button grid with five tabs: **Home, Parcels, Carry, Inbox, Account**.
- Give each parcel one page that answers: where is it, who has it, what happens next, what do I need to do.
- Show phone numbers and full addresses only after a sender and rider have agreed.
- Use codes at pickup and at delivery.
- Keep the teal brand and logo. Rebuild layout, type, forms, icons and states.

**What we need from you.** Eleven decisions, listed in section 18.1. Six of them block the design work.

---

## 2. Understanding URI Courier

### 2.1 The problem it solves

| Person | Problem | URI's answer | Basis |
|---|---|---|---|
| Sender with something urgent | A courier takes days, and the parcel may be medicine | Someone travelling today carries it | From you |
| Person who is travelling | The trip costs money | Earn by carrying a parcel | Confirmed by the route and charge features |
| Small seller | Needs delivery and cash collection | Regular parcel with COD | Confirmed by the COD field; the seller as a user type is an assumption |
| Receiver | Wants to know when it arrives | Tracking by parcel number | Confirmed |

### 2.2 The two services

| | Hand to hand (H2H) | Regular parcel ("Official" in the code) |
|---|---|---|
| Who carries it | A traveller, called a "rider" | URI and its hubs |
| Price | Sender suggests, rider can offer another price | Fixed ৳100 |
| COD | No (always 0) | Yes |
| Passes through hubs | Possible in the status list, not required | Yes |
| Pickup address | Asked for | **Not asked for** |
| Matching | Riders send offers, the sender accepts one | Staff approve the parcel |
| Open for | 48 hours | No limit |

### 2.3 Words used today

The same thing has several names, which confuses users.

| Thing | Names in the app now | Proposed name |
|---|---|---|
| Hand to hand | H2H, URI, "My Uri Request", "URI Parcel Services" | **Hand to hand** |
| Regular parcel | Official, Regular, Parcel | **Regular parcel** |
| Parcel number | CN#, Parcel ID, Invoice | **Parcel number** |
| Hub | Point, Hub, Current Point | **Hub** |
| A journey | Route | **Trip** |
| The person carrying | Rider | **Rider** (kept, people already know it) |

---

## 3. Existing Technical Architecture

### 3.1 System overview

```mermaid
flowchart LR
    M["Mobile app<br/>Expo, React Native"] -. "not connected yet" .-> F["Cloud Functions<br/>money, matching, status"]
    M -. "not connected yet" .-> D[("Firestore<br/>with security rules")]
    W["Admin website<br/>Next.js"] --> F
    W --> D
    V["Public tracking page"] --> F
    F --> D
    F --> N["Chat notifications (FCM)"]
    L["Original Android app"] --> P[("Live Firebase project")]
```

The new backend must not be deployed to the live project while the original app is still used, because it blocks things that app depends on (Confirmed in `docs/PHASE1_FOUNDATION.md`).

### 3.2 Mobile app facts

| Area | What exists (Confirmed) | Assessment |
|---|---|---|
| Framework | Expo SDK 58, React Native 0.88, React 19, TypeScript in strict mode | Current and sound. Keep |
| Navigation | Expo Router, one flat stack of 27 screens, no tabs | Rebuild as tabs, each with its own stack |
| State | One React context (`src/data/store.tsx`) holding everything in memory | Fine for a prototype. Everything is lost when the app closes. Replace |
| API integration | None | Missing |
| Authentication | Any text signs in; the OTP is always `1234` | Demo only |
| Roles | One demo value, `isStaff: true` | Demo only |
| Styling | `src/theme.ts` has colours, one font and one shadow | No scale for spacing, type or corner radius. Sizes are typed into each screen |
| Shared components | `ui.tsx` and `parcel.tsx`, about 15 parts | Good start. Needs labels, errors and loading states |
| Forms | Each screen keeps its own fields and checks, and shows one error at a time in a toast | Duplicated and hard to use |
| Lists | Every list draws all rows at once | Will slow down with real data |
| Notifications | None in the app | Missing |
| Language | English labels, Bangla in some errors and dialogs, fixed in the code | No way to switch |
| Dark mode | Off (light only) | Acceptable for launch |
| Tests and CI | None in this repository | Missing |
| Store setup | No Android package name, iOS bundle ID or build profile | Needed before any store build |
| Unused packages | `gesture-handler`, `reanimated` and `worklets` are not used by our code directly | Keep, the redesign will use them |
| Location list | 64 districts and thanas written from memory | **Must be replaced** with the real list from Firestore |

### 3.3 Implemented, partial, missing, duplicated, too complicated

| State | Items |
|---|---|
| **Implemented** (on sample data) | Book both parcel types, browse riders and requests, accept or reject offers, chat, tracking, rider status updates, wallet, withdraw request, staff lookup, status, rider assignment, label preview |
| **Partial** | Custom charge (asked for, then lost), delivery OTP (demo code), block user (cannot be undone), report user (only a message appears), label (shown, cannot be saved or printed) |
| **Missing** | Real login, password reset, cancel a parcel, edit or delete a trip, my trips, returns, payments, notifications, profile editing, account deletion, terms and privacy, FAQ, prices, hub list |
| **Duplicated** | My Parcel and My Request show the same H2H parcels. Track and Parcel Details are the same page. "Track your package" appears on three screens. Two routes lead to the H2H form |
| **Too complicated** | A rider needs 6 taps from Home to report anything after pickup. The H2H form has 16 fields on one page |

**Buttons that do nothing.** 17 places show "Coming soon" (18 for non-staff): 5 on Home, 2 on Sender, 2 on Rider, 5 on Profile, 1 on Support, bKash, and chat attachments. "Coverages" is the extra one for non-staff.

### 3.4 Where the app and the backend do not match

These were found by comparing the screens with `functions/index.js` and `firestore.rules`. All are Confirmed.

| # | The screen does | The backend does | Needed |
|---|---|---|---|
| 1 | Asks a rider for a custom charge, then discards it | Supports `proposedCharge` | Fix in the app |
| 2 | Asks for parcel value, lot count and a second phone (H2H) | `createParcel` ignores all three | Decide which fields matter, then store them |
| 3 | Shows the receiver's name in the request list, and the sender's phone and both addresses in the details, to any rider | Returns only districts, type, weight and charge | Redesign the page around safe information |
| 4 | Lets a rider chat with the sender before a match | Does not tell the rider who the sender is, so a chat cannot start | New function to open a chat about a request |
| 5 | Lets a sender reject an offer | No function, and the rules refuse it | New function |
| 6 | Shows name, phone and address to anyone who tracks a parcel | Public tracking returns status and timeline only | Redesign tracking |
| 7 | Pays the rider the moment the OTP is entered | Pays only after uninvolved staff confirm; no OTP exists | Decide the payment model, build the OTP on the server |
| 8 | Deducts a withdrawal at once, and shows a 1% charge | Deducts on approval, and knows nothing about 1% | Decide the fee, then make both sides agree |
| 9 | Staff can edit the receiver's name and address | Rules refuse staff edits to those fields | Decide who may edit, and until when |
| 10 | Assigns a rider by typing a name and phone | Same: the rider's account is not linked | The rider cannot see that job. Choose from real accounts |
| 11 | Signs in with email or mobile | Nobody can look up a phone number before signing in | Depends on the login decision |
| 12 | New accounts work immediately | Accounts start as `pending`, but nothing is blocked | Decide what `pending` prevents |
| 13 | Says nothing when an H2H request passes 48 hours | Hides it from riders, still `Pending` for the sender | Tell the sender, offer to repost |
| 14 | "Report" only shows a message | Reports can be stored, but the admin website has no page for them | Save the report and give staff a queue |

### 3.5 Admin website

**Works:** staff login, three queues (new users, pending parcels, withdrawals), parcel search, status updates, settlement, roles, public tracking.

**Missing:** rider assignment, label printing, scanning, hub management, district and parcel type management, reports queue, COD reports, activity history.

**Note:** a branch manager sees and changes parcels of **every** branch. Users have a `pointId` field, but nothing limits access by it.

---

## 4. Actual User Roles

The backend knows three roles besides the plain customer. Only two of them, branch manager and admin, change what a person may do.

| Role | In the code | What they can do | Used today |
|---|---|---|---|
| **Customer** | Default, no role | Send, carry, chat, track, withdraw | Yes |
| **Rider** | A `rider` role exists | **Nothing extra.** Any customer can carry an H2H parcel | Name only |
| **Branch manager** | `branch_manager` | Approve users and parcels, update status, confirm delivery, decide withdrawals | Yes, on the website |
| **Admin** | `admin` | The above, plus give roles and edit the hub, district and type lists | Yes, on the website |
| **Visitor** | Anonymous session | Public tracking only | Yes, on the website |

**People without an account**

- **Receiver.** Has a name and phone on the parcel, no login. The receiver is the one who confirms delivery, so they matter to the design.

**What you asked about that does not exist**

- **Merchant.** There is no merchant role, shop profile, bulk booking or merchant report. COD suggests that sellers use regular parcels, but that is an assumption. See decision D10.
- **URI's own delivery staff.** Not a separate role. Staff type a name and phone onto the parcel.

**Conclusion:** sender and rider are two activities of the same person, not two user types. The app should not make people "switch" between them.

---

## 5. Business Workflow Analysis

### 5.1 Hand to hand parcel

```mermaid
flowchart TD
    A["Sender posts a request<br/>with a suggested charge"] --> B["Open to riders for 48 hours"]
    B --> C["Rider sends an offer<br/>same or different charge"]
    C --> D{"Sender decides"}
    D -- Accept --> E["Status: Approved<br/>rider and charge fixed"]
    D -- "Reject (no backend yet)" --> B
    E --> F["Rider: Picked Up"]
    F --> G["Rider: Delivered<br/>OTP is a demo only"]
    G --> H["Uninvolved staff confirm"]
    H --> I["Rider's wallet is credited"]
    B -- "48 hours pass" --> X["Hidden from riders<br/>sender is not told"]
```

**Gaps:** nobody collects the money from the sender. Staff are told to collect it by hand before confirming, but in a true hand-to-hand delivery the parcel never reaches staff. Accepting an offer adds no line to the tracking history.

### 5.2 Regular parcel

```mermaid
flowchart TD
    A["Sender books<br/>charge fixed at 100 taka"] --> B["Staff approve"]
    B --> C["Picked Up"] --> D["Received In hub"] --> E["Sent To hub"] --> D
    E --> F["Delivered"]
    D --> F
    F --> G["Staff confirm<br/>full COD goes to the sender's wallet"]
    C --> R["Return To"]
    D --> R
    E --> R
```

**Gaps**

- The form does not ask where to collect the parcel, or whether the sender will bring it to a hub.
- The ৳100 charge is not shown before the sender submits.
- The full COD is credited. The delivery charge is never deducted.
- Statuses can be chosen in any order, including backwards.

### 5.3 Tracking

A six-digit number, a status and a list of events typed by staff or riders. There is no map or GPS tracking, and no expected delivery time.

### 5.4 Returns and cancellation

- **Return:** only a status name ("Return To"). There is no reason, no charge, no confirmation that the sender got it back, and no final "Returned" state.
- **Cancel:** only staff can cancel. The sender has no cancel button.

### 5.5 Money

```mermaid
flowchart LR
    COD["COD collected from receiver"] --> S["Sender wallet"]
    CH["H2H charge"] --> R["Rider wallet"]
    S --> W["Withdrawal request"]
    R --> W
    W --> ST["Staff send money by hand<br/>bKash, Nagad or Rocket"]
    Q1["Who pays the H2H charge?"] -. "undecided" .-> CH
    Q2["How does URI earn?"] -. "undecided" .-> COD
```

| Question | Today |
|---|---|
| What does URI earn on H2H? | Nothing is recorded |
| What does URI earn on regular parcels? | ৳100 is written on the parcel but never collected |
| Is there a COD fee? | The wallet screen shows 1%. The backend does not apply it |
| Is bKash connected? | No. "Pay with bKash" does nothing |
| How are withdrawals paid? | By hand, outside the app |

### 5.6 Branches and hubs

A hub is only a name. It has no address, phone, opening hours, map position or staff list. "Points" and "Coverages" on Home therefore have nothing to show yet.

---

## 6. Complete Screen Inventory

All 27 screens of the mobile app. "Height" is how many phone screens tall the page is at 360 × 720.

| # | Screen | File in `src/app` | Who | Purpose | Height | Verdict |
|---|---|---|---|---|---|---|
| 1 | Login | `login.tsx` | All | Sign in | 1 | Redesign |
| 2 | Registration | `register.tsx` | All | Create account, 6 fields and OTP | 1 | Redesign |
| 3 | Home | `index.tsx` | All | Shortcuts | 1 | Redesign |
| 4 | Sender | `sender.tsx` | Sender | Shortcuts and a chart | 1 | Remove, move its parts |
| 5 | Rider | `rider.tsx` | Rider | Shortcuts | 1 | Becomes the Carry tab |
| 6 | Add Parcel | `add-parcel.tsx` | Sender | Regular parcel form | 1.1 | Merge into one Send flow |
| 7 | Add Parcel (H2H) | `h2h-parcel.tsx` | Sender | H2H form | 1.5 | Merge into one Send flow |
| 8 | Add Route | `add-route.tsx` | Rider | Post a trip | 1 | Redesign as Post a trip |
| 9 | My Parcel | `my-parcels.tsx` | Sender | All sent parcels | 1 | Becomes the Parcels tab |
| 10 | My Uri Request | `my-requests.tsx` | Sender | H2H parcels only | 1 | Remove, use a filter |
| 11 | Available Riders | `routes.tsx` | Sender | Trips by others | 1 | Redesign, show inside Send |
| 12 | Route Details | `route/[id].tsx` | Sender | One trip | 1 | Redesign with an action |
| 13 | H2H Request | `h2h-requests.tsx` | Rider | Open requests | 1 | Move into Carry |
| 14 | H2H details | `uri/[id].tsx` | Rider | One request, send offer | 1.1 | Redesign |
| 15 | My URI Parcel | `accepted.tsx` | Rider | Accepted jobs | 1 | Move into Carry |
| 16 | Rider Portal | `rider-portal.tsx` | Rider | Update status | 1.2 | Remove, use the job page |
| 17 | Track | `track/[id].tsx` | All | Track by number | 1.1 | Redesign, hide private details |
| 18 | Parcel Details | `parcel/[id].tsx` | Sender | Same page as Track | 1.1 | Redesign as the parcel page |
| 19 | Delivery Request | `requests/[id].tsx` | Sender | Accept or reject riders | 1 | Move into the parcel page |
| 20 | Inbox | `inbox.tsx` | All | Chats | 1 | Keep as a tab, improve |
| 21 | Chat | `chat/[id].tsx` | All | Messages | 1 | Improve |
| 22 | My Wallet | `wallet.tsx` | All | Balance, withdraw | 1 | Redesign |
| 23 | Withdraw History | `payments.tsx` | All | Past withdrawals | 1 | Merge into Wallet |
| 24 | My Profile | `profile.tsx` | All | Details, links | 1 | Becomes the Account tab |
| 25 | Support | `support.tsx` | All | Call, WhatsApp, mail | 1 | Keep, small changes |
| 26 | Scan | `scan.tsx` | All | QR and barcode | 1 | Keep, improve |
| 27 | Admin Portal | `admin.tsx` | Staff | Look up and update a parcel | 1 to 2 | Redesign as Hub |

**Result:** about 24 screens (section 11.1), including new ones for ID checks, trips and the hub list, with no duplicates and no dead buttons.

---

## 7. User Journey Maps

### 7.1 Sender, hand to hand (the main journey)

| Item | Today |
|---|---|
| **Entry** | Home, then Sender, then Add Request |
| **Authentication** | Required first. Registration asks for name, birth date, NID, phone, email and password, then an OTP, then sends the user back to log in again |
| **Dashboard** | "Sender" page: a mascot, 4 shortcuts (2 dead) and a bar chart |
| **Most frequent actions** | Check a parcel, answer offers, send again |
| **Data shown** | Status, receiver, districts, charge, COD (always ৳0 for H2H) |
| **Actions available** | Book, view offers, chat, accept, reject, call |
| **Success state** | A dialog with the parcel number |
| **Error state** | One toast for 2.6 seconds, only the first mistake |

```mermaid
journey
    title Sender today: urgent medicine from Dhaka to Rajshahi
    section Book
      Find where to start on Home: 2: Sender
      Fill 16 fields on one page: 2: Sender
      See the parcel number: 4: Sender
    section Find a rider
      Wait without any notification: 1: Sender
      Open My Request, then View Request: 2: Sender
      Accept a stranger with no proof of identity: 2: Sender
    section Follow
      Read tracking as a text list: 2: Sender
      Learn that it arrived: 2: Sender, Receiver
```

The scores are our expert judgement (1 poor, 5 good), not user test results.

**Usability problems**

- The list does not say that an offer has arrived. The sender must open each parcel to check.
- "View Request" still shows after a rider has been chosen.
- Available Riders shows trips, but a sender can only call. There is no way to say "carry this parcel".
- Trips from past dates are not filtered out, and the user's own trips are listed too.

### 7.2 Rider

| Item | Today |
|---|---|
| **Entry** | Home, then Rider |
| **Dashboard** | A mascot and 4 shortcuts (2 dead) |
| **Most frequent actions** | Find a request on my way, report progress, check earnings |
| **Data shown** | Districts, receiver's name, lot, charge, time |
| **Actions available** | Post a trip, send an offer, chat, update status |
| **Success state** | Toast: "Request sent" |
| **Error state** | Toast only |

```mermaid
flowchart LR
    H[Home] --> R[Rider] --> A[Accepted] --> P["Rider Portal"] --> T["Open Transit Action"] --> S["Pick a status"] --> U["Update Tracking"] --> O["OTP dialog"]
```

**Usability problems**

- Posting a trip leads nowhere. It is never matched with requests on the same route, and the rider cannot see, edit or delete it.
- Requests have no filter. A rider going to Rajshahi scrolls past every other district.
- After sending an offer, there is no list of sent offers or their answers.
- Status is chosen from a list of five, including hub steps that do not apply to H2H.
- "Lot" and "CN#" are courier words that a traveller will not know.

### 7.3 Sender, regular parcel

**Entry:** Home, then Add Parcel. **Form:** 10 fields. **Main problems:** no price before submitting, no pickup information, no expected delivery time, "Point Delivery" does not ask which hub, and the sender cannot cancel or correct a mistake.

### 7.4 Receiver and visitor (no account)

```mermaid
flowchart LR
    A["Gets a parcel number<br/>from the sender by hand"] --> B["Opens the website"] --> C["Types the number"] --> D["Sees status and events"]
```

**Problems:** nothing sends the receiver a link. The page looks like a developer page and gives no expected time or contact.

### 7.5 Branch manager

| Item | Today |
|---|---|
| **Entry** | Website: Staff login. App: Home, then "Coverages" (a hidden and wrong label) |
| **Dashboard** | Website: three queue counts. App: an empty page asking for a parcel number |
| **Most frequent actions** | Receive parcels, send them on, confirm delivery |
| **Data shown** | Parcel, people, COD, charge |
| **Actions available** | Approve, cancel, update status, confirm and pay |
| **Problems** | One parcel at a time. No "parcels at my hub" list. Scanning exists only in the app; queues exist only on the website. The hub name is typed by hand on the website |

### 7.6 Admin

Same as branch manager, plus roles. An admin has no page for hubs, prices, districts, reports or income, so today those need direct database editing.

---

## 8. Existing UI/UX Audit

### 8.1 What works well and should be kept

- The teal brand, the U-shaped logo and the Dhaka skyline are recognisable.
- White cards on a pale background are calm and readable.
- The Bangla number keyboard is supported.
- The tracking box accepts a number or a QR scan.
- Call buttons sit next to phone numbers.
- Withdrawals are checked against the balance, and a delivery needs a code.

### 8.2 Problems across all screens

| Topic | Finding | Evidence |
|---|---|---|
| **Information hierarchy** | Everything has the same weight. Status, the most important fact, is a 13 px chip | All parcel pages |
| **Navigation clarity** | No tabs. Every task starts and ends at Home | One flat stack |
| **Visual consistency** | Four icon styles: cyan picture tiles, black glyphs, grey outlines, emoji 📦 | Home, Profile, forms, tracking |
| **Colour meaning** | Five different statuses share one green, so "rider found" looks the same as "delivered" | `statusLook` in `ui.tsx` |
| **Typography** | 13 different text sizes, from 11 to 30 px. The heading font has no Bangla letters, no # sign, and its file is a "DEMO" version | `theme.ts`, font file |
| **Spacing** | Gaps between cards of 8, 10, 12 and 20 px on different pages | Screen files |
| **Contrast** | See table 8.3 | Measured |
| **Touch targets** | Back is 40 px wide. Call icons are 26 px (extra invisible area helps). Pay with bKash is 36 px high | Measured |
| **Loading states** | None | No loading code in the app |
| **Empty states** | One grey sentence, no next step | `Empty` component |
| **Error states** | Toast only. It disappears after 2.6 seconds and does not mark the field | All forms |
| **Forms** | The hint text is the only label, so it disappears while typing | `Input` component |
| **Language** | English and Bangla mixed in one flow | Offer dialog, form errors |
| **Android and iOS** | Same Android-style toasts, dialogs and pickers on both | `ui.tsx` |

### 8.3 Colour contrast (calculated)

The usual minimum is 4.5 for normal text and 3 for large text and icons.

| Combination | Ratio | Result |
|---|---|---|
| Teal `#086471` on white | 6.84 | Pass |
| White on teal `#086471` | 6.84 | Pass |
| White on light teal `#009797` (end of the gradient) | 3.58 | Large text only |
| Grey text `#757575` on the page background | 4.35 | Just fails |
| Hint text `#8A8A8A` on white | 3.45 | Fails |
| Cyan icons `#26C6DB` on their tile | about 1.9 | Fails |

### 8.4 Screen by screen

| Screen | Works well | Outdated or confusing | Change |
|---|---|---|---|
| **Login** | Simple, branded | No password reset; the error does not say which field | One phone field, then a code (decision D4) |
| **Registration** | Checks NID and phone format | Asks for NID and birth date before showing any value; birth date is typed by hand and not checked; ends at Login | Name and phone only. Ask for ID when needed |
| **Home** | Tracking on top | 14 equal shortcuts, dead buttons, no active parcels, "Regular Parcel Services" includes Inbox and Wallet | Section 11.2 |
| **Sender** | Clear main button | An extra page between Home and the task; the chart answers no question a sender has | Remove |
| **Rider** | Clear main button | Same extra page; two of four shortcuts dead | Carry tab |
| **Add Parcel** | Short, grouped | Price hidden; third option jumps to a different form and loses what was typed | Send flow |
| **H2H form** | Grouped into three cards | 16 fields; "Lot Count" is unclear; no urgency or deadline; no price guidance | Send flow |
| **Add Route** | Native date picker | Two full addresses required for a simple trip | District, thana, date, space |
| **My Parcel** | Good card content | COD ৳0 on H2H cards; no search or filter; no offer count | Parcels tab |
| **My Uri Request** | None beyond My Parcel | Duplicate | Remove |
| **Available Riders** | Four filters | Four separate filters before the first result; past trips are shown | One From and To bar with dates |
| **Route Details** | Complete | A table of facts, no action except call | "Ask this rider" |
| **H2H Request** | Compact | Shows the receiver's name to strangers; no filter; every item says "Pending" | Route, deadline, size, pay |
| **H2H details** | Clear buttons | Reveals phones and addresses too early; "Request" is ambiguous; the custom charge takes two dialogs and is lost | "Offer to carry" sheet |
| **My URI Parcel** | One clear action | "Update" does not say what will be updated | Next step on the card |
| **Rider Portal** | Complete information | A search box to find a parcel the rider just opened; five status choices | One button for the next step |
| **Track** | Works without ownership | Shows private details and a payment button to anyone | Public view with status only |
| **Parcel Details** | QR code included | Status hidden in the corner; timeline at the bottom as plain text; "Pay with bKash" even after delivery | Section 11.4 |
| **Delivery Request** | Compare price and person | Phone visible before accepting; accept has no confirmation; three equal buttons | Offers inside the parcel page |
| **Inbox** | Parcel number next to the name | No unread mark; time without a date | Unread count, date |
| **Chat** | Call, block and report available | Delete happens without asking; block cannot be undone; the parcel is only a small number | Parcel summary on top |
| **Wallet** | Clear balance | Looks like a bank card; "Total COD Earned" is really the current balance; pending withdrawals not shown | Section 11.6 |
| **Withdraw History** | Clean | Hidden behind the word "Payments" | Merge into Wallet |
| **Profile** | Simple | NID always visible; cannot edit; 5 of 6 links dead; log out has no confirmation | Account tab |
| **Support** | Real contact channels | Large empty area on top | Compact list, link from each parcel |
| **Scan** | Reads QR and barcode | No torch, no manual entry, no message for a wrong code | Add all three |
| **Admin Portal** | All actions in one place | Opens empty; hidden under "Coverages"; actions below the fold | Hub |

---

## 9. UX Problems and Opportunities

### 9.1 The biggest problems, ranked

| Rank | Problem | Who suffers | Severity |
|---|---|---|---|
| 1 | Money flow undefined, so no honest price or wallet screen is possible | Everyone | Critical |
| 2 | Private details shown to strangers | Sender, receiver | Critical |
| 3 | No proof that a parcel was handed over | Sender, rider | Critical |
| 4 | Sender is not told about offers; H2H stops working if people do not react quickly | Sender, rider | High |
| 5 | Home does not show what needs attention | Frequent users | High |
| 6 | Dead buttons damage trust in a new brand | First-time users | High |
| 7 | Long forms, weak errors | First-time users | High |
| 8 | Trips and requests are never matched | Rider, sender | High |
| 9 | Too many taps for a rider to report progress | Rider | Medium |
| 10 | Hub work is one parcel at a time | Branch staff | Medium |

### 9.2 The biggest opportunity

URI has both sides of a market: people who need something carried and people who are travelling. Today they are two separate lists. **Connecting them is the product.** When someone posts Dhaka to Rajshahi for tomorrow, the app should at once show the riders going that way, and those riders should be told.

### 9.3 Patterns from other services

We could not open these companies' own pages. The facts below come from search results and should be checked before anyone relies on them. We take the pattern, not the look.

| Service | What was reported | Pattern worth using |
|---|---|---|
| [Pathao Parcel](https://pathao.com/?p=2084) | Choose pickup and drop-off, then a rider comes. Limits of 2 kg and 12 × 12 × 12 inches. Damage can be reported in the app | Start with From and To. State size limits and what happens if something goes wrong |
| [Pathao app](https://apps.apple.com/us/app/pathao/id1201700952) | The receiver can pay digitally, and payment is possible from the tracking link | The tracking link is a useful page for the receiver too |
| [Steadfast terms](https://steadfast.com.bd/terms-and-condition) | COD fee of 1% after deducting the delivery charge; no charge for returns; 64 districts | Say the fee clearly and deduct the delivery charge from COD. Your 1% matches the market |
| [REDX](https://images.thedailystar.net/node/3158486) | OTP for the consumer at delivery; a compensation policy for loss or damage | Delivery code and a written compensation rule |
| [DHL MyDHL+](https://www.dhlexpress.nl/en/business/services/tools/mydhl) | Users choose which events notify them | Few, meaningful notifications |
| [CarryWay](https://apps.apple.com/us/app/id6753686237) (traveller marketplace) | Filter by city, date and package type; agree on price and meeting place in chat | The same filters for the Carry tab; meeting place in chat |
| [Baymard research](https://baymard.com/blog/integrate-tracking-info) | People mainly want the expected delivery date, the carrier and the stages. A quarter of tested sites did not show the date reliably | Put the expected arrival first on the parcel page |

### 9.4 Things to avoid

- A driver-style live map. The backend stores hub names, not positions, and a fake map would mislead people.
- Points, offers and promotions on Home.
- Charts for customers. Reports belong on the admin website.

---

## 10. Recommended Navigation Architecture

### R1. Five tabs instead of a button grid

| | |
|---|---|
| **What** | Tabs: **Home, Parcels, Carry, Inbox, Account** |
| **Why** | Every task now starts from Home and goes through an extra Sender or Rider page |
| **How** | Each tab keeps its own history. A detail page opens on top. The Inbox and Parcels tabs show a badge when something needs an answer |
| **Solves** | "Where do I go for this?" and "how do I get back?" |
| **Priority** | **P0** |

```mermaid
flowchart TD
    APP([URI Courier]) --> HOME[Home]
    APP --> PAR[Parcels]
    APP --> CAR[Carry]
    APP --> INB[Inbox]
    APP --> ACC[Account]
    HOME --> SEND["Send a parcel"]
    HOME --> TRK["Track or scan"]
    PAR --> PP["Parcel page<br/>progress, offers, chat"]
    CAR --> REQ["Requests on my way"]
    CAR --> TRIP["My trips"]
    CAR --> JOB["Job page<br/>next step, codes"]
    INB --> CH[Chat]
    ACC --> WAL["Wallet"]
    ACC --> SUP["Support, prices, hubs"]
    ACC --> SET["Profile, language, privacy"]
    HOME -. "staff only" .-> HUB["Hub"]
```

**Prominent and secondary features**

| Always visible | One step away | Inside Account |
|---|---|---|
| Send, Track, active parcels, Carry, Inbox | Offers, chat, scan, wallet balance | Prices, hubs, support, FAQ, language, legal pages, log out, delete account |

**Why these five.** Sending and carrying are the two sides of the business, so each gets a tab. Wallet is important but used less often, so its balance shows on Home when it is not zero, and the full page is in Account.

### R2. A separate Hub area for staff

| | |
|---|---|
| **What** | Staff see a "Hub" card at the top of Home. It opens a separate work area. Customers never see it |
| **Why** | Today it hides under "Coverages", a customer word |
| **How** | The server decides who is staff. The Hub area has its own header, so staff always know which mode they are in |
| **Solves** | Staff find their tools; customers never meet staff screens |
| **Priority** | **P1** (the entry point itself is P0) |

---

## 11. Recommended Screen Structure

### 11.1 Target screens

| Area | Screens | Replaces |
|---|---|---|
| Start | Welcome, phone and code, your name | Login, Registration |
| Home | Home | Home, Sender, Rider |
| Send | Send flow (4 steps), booked | Add Parcel, H2H form |
| Parcels | List, parcel page | My Parcel, My Request, Delivery Request, Parcel Details |
| Track | Public tracking, scan | Track, Scan |
| Carry | Requests, request page, my trips, post a trip, job page, rider's trip page | H2H Request, H2H details, Accepted, Rider Portal, Add Route, Available Riders, Route Details |
| Inbox | List, chat | Same |
| Account | Account, wallet, verify ID, support and information | Profile, Wallet, Payments, Support |
| Hub | Scan and update, parcels at my hub | Admin Portal |

The drawings below show order and importance only. They are not the visual design.

### 11.2 Home (R3)

```text
┌──────────────────────────────┐
│ URI logo              ৳1,950 │  balance, only if not zero
│                              │
│ Where is your parcel going?  │
│ [ From: Dhaka ] → [ To:    ] │
│ [        Send a parcel     ] │  the one main button
│                              │
│ [ Track by number      ⌗   ] │
│                              │
│ Needs your answer            │
│  Medicine → Rajshahi         │
│  2 riders offered, from ৳200 │
│                              │
│ On the way                   │
│  Documents → Sylhet          │
│  ●──●──○──○  Picked up       │
│                              │
│ Going somewhere? Earn by     │
│ carrying a parcel          › │
├──────────────────────────────┤
│ Home Parcels Carry Inbox  Me │
└──────────────────────────────┘
```

| | |
|---|---|
| **What** | Home answers three questions: send something, find my parcel, what needs me |
| **Why** | 14 equal shortcuts make people search. Their own parcels are missing |
| **How** | Sections appear only when they have content. A new user sees Send, Track and one line about carrying |
| **Solves** | Slow starts for new users, extra taps for regular users |
| **Priority** | **P0** |

### 11.3 One Send flow (R4)

| Step | Asks | Notes |
|---|---|---|
| 1. Route | From and To (district, thana) | Then choose: **Hand to hand** or **Regular parcel**, each with price and expected time |
| 2. Parcel | Type, weight, optional photo. H2H: needed by when, value. Regular: COD | Weight as choices (under 1 kg, 1 to 3 kg, and so on) with an exact option |
| 3. People | Receiver's name, phone, address. Pickup address | Offer saved receivers later |
| 4. Check | Everything, the full price, what happens next | Edit any part, then confirm |

| | |
|---|---|
| **What** | One flow for both services instead of two forms |
| **Why** | The user knows where the parcel goes, not what "Official" or "H2H" means. The price must be clear before the decision |
| **How** | One topic per step, a progress mark, and a draft saved on the phone |
| **Solves** | 16 fields on one page, a hidden price, lost entries |
| **Priority** | **P0** |

The photo is a new feature and needs file storage. It can follow later without changing the flow.

### 11.4 One parcel page (R5)

```text
┌──────────────────────────────┐
│ ‹  Parcel 482915          ⋯  │
│                              │
│ On the way to Rajshahi       │  large, plain words
│ Expected today, 8 PM         │
│                              │
│ ● Booked            9:10 AM  │
│ ● Rider confirmed   9:51 AM  │
│ ● Picked up         1:51 PM  │
│ ○ Delivered                  │
│                              │
│ Abdul Karim   ID checked     │
│ [ Chat ]           [ Call ]  │
│                              │
│ Delivery code   7 3 1 9      │
│ Give it to the receiver only │
│                              │
│ To: Rokeya Begum, Boalia     │
│ Charge ৳250                  │
│ Details, label, help       › │
└──────────────────────────────┘
```

| | |
|---|---|
| **What** | One page that changes with the parcel: offers while waiting, rider and progress while moving, a receipt at the end |
| **Why** | The same parcel is now spread over four screens, and its status is the smallest thing on them |
| **How** | Status sentence first, then the timeline, the rider, the code, then details. One main button at most |
| **Solves** | "Where is it, who has it, what do I do now?" |
| **Priority** | **P0** |

**Plain words for each status**

| In the database | Hand to hand | Regular parcel |
|---|---|---|
| Pending | Waiting for a rider / 2 riders offered | Waiting for URI to accept |
| Approved | Rider confirmed | Accepted by URI |
| Picked Up | On the way | Picked up |
| Received In | not used | At Dhaka hub |
| Sent To | not used | On the way to Rajshahi hub |
| Delivered | Delivered | Delivered |
| Return To | Coming back to you | Coming back to you |
| Canceled | Cancelled | Cancelled |
| *(48 hours, no rider)* | No rider found. Post again? | not used |

The database values stay as they are. Expected time for H2H comes from the rider's trip; for regular parcels it needs a promise from you (decision D6).

### 11.5 Carry tab (R6)

```text
┌──────────────────────────────┐
│ Carry                        │
│ Your job now                 │
│  Documents → Rajshahi  ৳220  │
│  [  I have picked it up   ]  │
│                              │
│ [ Dhaka ] → [ Anywhere ] Any │
│                              │
│ Medicine · 0.4 kg      ৳350  │
│ Shahbagh → Rajpara           │
│ Needed tonight               │
│                              │
│ [ Post my trip ]             │
└──────────────────────────────┘
```

| | |
|---|---|
| **What** | One place for everything a rider does: current job, requests on the way, trips, sent offers |
| **Why** | Trips and requests are not connected, and progress takes 6 taps |
| **How** | Posting a trip filters requests for that route and date. The job card shows only the next step, so progress takes 1 tap from the Carry tab |
| **Solves** | Searching through unrelated requests, wrong status choices |
| **Priority** | **P0** |

### 11.6 Wallet (R7)

Shows, in this order: **available to withdraw**, money on the way (with the reason), one Withdraw button, then a single list of all movements with fees written out. Drop the bank-card look and the name "UriPay", because the page is a record of what URI owes the user, not a payment product.

**Priority: P0**, but only after decisions D2 and D6.

### 11.7 Hub (R8)

Scan first. After a scan, the app proposes the likely next step for that parcel at this hub ("Received in Dhaka hub") with one confirm button, then is ready for the next scan. A second view lists the parcels at my hub. **Priority: P1.**

---

## 12. Design System Recommendations

### 12.1 Direction

Calm, precise and trustworthy. White surfaces, one strong teal, large plain status sentences, very little decoration. The parcel's progress line is the visual signature that appears on Home, in lists and on the parcel page.

### 12.2 Colour (R9, P0)

**The brand colours do not change.** They get fixed jobs.

| Colour | Value | Job |
|---|---|---|
| Brand teal | `#086471` | Main buttons, active tab, links, progress |
| Light teal | `#009797` | Large shapes and the finished part of progress lines. No small text on it |
| Brand cyan | `#26C6DB` | Small accents and illustrations only, never the only sign of meaning |
| Page background | `#F3F9FF` | Page background |
| White | `#FFFFFF` | Cards, inputs, bars |

**Supporting neutrals (Proposal)**, slightly teal so they belong to the brand:

| Use | Value | Contrast |
|---|---|---|
| Main text | `#102A2E` | 14.2 on the page background |
| Secondary text | `#51666B` | 5.7 on the page background |
| Input border | `#7C9196` | 3.3 on white |
| Dividers | `#DCE6E9` | Decoration only |
| Soft teal fill | `#E3F4F5` | Teal text on it: 6.0 |

**Status colours** keep the existing pairs, all above 4.5, with stricter meaning:

| Meaning | Colour | Statuses |
|---|---|---|
| Waiting, needs an answer | Amber | Pending |
| Moving | **Teal** (was green) | Approved, Picked Up, Received In, Sent To |
| Finished well | Green | Delivered |
| Problem or going back | Red | Canceled, Return To, Rejected |

Colour always comes with words. Gradients: one place at most, never behind small text.

### 12.3 Typography (R10, P0)

| | |
|---|---|
| **What** | Replace the Mont heading font and system text with one family that has both Bangla and Latin letters. First choice: **Hind Siliguri**. Alternative: Noto Sans Bengali |
| **Why** | The current heading file has no Bangla letters or # sign. Its name says "DEMO", so its licence for a commercial app is unclear |
| **How** | Both alternatives are available as Expo packages under the open OFL licence. Compare real screens with Bangla text before the final choice |
| **Solves** | Mixed fonts, missing letters, licence risk |

| Role | Size / line height | Use |
|---|---|---|
| Status | 26 / 34, semibold | The one sentence that matters |
| Title | 20 / 28, semibold | Page titles |
| Heading | 17 / 24, semibold | Card titles |
| Body | 16 / 24 | Default text and inputs |
| Small | 14 / 20 | Secondary text. Nothing smaller, except tab labels |

Bangla letters need more line height than English, so these values are generous on purpose. The logo keeps its own lettering.

### 12.4 Space, shape, depth

- Spacing: 4, 8, 12, 16, 24, 32. Page margin 16. Space between sections 24.
- Corners: 12 for cards and inputs, full round for chips only. Buttons 12, not pills.
- Depth: a thin border instead of shadows. A shadow only on things that float (sheets, menus).
- Fewer cards: group with headings and dividers. Use a card only for something you can open.

### 12.5 Icons and pictures

- One outline icon set in one weight. Remove the cyan picture tiles, black glyphs and emoji.
- Keep the skyline on the welcome screen. Keep the mascots only for the first-time and empty screens.

### 12.6 Component list

| Group | Components |
|---|---|
| Basics | Text, Icon, Button (main, secondary, text, danger), IconButton, Chip, Badge, Divider |
| Forms | Field (label, hint, error), PhoneField, AmountField, PlacePicker, DatePicker, ChoiceCards, CodeInput |
| Feedback | Skeleton, EmptyState, ErrorState, OfflineBar, Toast, ConfirmSheet |
| Courier | StatusLine, ParcelRow, RequestRow, RoutePair, PersonRow, OfferRow, MoneyRow, ParcelCode |
| Layout | Screen, Section, Sheet, StickyAction |

---

## 13. Android/iOS Strategy

### 13.1 Shared or native (R11, P0)

| Shared on both | Follows each platform |
|---|---|
| Brand, colours, type, spacing, wording | Tab bar look and behaviour |
| All courier components and pages | Back: gesture and button on Android, swipe and top-left on iOS |
| Data, checks and business rules | Date and time picker, share sheet, permission dialogs |
| Icons inside pages | Confirmations: system alert on iOS, dialog on Android |
| | Vibration and press feedback (ripple on Android, fade on iOS) |
| | Sheets: native height, drag and close behaviour |

### 13.2 Navigation technology

Use Expo Router's **Native Tabs**, which are reported stable in SDK 58 ([release post](https://expo.dev/blog/expo-router-sdk-58-even-more-native)), with a native stack in each tab.

Points to handle, from the [documentation](https://docs.expo.dev/router/advanced/native-tabs/) as found in search:

- Android allows at most 5 tabs. We use exactly 5, so there is no room for a sixth.
- Android may colour the bar from the phone's wallpaper. We must set brand teal ourselves.
- Tabs should not be added or removed while the app runs. This is another reason for keeping Hub outside the tab bar.
- Scroll-to-top has limited support for some lists. **Test this first**; if it causes trouble, switch to the standard JavaScript tabs, which look less native but are flexible.

### 13.3 Screen sizes

- Design for 360 px wide, check at 320 and 412, and with text enlarged to 200%.
- On tablets, limit content to about 600 px in the centre. No separate tablet layout for launch.
- Respect safe areas on every page, including the sticky button.

### 13.4 Design tokens and code structure

```text
src/
  app/            routes only, thin files
    (auth)/  (tabs)/home  parcels  carry  inbox  account   hub/
  features/       parcels, carry, chat, wallet, hub, auth
  ui/             the components in 12.6
  theme/          tokens: raw values → meaning → component
  data/           Firebase calls, types, caching
  i18n/           bn, en
```

Tokens have two layers: raw values (`teal.700`) and meaning (`action.primary`, `text.muted`, `status.moving`). Screens may use only the second. That also makes dark mode possible later.

### 13.5 Store requirements (R12, P0 for release)

| Requirement | Today | Source |
|---|---|---|
| Delete account inside the app, plus a web link for Google Play | "Coming soon" button | [Google Play](https://support.google.com/googleplay/android-developer/answer/13327111), [Apple](https://developer.apple.com/app-store/review/guidelines/) 5.1.1(v) |
| For chat: a way to filter bad content, report it, block people, and published contact details | Block and report exist as demos | Apple 1.2 |
| Payment for a delivery is not an in-app purchase | bKash is allowed in principle | Apple 3.1.3(e) |
| Privacy policy | "Coming soon" button | Both stores |

We read part of the Apple page directly; the rest comes from summaries. Check the live text before submitting.

---

## 14. Feature and Interaction Improvements

### R13. Decide on offers with confidence (P0)

| | |
|---|---|
| **What** | Offers appear on the parcel page: person, ID checked or not, trip time, price. "Accept" opens a short confirmation |
| **Why** | Accepting ends the search and fixes the price, but today it is one tap among three equal buttons |
| **How** | Sort by earliest arrival, with price clearly shown. Rejecting is a quiet secondary action. The rider's own price is one field in one sheet, already filled with the sender's price |
| **Solves** | Wrong taps, lost custom prices, no basis for choosing |

### R14. Codes at pickup and delivery (P0)

| | |
|---|---|
| **What** | The rider enters a code from the sender at pickup, and a code from the receiver at delivery |
| **Why** | It protects both sides. Now nobody can prove when the parcel changed hands |
| **How** | The server creates and checks the codes, limits wrong attempts, and logs the time. The sender sees the delivery code in the app and passes it on; an SMS to the receiver is an option |
| **Solves** | Disputes, false "delivered" reports |

This needs new backend work. The original app created its code on the phone, which can be bypassed.

### R15. Contact details only after a match (P0)

| Moment | The other side sees |
|---|---|
| Before a match | First name, ID checked, thana and district, chat |
| After the sender accepts | Phone, and the full address needed for the next step |
| After delivery | Chat for 7 days, then closed (number to be agreed) |
| Public tracking | Status, events and destination district only |

**Why:** names, phones and home addresses of private people are visible to strangers. **Solves:** harassment, scams and deals outside the app. **Note:** your brief says that senders should be able to contact riders on a route. They still can, through chat, from the first moment.

### R16. Match trips with requests (P0 simple, P1 full)

- **P0:** after posting, a sender sees riders going the same way and taps "Ask to carry" (this needs a new backend function). After posting a trip, a rider sees requests on that route.
- **P1:** a notification when a new match appears.
- Trips in the past disappear. Riders can edit or cancel their trips.

### R17. Notifications that matter (P0)

Four at launch: a new offer, your offer was accepted, parcel picked up or delivered, new message. Later: 6 hours left without a rider, withdrawal decided. Ask for permission when the first parcel is posted and explain why, not at first launch. The backend has only the chat notification today.

### R18. Urgent requests with a deadline (P1)

You described urgent medicine as a main use. Add "Needed by" to H2H requests, show it on the request card and sort by it. A paid "urgent" level is a separate business decision and is not recommended for launch.

### R19. Cancel, expire and return (P1, cancel is P0)

| | |
|---|---|
| **Cancel** | The sender can cancel until pickup, with a reason. Other side is told |
| **Expire** | At 48 hours the sender is asked to post again, perhaps with a higher charge |
| **Return** | A reason, who pays, and a final "Returned" state confirmed by the sender |

### R20. Light sign-up, ID when it matters (P0)

| | |
|---|---|
| **What** | Phone, code, name. Ask for NID only before someone carries a parcel or withdraws money |
| **Why** | Asking for national ID and birth date first drives away someone with one urgent parcel, and storing them creates risk |
| **How** | "Verify your ID" page in Account. Staff approve on the website. Store the ID separately with tighter access |
| **Solves** | Drop-off at registration; gives "ID checked" a real meaning |

### R21. Remove every dead button (P0)

If it does not work, it is not shown. Each item comes back when it is real: prices, hubs, FAQ and legal pages are content and can be ready for launch. Add Money and Summary should not return unless there is a clear need.

### R22. Bangla and English (P0)

All text in language files. Bangla by default, English by one switch in Account and on the welcome screen. Never both in one sentence. A native speaker should review the final wording.

### R23. Trust after delivery (P2)

Rating after completed deliveries, number of completed trips, and a written rule for lost or damaged parcels. The rule itself is needed at launch, because people will ask on the first day.

### R24. Tools for sellers (P3)

Bulk booking, saved products, pickup schedules and COD reports are what merchant couriers compete on. None of it exists here. Do not start until H2H works, unless decision D10 says otherwise.

---

## 15. Accessibility and Usability

### R25. Standards for every screen (P0)

| Topic | Rule |
|---|---|
| **Touch** | At least 48 × 48 on Android and 44 × 44 on iOS, with 8 between targets |
| **Text** | Works at 200% system text size without cutting words |
| **Contrast** | 4.5 for text, 3 for icons and input borders |
| **Meaning** | Never by colour alone |
| **Screen reader** | Each list row is read as one sentence: "Medicine to Rajshahi, 2 riders offered" |
| **Focus** | After an error, move to the first field with a problem |
| **Motion** | Respect the system's reduced motion setting |
| **Words** | Short, everyday words. No CN#, lot, transit action or invoice |

### R26. Form rules (P0)

- A visible label above every field. The hint is an example, not the label.
- Check a field when the user leaves it, and show the message under it. Keep it until it is fixed.
- The right keyboard for each field. Accept Bangla numbers (already works, keep).
- Phone: accept `+880`, spaces and dashes, then clean it up. Today `+8801…` is refused.
- The main button stays visible above the keyboard and shows progress while sending. It cannot be pressed twice.
- Keep a draft if the app closes.

### R27. States for every page (P0)

| State | Rule |
|---|---|
| Loading | Grey shapes of the real layout, not a spinner on an empty page |
| Empty | One sentence and one next step |
| Error | What happened, in plain words, and "Try again" |
| Offline | A thin bar on top. Saved parcels stay readable. Sending waits and says so |
| Success | Show the result on the page. A toast only for small things |

Riders on highways lose signal, so offline behaviour is a main case for URI, not an exception.

---

## 16. Performance Considerations

| # | What | Why | How | Priority |
|---|---|---|---|---|
| R28 | Real data layer | One shared state redraws every screen on any change and forgets everything on close | A typed data module per feature, live updates only for the open page, a local cache for offline reading | P0 |
| R29 | Lists that load in pages | All rows are drawn at once | A recycling list and 20 rows at a time | P0 |
| R30 | Light images and fonts | Many buyers use low-cost phones and mobile data | Vector icons instead of picture tiles, only the font weights in use, compressed photos before upload | P1 |
| R31 | Measured start time | No numbers from a real phone exist | Test release builds on one low-cost Android phone. Suggested goal: usable Home within 3 seconds | P1 |
| R32 | Crash reports and basic events | Without them, problems after launch are invisible | A crash tool, plus events for booking started, booked, offer, accepted, delivered. No personal data in events | P0 |
| R33 | Tests and automatic checks | The app repository has none | Type check and lint on every push, tests for money, status and forms, one full booking test | P0 |

Motion: only to explain change, for example the progress line moving forward or a sheet opening. About 200 ms, nothing that loops.

---

## 17. Priority-Based Improvement Roadmap

Each phase ends with something you can open and approve. Dates depend on the decisions in section 18, so none are promised here.

```mermaid
flowchart LR
    P0["0. Decisions<br/>section 18.1"] --> P1["1. Foundation<br/>tokens, components, tabs, language"]
    P1 --> P2["2. Core journeys<br/>send, parcel, carry, inbox"]
    P2 --> P3["3. Real data<br/>login, Firebase, codes, notifications"]
    P3 --> P4["4. Release<br/>legal pages, tests, store builds"]
    P4 --> P5["5. Improve<br/>hub, returns, matching, ratings"]
```

| Phase | Work | Recommendations | You approve |
|---|---|---|---|
| **0. Decisions** | Answer D1 to D11 | | The answers |
| **1. Foundation** | Tokens, fonts, components, five tabs, language files, automatic checks | R1, R9, R10, R11, R22, R25, R26, R27, R33 | Visual direction on 3 real screens: Home, parcel page, Send |
| **2. Core journeys** | Home, Send, Parcels, Carry, Inbox, Account on sample data | R3 to R6, R13, R15, R16 (simple), R20, R21 | The full clickable flow |
| **3. Real data** | Separate development Firebase project, login, close the 14 gaps in 3.4, codes, notifications, cancel, wallet | R7, R14, R17, R19 (cancel), R28, R29, R32 | Real parcel sent between two phones |
| **4. Release** | Account deletion, privacy, terms, prohibited items, real district list, tests on real phones, Android store build | R12, R31 | Release |
| **5. Improve** | Hub scanning, returns, match alerts, deadlines, ratings, iOS release | R2, R8, R18, R19, R23, R30 | Each item |

**Website work that belongs to phase 3 or 4:** hub list, rider assignment from real accounts, label printing, reports queue, and limiting branch managers to their own branch.

**What we would leave out of the first release:** live map, merchant tools, dark mode, tablet layout, add money, loyalty.

---

## 18. Questions and Uncertainties

### 18.1 Decisions needed from you

**These six block the design:**

| # | Question | Our recommendation | Why |
|---|---|---|---|
| **D1** | Which service leads? | **Hand to hand first**, regular parcel second, in one Send flow | It is what others do not offer, and it does not depend on many hubs |
| **D2** | Who pays for H2H, how, and what does URI earn? | At launch: the **sender pays the rider directly in cash**, the app records the agreed price, no wallet credit. Later: bKash payment held by URI until the delivery code, minus a commission | Holding money needs a payment provider, refunds and legal advice. This choice means no H2H income at first |
| **D3** | When are phone numbers visible? | **After the sender accepts.** Chat from the start | Protects private people, and still lets them talk |
| **D4** | How do people log in? | **Phone number and SMS code.** Staff keep email and password on the website | Everyone knows their number; no password to forget. SMS costs money per login |
| **D5** | Who must prove their identity? | Anyone can send. **Carrying needs an approved NID** | The rider holds someone else's property |
| **D6** | Regular parcel: what is the price, is it deducted from COD, how does URI get the parcel, how long does it take? | Deduct charge and 1% from COD, and show both before booking. Start with drop-off at a hub if there is no pickup team | We cannot show an honest price or time without this |

**These five can follow, but are needed before release:**

| # | Question | Our recommendation |
|---|---|---|
| **D7** | Main language? | Bangla by default with an English switch |
| **D8** | Do you approve the five tabs and the visual direction? | Yes, then confirm on three real screens |
| **D9** | Is the original app on Google Play, with users? | If yes, we must keep its ID (`com.zerodevs.projecturi`) and signing key to update it. If no, choose a new ID |
| **D10** | Are merchants a customer group for the first release? | No. Revisit after H2H works |
| **D11** | Licence, prohibited items and compensation: what is in place? | Get legal advice now. See 18.2 |

### 18.2 Legal points to check (not legal advice)

- Courier businesses in Bangladesh appear to need a licence, and a list of prohibited goods exists in schedule 6 of the 2013 rules ([rules](https://de.slideshare.net/ogrlegal/mailing-operator-and-courier-service-rules-2013), [report](https://www.thefinancialexpress.com.bd/trade/courier-service-companies-to-be-punished-for-unlicensed-operations-1607054695)). We found nothing on how this applies to travellers carrying parcels, and could not open the law itself.
- Ask separately about **medicine**, because it is one of your main examples.
- Ask what is allowed when URI holds customers' money in a wallet.
- Ask how NID data must be stored.

### 18.3 Things we could not confirm

| Unknown | Why it matters |
|---|---|
| Rules and data in the live Firebase project | Needed before moving to the new backend |
| Number of real users and parcels | Decides whether old data must be moved |
| Hub list, staff and opening hours | Needed for Hub and for "Point Delivery" |
| Meaning of "Lot" | We suggest removing it |
| Whether support numbers in the app are active | They come from the original app |
| Licence of the Mont font | Replaced if you accept R10 |
| Behaviour on real phones | Needs a test on your devices |

### 18.4 Assumptions we made

- One person may both send and carry.
- Most customers use Android phones and read Bangla more easily than English.
- Receivers will not install the app.
- H2H parcels normally go from person to person without entering a hub.

Tell us if any of these is wrong, because each one shapes the design.

---

## 19. Final Product Recommendations

1. **Be the hand-to-hand courier.** One clear idea is easier to build, explain and trust than a small copy of a large courier.
2. **Decide the money first.** Price, fee and payment appear on almost every main screen.
3. **Design for the moment of handover.** Verified rider, code at pickup, code at delivery. That is the product's promise.
4. **Show the parcel, not the menu.** Home and the parcel page should answer the question before the user looks for a button.
5. **Protect people by default.** Phones and addresses stay private until both sides agree.
6. **Show only what works.** 17 buttons that lead nowhere cost more trust than missing features do.
7. **Keep the brand, rebuild the rest.** Teal, logo and skyline stay. Type, icons, forms and layout change.
8. **Build once for both platforms.** Shared pages and brand; native tabs, back, pickers and dialogs.

**Next step after approval:** design three real screens (Home, Send, parcel page) in the new direction with Bangla text, and have you approve those before anything else is built.

No code will be changed until you approve.

---

## Sources

The app and backend facts come from the repositories listed at the top. External facts come from search results; apart from part of Apple's page, the original pages were not opened.

- Pathao: [blog](https://pathao.com/?p=2084), [app listing](https://apps.apple.com/us/app/pathao/id1201700952)
- Steadfast: [terms](https://steadfast.com.bd/terms-and-condition)
- REDX: [The Daily Star](https://images.thedailystar.net/node/3158486)
- DHL: [MyDHL+](https://www.dhlexpress.nl/en/business/services/tools/mydhl)
- CarryWay: [app listing](https://apps.apple.com/us/app/id6753686237)
- Baymard: [tracking research](https://baymard.com/blog/integrate-tracking-info)
- Expo: [Native Tabs](https://docs.expo.dev/router/advanced/native-tabs/), [SDK 58 router post](https://expo.dev/blog/expo-router-sdk-58-even-more-native)
- Google Play: [account deletion](https://support.google.com/googleplay/android-developer/answer/13327111)
- Apple: [review guidelines](https://developer.apple.com/app-store/review/guidelines/)
- Touch size and contrast: [Android accessibility](https://support.google.com/accessibility/android/answer/7101858), [WCAG target size](https://www.w3.org/WAI/WCAG21/Understanding/target-size.html)
- Bangladesh courier rules: [2013 rules](https://de.slideshare.net/ogrlegal/mailing-operator-and-courier-service-rules-2013), [The Financial Express](https://www.thefinancialexpress.com.bd/trade/courier-service-companies-to-be-punished-for-unlicensed-operations-1607054695)
