import type { Metadata } from "next";
import Hub from "@/components/kitchen/Hub";
export const metadata: Metadata = { title: "NOT. · Demostración del obrador", robots: { index: false, follow: false } };
export default function KitchenDemoPage() { return <Hub demo />; }
