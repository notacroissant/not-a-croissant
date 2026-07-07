/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "www.notacroissant.com" },
    ],
  },
};

export default nextConfig;
