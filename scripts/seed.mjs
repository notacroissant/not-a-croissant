// One-time Firestore setup. Run with:  npm run seed
// (uses --env-file=.env.local, so Node 20+ is required)
//
// It does NOT write products, on purpose.
//
// The catalog lives in `src/lib/catalog.ts`, and Firestore only holds the edits
// the owner makes from the panel: `getCatalogById()` starts from the code and
// merges whatever the `products` docs override on top. So a product doc is not
// needed for the shop to work — and writing one freezes that day's prices into
// the database.
//
// That is exactly what went wrong here: this script kept seeding "$25 / docena"
// and priceCents 2500 long after the real prices became $30, and the `sub`
// string it wrote takes over the whole price line (priceLabel returns it
// verbatim and never reads the numbers). The shop would advertise one price
// while the cart charged another. Prices belong in the code seed and in the
// panel — not in a script nobody remembers to update.

import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID;
const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, "\n");

if (!projectId || !clientEmail || !privateKey) {
  console.error("Missing FIREBASE_ADMIN_* env vars. Copy .env.local.example → .env.local first.");
  process.exit(1);
}

if (!getApps().length) {
  initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) });
}
const db = getFirestore();

async function main() {
  // Initialize the order-number counter (starts at 42, like the prototype).
  const counterRef = db.doc("counters/orders");
  const counterSnap = await counterRef.get();
  if (counterSnap.exists) {
    console.log("✓ Nothing to do — the order counter already exists.");
  } else {
    await counterRef.set({ next: 42 });
    console.log("✓ Order counter created (#0042).");
  }
  console.log("  Products are NOT seeded: the catalog lives in src/lib/catalog.ts,");
  console.log("  and Firestore only stores what you change from the panel.");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
