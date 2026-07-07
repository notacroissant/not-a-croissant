// Seed the Firestore `products` collection. Run with:  npm run seed
// (uses --env-file=.env.local, so Node 20+ is required)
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

const PRODUCTS = [
  { id: "cf", slug: "clasicas-fresh", emoji: "🥐", nameEs: "Clásicas fresh", nameEn: "Classic fresh", sub: "$25 / docena", priceCents: 2500, unit: "dozen", dozenFactor: 1, active: true, sortOrder: 0 },
  { id: "cz", slug: "clasicas-frozen", emoji: "❄️", nameEs: "Clásicas frozen", nameEn: "Classic frozen", sub: "$20 / docena", priceCents: 2000, unit: "dozen", dozenFactor: 1, active: true, sortOrder: 1 },
  { id: "dl", slug: "rellenas-dulce-de-leche", emoji: "🍫", nameEs: "Rellenas dulce de leche", nameEn: "Dulce de leche filled", sub: "$4 / unidad · $42 docena", priceCents: 400, unit: "unit", dozenFactor: 1 / 12, active: true, sortOrder: 2 },
  { id: "jq", slug: "rellenas-jamon-queso", emoji: "🧀", nameEs: "Rellenas jamón & queso", nameEn: "Ham & cheese filled", sub: "$4 / unidad · $42 docena", priceCents: 400, unit: "unit", dozenFactor: 1 / 12, active: true, sortOrder: 3 },
];

async function main() {
  const batch = db.batch();
  for (const p of PRODUCTS) {
    batch.set(db.collection("products").doc(p.id), p, { merge: true });
  }
  // Initialize the order-number counter (starts at 42, like the prototype).
  const counterRef = db.doc("counters/orders");
  const counterSnap = await counterRef.get();
  if (!counterSnap.exists) batch.set(counterRef, { next: 42 });

  await batch.commit();
  console.log(`✓ Seeded ${PRODUCTS.length} products` + (counterSnap.exists ? "" : " and order counter (#0042)"));
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
