import "@/app/app/workspace.css";
import type { Metadata } from "next";
import AccountingWorkspace from "@/components/admin/accounting/AccountingWorkspace";
import { demoAccounting } from "@/components/admin/accounting/demo";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "NOT. · Demostración de contabilidad", robots: { index: false, follow: false } };
export default function AccountingDemoPage() { return <main className="workspace-preview" style={{ maxWidth: 1180, margin: "0 auto", padding: "28px 18px 80px" }}><h1 style={{ marginBottom: 20 }}>NOT. · Contabilidad</h1><AccountingWorkspace demoData={demoAccounting()} /></main>; }
