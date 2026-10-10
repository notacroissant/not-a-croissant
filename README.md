# Not a Croissant™ — Next.js + Firebase + Stripe

Full implementation of the [HANDOFF.md](./HANDOFF.md) package: the public marketing
site **and** the customer portal (shop, cart, checkout, live order tracking, account)
plus the **obrador** admin panel — with real auth, database, payments, and realtime.

Built faithfully from the prototypes (`Portal Cliente.dc.html`, `Not a Croissant Website.dc.html`):
same design tokens, copy, catalog, prices, and the `received → baking → ready → delivered`
order flow.

## Stack

| Concern | Choice |
|---|---|
| Framework | **Next.js 15** (App Router, TypeScript) — deploy on Vercel |
| Auth | **Firebase Auth** — email/password, Google, Apple |
| Database | **Firebase Firestore** — `users`, `products`, `orders` (+ `subscribers`, `preorders`, `counters`) |
| Realtime | Firestore `onSnapshot` — admin advances status → customer sees it live |
| Payments | **Stripe** Payment Element (card + Apple Pay + Google Pay) + webhook; **Zelle** = offline, customer uploads a receipt photo and the admin verifies |
| Email (optional) | **Resend** — order confirmation, status changes, payment confirmed, newsletter welcome |

## Project layout

```
src/
  app/
    page.tsx                 Public marketing site (hero, story, process, order, FAQ, footer)
    login/page.tsx           Auth screen (login / signup / Google / Apple)
    app/                     Protected portal  (/app/*)
      layout.tsx             Auth guard + mobile app shell + tab bar
      page.tsx               Shop (catalog + cart steppers)
      checkout/page.tsx      Fulfillment + New York lead time + Stripe / Zelle (receipt upload)
      confirm/page.tsx       Success screen
      orders/page.tsx        My orders — live progress + "Repetir" + Zelle receipt upload
      account/page.tsx       Editable profile (name/phone/pickup) + notices
      admin/page.tsx         Obrador panel (role-gated) — tabs: Horneada · Ventas · Pagos · Catálogo
    api/
      orders/route.ts        Create order (server-computed total) + Stripe PaymentIntent
      stripe-webhook/route.ts  payment_intent.succeeded → mark order paid
      ensure-admin/route.ts  Promote ADMIN_EMAILS accounts to role=admin
      newsletter/route.ts    Newsletter capture
      preorder/route.ts      Marketing pre-order form capture
  components/                Faq, NewsletterForm, PreorderForm, portal/TabBar, portal/StripePayment
  context/                   AuthContext, CartContext
  lib/                       catalog, types, format, stripe, firebase/{client,admin}
firestore.rules              Security rules (customers see own orders; admins advance status)
scripts/seed.mjs             Seed products + order counter
```

## Ordering lead time

New customer reservations require **24 elapsed hours before the selected day
starts in `America/New_York`**. The current morning/midday choices are preferences
without configured clock times, so midnight is a conservative cutoff, not an
appointment. This can make the next calendar day unavailable even when a later
hour that day would be more than 24 hours away.

The public calendars, checkout, inquiry form and weekly subscription generation
use the same cutoff. The server checks again inside the reservation transaction.
The calculation handles New York daylight saving changes and includes the exact
24-hour boundary. Open forms refresh their dates at the cutoff and on return to
the tab. Retrying an identical submitted request recovers its existing result;
confirming or paying an existing order does not start a new 24-hour wait.

## Setup

### 1. Install

```bash
npm install
```

### 2. Firebase

1. Create a project at <https://console.firebase.google.com>.
2. **Build → Authentication → Sign-in method**: enable **Email/Password**, **Google**, and **Apple**.
   (Apple also needs an Apple Developer Services ID — see Firebase docs. Google works out of the box.)
3. **Build → Firestore Database**: create a database (production mode).
4. **Project settings → General → Your apps**: register a **Web app**, copy the config into
   the `NEXT_PUBLIC_FIREBASE_*` vars.
5. **Project settings → Service accounts → Generate new private key**: use the JSON to fill the
   `FIREBASE_ADMIN_*` vars (paste the private key with `\n` escapes, in quotes).

### 3. Stripe

1. **Developers → API keys**: copy the secret + publishable keys.
2. Apple/Google Pay show up automatically in the Payment Element once you
   **verify your domain** (Settings → Payments → Payment methods → Apple Pay).

### 4. Env

```bash
cp .env.local.example .env.local   # then fill in every value
```

Put your own email in `ADMIN_EMAILS` so your account becomes the obrador admin on first login.

### 5. Seed the catalog & deploy rules

```bash
npm run seed                        # order counter only (the catalog lives in src/lib/catalog.ts)
npx firebase deploy --only firestore:rules   # (needs firebase-tools + `firebase login`)
```

### 6. Run

```bash
npm run dev        # http://localhost:3000
```

- `/` — marketing site
- `/app` — portal (redirects to `/login` until you sign in)
- `/app/admin` — obrador (visible once your email is in `ADMIN_EMAILS`)

### 7. Stripe webhook (local)

```bash
stripe listen --forward-to localhost:3000/api/stripe-webhook
# copy the printed whsec_... into STRIPE_WEBHOOK_SECRET
```

## How the order flow works

1. **Shop** → cart persists to `localStorage` (`CartContext`).
2. **Checkout** → pick pickup (with a date validated against the **72-hour** rule) or delivery,
   then a payment method.
3. `POST /api/orders` **recomputes the total server-side from the catalog** (never trusts the
   client), creates the `orders` doc (`status: 0 received`, `paymentStatus: pending`), and — for
   card/Apple/Google — a Stripe **PaymentIntent**. The `orderId` rides in the PI metadata.
4. Card/wallet payment is confirmed with the **Payment Element**. `payment_intent.succeeded`
   hits the **webhook**, which flips `paymentStatus → paid`.
   Zelle skips online payment (`pending`); the customer uploads a receipt photo (Firebase Storage) and the admin verifies it in the Pagos tab to mark it paid.
5. **Orders** subscribes via `onSnapshot`; the **admin** advances `status`
   (`received → baking → ready → delivered`) and the customer's progress bar updates **live**.

## Security model

- Orders are **created server-side only** (Admin SDK) so totals can't be forged.
- Firestore rules: a customer reads only their own orders; an **admin** reads all and may change
  **only** the `status` field (0–3). Users can't self-assign the admin role — that happens
  server-side via `/api/ensure-admin` for emails in `ADMIN_EMAILS`.

## Deploy to Vercel

1. Push to GitHub, import the repo in Vercel.
2. Add every variable from `.env.local` to Vercel's project env (Production + Preview).
3. Add domain `notacroissant.com`; verify it in Stripe for Apple Pay.
4. In Stripe, add a webhook endpoint → `https://your-domain/api/stripe-webhook`
   (event `payment_intent.succeeded`), and set `STRIPE_WEBHOOK_SECRET`.

## Notes / parity with the live site

Carried over from the prototypes. Still optional (per HANDOFF "notas de paridad"): a hero
**video**, a **"+ Add another product"** repeater on the marketing form (the portal shop already
supports multiple products), and an extra pricing FAQ. The marketing pre-order form already
includes the **phone** field.
