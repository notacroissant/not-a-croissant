import type { Metadata } from "next";
export const metadata: Metadata = { title: "Your order | Not a Croissant", robots: { index: false, follow: false }, referrer: "no-referrer" };
export default function OrderTrackingLayout({ children }: { children: React.ReactNode }) { return children; }
