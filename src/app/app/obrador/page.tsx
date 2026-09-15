import type { Metadata } from "next";
import Hub from "@/components/kitchen/Hub";
export const metadata: Metadata = { title: "NOT. · Obrador", manifest: "/obrador.webmanifest", robots: { index: false, follow: false } };
export default function KitchenPage() { return <Hub />; }
