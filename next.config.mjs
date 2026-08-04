// Firebase project used for the auth handler proxy (below).
const FIREBASE_PROJECT_ID = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "not-acroissant";

/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "www.notacroissant.com" },
      // Where every uploaded photo lands: uploadImage() returns a
      // getDownloadURL(), which is always on this host. Without it, no product
      // photo can go through next/image — and the shop serves a 1600px file
      // into a 180px tile on a phone.
      { protocol: "https", hostname: "firebasestorage.googleapis.com" },
    ],
  },
  // Serve Firebase Auth's OAuth handler from THIS domain (first-party) so
  // Google/Apple sign-in completes on Safari/iOS, which blocks the cross-site
  // storage the default *.firebaseapp.com authDomain relies on.
  // Pair with NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN = <your app domain>.
  async rewrites() {
    const authHost = `${FIREBASE_PROJECT_ID}.firebaseapp.com`;
    return [
      { source: "/__/auth/:path*", destination: `https://${authHost}/__/auth/:path*` },
      { source: "/__/firebase/:path*", destination: `https://${authHost}/__/firebase/:path*` },
    ];
  },
};

export default nextConfig;
