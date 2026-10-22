import {
  type AccountingData,
  type Bill,
  type EntryKind,
  type LedgerAccount,
  type LedgerEntry,
  type StatementRow,
} from "@/lib/accounting";
import type { InvoiceDraft, InvoiceRecordRef } from "@/lib/purchaseInvoice";

export type AccountingView = "summary" | "movements" | "pending" | "reports";
export type Mutation = (
  body: Record<string, unknown>,
  onSaved?: (next: AccountingData, id?: string) => void,
) => Promise<boolean>;
export type CorrectInvoice = (
  source: InvoiceRecordRef,
  duplicateDraftId?: string,
) => Promise<void>;
export type Dialog =
  | { type: "ingredients" }
  | { type: "invoice"; draft?: InvoiceDraft }
  | { type: "entry"; seed?: StatementRow; kind?: EntryKind }
  | { type: "account" }
  | { type: "opening"; account: LedgerAccount }
  | { type: "bill" }
  | { type: "settle"; bill: Bill }
  | { type: "detail"; entry: LedgerEntry }
  | { type: "import" }
  | { type: "close" };

export type LedgerReport = ReturnType<
  typeof import("@/lib/accounting").ledgerReport
>;
