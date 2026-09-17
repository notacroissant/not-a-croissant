import type { Metadata } from "next";
import "@/app/app/workspace.css";
import Hub from "@/components/kitchen/Hub";
export const metadata: Metadata = { title: "NOT. · Demostración del obrador", robots: { index: false, follow: false } };
export default function KitchenDemoPage() { return <div className="portal-shell portal-kitchen"><div className="portal-frame"><div className="portal-content"><Hub demo /></div></div></div>; }
