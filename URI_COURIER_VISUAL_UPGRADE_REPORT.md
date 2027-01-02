# URI Courier visual upgrade report

The whole mobile app has a new look. What it does has not changed: the same
pages, actions, Firebase connection, login and texts. Nothing was removed.

![Before and after](docs/visual-upgrade-before-after.png)

The reference design gave the direction: a pale page, white cards without
borders, round buttons, drawn service pictures and one feature card on a page.
The colours, logo and wording are URI's own.

## 1. Screens upgraded

| Screen | What is new |
| --- | --- |
| Login, sign up | Form on a rounded sheet over the banner, icons in the fields, code in four boxes |
| Home | A cyclist slowly follows a winding village path past a famous place of each of the 8 divisions. Route card floats over the banner, drawn service tiles, picture cards for identity check and carrying |
| Profile | A still village scene with a person holding a parcel. The pass overlaps it |
| Send a parcel | Drawn service cards, icons for parcel types, clearer steps, calmer final check |
| Parcels | Parcel type icon, progress line and status badge on each card, floating "Send a parcel" button |
| Parcel page, tracking, carrying job, hub parcel | Status card with a soft gradient that follows the status, and an animated progress line. Delivery code shown as separate digits |
| Carry, request, trips, trip, post a trip | New route line, clear prices, verified mark, floating "Post a trip" button |
| Inbox, chat | Conversation cards, coloured initials, softer bubbles, rounded message bar |
| Wallet | Large balance on a soft lit card, icon and badge on each withdrawal |
| My details, help, identity check | Icon rows, drawing on the start page, clear result |
| Hub, identity review, scan | Same cards, badges and buttons as the rest |

## 2. Components redesigned

Buttons, icon buttons, cards, fields, chips, switches, sheets, messages, empty
states, loading placeholders, step progress, tab bar and page header.

New: floating button, code field, phone field, icon tile, invitation card, status
card, seven service pictures, corner light, and the village scenes. Gold is gone:
the route end is coral, waiting is blue and unread counts are red. All values are now
in one file. See [URI_COURIER_DESIGN_SYSTEM.md](URI_COURIER_DESIGN_SYSTEM.md).

## 3. Dependencies

None added or removed. One Kohinoor font file (150 KB) was added.

## 4. Checks

| Check | Result |
| --- | --- |
| Types and lint | No problems |
| Unit tests | 16 of 16 passed |
| Complete user journeys in a browser | 17 of 17 passed |
| Three phones on the Firebase emulators | All steps passed. Run before the later changes to colours, banners and wallet rows |
| Names, touch size (44) and text contrast, 23 pages | No problems |
| Text at 1.5 times the size | Nothing cut off |
| Widths 320, 360, 390 and 834, Bangla; 360 also in English | No page wider than the screen |
| Android and iOS bundles | Both build |

**Not tested:** no real phone or phone emulator was available. Look at these
first on a device:

1. Shadows on Android. Android 8 and older do not draw this kind, so cards there
   are plain white on the pale page.
2. The back button. Android gets the round white one, iPhone keeps its own.
3. The keyboard with the bottom button, and the delivery code field.
4. Smoothness of the Home banner on a low-cost phone. It now holds more drawings
   than before.
5. Kohinoor Bangla on an iPhone.

## 5. Remaining issues

1. **Kohinoor licence.** The app needs an app licence from Indian Type Foundry
   before release. The supplied files were also changed in a font editor. The
   SemiBold and Bold files look hollow at large sizes, so headings use Hind
   Siliguri. The font files are only in the private mobile repository.
2. **Field borders are light** (1.5:1), as in the reference. The label, icon and
   white fill also mark a field. If people have trouble finding fields in bright
   sunlight, set `field` to `#7C9196` in `theme.ts`.
3. The eight places were drawn in a simple style from general knowledge, not from
   photos. Please check that you like each one.
4. No dark theme.
