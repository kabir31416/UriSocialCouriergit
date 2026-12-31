# URI Courier design system

For the mobile app in `uri-courier-mobile`. The code is the source of truth:
`src/theme.ts` for the values, `src/components/` for the parts.

![Before and after](docs/visual-upgrade-before-after.png)

## 1. Principles

1. **One thing stands out on each page.** Either a card with soft light in
   its corners or an illustration. Everything else is quiet.
2. **White cards on a pale page.** Cards have no border and almost no shadow.
   Never put a card inside a card. Use a divider.
3. **Teal means "you can press this".** Coral marks the end of a
   route, blue means waiting, and red shows unread counts. None of them is used
   for buttons. There is no gold in the app.
4. **Status is always colour and words together.**
5. **Bangla first.** Line heights leave room for vowel signs, and every text
   may wrap.

## 2. Colours

| Role | Name in `theme.ts` | Value | Use |
| --- | --- | --- | --- |
| Primary | `primary` | `#086471` | Main buttons, links, selected items (URI teal) |
| Secondary | `secondary` | `#009797` | Progress that is done |
| Accent | `accent` | `#F0674C` | End of a route, details in illustrations |
| Main background | `page` | `#F5F7F7` | Every page |
| Secondary background | `sunken` | `#EAEFEF` | Empty tracks, quiet labels |
| Surface and card | `surface` | `#FFFFFF` | Cards, sheets, bars, fields |
| Soft teal | `tint` | `#E4F2F3` | Icon tiles, secondary buttons |
| Deep | `deep` | `#0B3039` | Short messages that float over a page |
| Behind a sheet | `scrim` | `rgba(11,33,39,.55)` | |
| Primary text | `ink` | `#0F2429` | |
| Secondary and muted text | `muted` | `#50636A` | Helper text, labels, captions |
| Text on teal, red or deep | `onPrimary` | `#FFFFFF` | |
| Divider | `line` | `#E3EAEA` | |
| Field border | `field` | `#CBD6D7` | Fields and outline buttons |
| Small shapes | `control` | `#7C9196` | Radio circles, steps not reached |
| Disabled | `disabled`, `onDisabled` | `#DFE6E7`, `#526469` | |
| Destructive, field errors, unread counts | `danger` | `#C4302B` | |

Status colours (`tones`), each with text, background and dot:

| Meaning | Name | Text | Background | Dot |
| --- | --- | --- | --- | --- |
| Success | `done` | `#1F7440` | `#E2F4E8` | `#2FA560` |
| Waiting, take care | `waiting` | `#2457A6` | `#E8F0FC` | `#3F7FDB` |
| Error | `problem` | `#B92B26` | `#FDE8E6` | `#E0483F` |
| Information, moving | `moving` | `#086471` | `#E4F2F3` | `#009797` |

`glow` holds five soft lights for the corners of the wallet card, invitations and
the status card. On the status card they follow the status: mint and sky while
moving, sky and lilac while waiting, green when done, rose when there is a
problem. Do not use them elsewhere.

Text has a contrast of at least 4.5:1 on its background, also in the corners of a
lit card.

## 3. Typography

| Style | Size / line | Weight | Use |
| --- | --- | --- | --- |
| `amount` | 36 / 48 | Bold | Wallet balance, price of a request |
| `display` | 27 / 38 | Bold | Page heading, status, parcel number |
| `title` | 21 / 31 | Bold | Sheet and empty state headings, prices in cards |
| `heading` | 17 / 26 | SemiBold | Section and card headings |
| `body` | 16 / 24 | Regular | Text |
| `strong` | 16 / 24 | SemiBold | Names, buttons, amounts in rows |
| `small` | 14 / 21 | Regular | Helper text |
| `label` | 14 / 21 | SemiBold | Field labels, badges, chips |
| `caption` | 12.5 / 19 | Regular | Time stamps |

**Fonts** (`src/fonts.ts`, `src/fonts.ios.ts`)

| | Regular | SemiBold and Bold |
| --- | --- | --- |
| Android | Kohinoor Bangla, the file you supplied | Hind Siliguri |
| iPhone | Kohinoor Bangla, part of iOS | Kohinoor Bangla SemiBold, part of iOS |

The supplied Kohinoor SemiBold and Bold files are not real weights. They are the
regular letters with a thin line drawn around them, so large text looks hollow.
Hind Siliguri comes from the same foundry and is free. With original Kohinoor
files, change two values in `src/fonts.ts`.

**Before release, URI needs an app licence for Kohinoor Bangla from Indian Type
Foundry.** Without it, use Hind Siliguri for regular text too.

## 4. Spacing, radius, size, shadow

| Token | Values |
| --- | --- |
| `space` | xs 4, s 8, m 12, l 16, xl 24, xxl 32 |
| `radius` | s 12 (icon tiles), m 16 (fields), l 22 (cards), xl 28 (sheets, feature cards), pill (buttons, chips) |
| `icon` | s 16, m 20, l 24 |
| `height` | main control 54, compact button 46, touch target 48, tab bar 66 |
| `maxWidth` | 600, so pages stay readable on tablets |

Page margin is 16. There is 24 between sections, 12 between a heading and its
content, and 12 between cards in a list.

| Shadow | Use |
| --- | --- |
| `card` | White cards on the page |
| `float` | Route card on Home, profile pass, floating button |
| `button` | Main button only |
| `bar` | Tab bar and bottom action bar |

## 5. Icons and illustrations

- **Icons:** Lucide, through `<Icon name="…" />` in `icon.tsx`. One stroke style.
  `duo` adds a soft fill. No emoji and no second icon set.
- **Icon tile:** `<IconTile>` puts an icon on a soft square in a status colour.
- **Parcel types** have their own icon through `typeIcon()`.
- **Illustrations:** `<Art name="…" />` with seven isometric drawings: parcel,
  track, bus, trip, wallet, hub, identity. Drawn in code, so they stay sharp and
  need no image files. Use them for services and empty states, not in lists.
- **Scenes:** `DeliveryScene` is the moving banner on Home and login. A cyclist
  follows a winding village path past one famous place of each division (see
  below). One round takes 84 seconds. `WaitingScene` is the still one on the
  profile page: a village, and a person holding a parcel.
- **New drawings for the scenes** go in `village.tsx` (houses, trees, animals,
  boats) and `landmarks.tsx` (famous places). They share one set of paints.

| Division | Place |
| --- | --- |
| Dhaka | Ahsan Manzil |
| Mymensingh | Clay hills and blue lake of Birishiri |
| Sylhet | Tea garden |
| Chattogram | Cox's Bazar beach with a moon boat |
| Barishal | Floating guava market |
| Khulna | Sixty Dome Mosque |
| Rajshahi | Buddhist monastery of Paharpur |
| Rangpur | Kantajew Temple |

## 6. Buttons

| Kind | Look | Use |
| --- | --- | --- |
| `primary` | Teal pill with shadow | The one main action |
| `secondary` | Soft teal | Second action inside a card |
| `outline` | White with border | Second action on the page |
| `ghost` | Text only | Cancel, minor actions |
| `danger` | Red | Cannot be undone |
| `small` | 46 high | Any kind, inside cards |
| `Fab` | Floating pill with icon and text | Main action of a list |
| `IconBtn` | `plain`, `soft`, `raised` | Back, search, chat, call |

Every button shrinks slightly when pressed. `busy` shows a spinner and blocks a
second press. `disabled` turns grey.

## 7. Components

| File | Parts |
| --- | --- |
| `ui.tsx` | `T`, `Press`, `Btn`, `IconBtn`, `Fab`, `Page`, `Row`, `Section`, `Panel`, `Divider`, `IconTile`, `LinkRow`, `Fact`, `Chips`, `Segments`, `Notice`, `Empty`, `Skeleton` |
| `form.tsx` | `Field`, `PhoneField`, `PasswordField`, `CodeField`, `PickerBox`, `PlaceField`, `PlaceSheet`, `RoutePicker`, `Labeled` |
| `parcel.tsx` | `StatusPanel`, `ParcelCard`, `JobCard`, `RequestCard`, `TripCard`, `Rail`, `Journey`, `Timeline`, `Badge`, `Contact`, `Avatar`, `Name` |
| `sheet.tsx` | `Sheet`, `Confirm`, `Choice` |
| `promo.tsx`, `kyc.tsx` | Invitation card, identity check card |
| `step-head.tsx` | Progress for forms with several steps |
| `toast.tsx` | Short message after an action, good or bad |
| `art.tsx`, `glow.tsx` | Service pictures, corner light |
| `delivery-scene.tsx`, `landmarks.tsx`, `village.tsx` | Banners and everything drawn in them |

**Field states:** normal, focused (teal border and soft ring), correct (green
tick), error (red border, icon and message). The label is always above the field.

**Motion:** press, sheet, message and progress line only. The Home banner stops
when the page is hidden and when the phone is set to reduce motion.

## 8. Theme architecture

```
fonts.ts, fonts.ios.ts  →  theme.ts  →  components/  →  app/ (screens)
```

- Screens use names from `theme.ts`. Never write a colour value or font size in a
  screen. Illustrations keep their own paint colours.
- Look for an existing component before making a new one.
- There is no dark theme. The names describe a purpose, not a colour, so a dark
  set can be added in `theme.ts`. Components would then need to read colours
  through a hook, because styles are now fixed when the app starts.
