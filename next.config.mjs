import { withBotId } from "botid/next/config";

const FIREBASE_PROJECT_ID = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "not-acroissant";
const STORAGE_BUCKET = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || `${FIREBASE_PROJECT_ID}.appspot.com`;

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "www.notacroissant.com" },
      { protocol: "https", hostname: "firebasestorage.googleapis.com", pathname: `/v0/b/${STORAGE_BUCKET}/**` },
    ],
  },
  async headers() {
    return [
      { source: "/:path*", headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      ] },
      // Do not impose our document framing policy on Firebase's proxied OAuth helpers.
      // This baseline leaves script/connect/frame sources unrestricted so Stripe,
      // Firebase, BotID, receipt camera uploads and payment methods keep working.
      // A nonce-based script policy needs a separate full integration review.
      { source: "/((?!__/).*)", headers: [
        { key: "X-Frame-Options", value: "SAMEORIGIN" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'self'; object-src 'none'; base-uri 'self'" },
        { key: "Permissions-Policy", value: "browsing-topics=(), accelerometer=(), gyroscope=(), magnetometer=()" },
      ] },
    ];
  },
  async rewrites() {
    const authHost = `${FIREBASE_PROJECT_ID}.firebaseapp.com`;
    return [
      { source: "/__/auth/:path*", destination: `https://${authHost}/__/auth/:path*` },
      { source: "/__/firebase/:path*", destination: `https://${authHost}/__/firebase/:path*` },
    ];
  },
};
export default withBotId(nextConfig);
