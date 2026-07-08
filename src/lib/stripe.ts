import "server-only";
import Stripe from "stripe";

// Treat empty string (present-but-blank env var) the same as missing.
const key = process.env.STRIPE_SECRET_KEY || "";
if (!key) {
  // Don't throw at import time in dev without keys; routes will guard.
  console.warn("[stripe] STRIPE_SECRET_KEY is not set — payments will fail.");
}

export const stripe = new Stripe(key || "sk_test_placeholder", {
  // Pin to the SDK's bundled API version.
  apiVersion: "2025-08-27.basil",
  appInfo: { name: "Not a Croissant" },
});
