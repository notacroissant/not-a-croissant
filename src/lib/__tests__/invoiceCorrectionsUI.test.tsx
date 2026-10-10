// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import AccountingWorkspace from "@/components/admin/accounting/AccountingWorkspace";
import InvoiceCapture from "@/components/admin/accounting/InvoiceCapture";
import { DEFAULT_ACCOUNTS, defaultLedgerConfig, ledgerToday, makeSimpleLines, type AccountingData, type Bill, type LedgerEntry } from "../accounting";
import { blankInvoice, type InvoiceDraft, type InvoiceRecordRef } from "../purchaseInvoice";

const auth = vi.hoisted(() => ({ user: { getIdToken: async () => "demo-token" } }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("@/lib/uploadImage", () => ({ uploadInvoice: vi.fn(), uploadReceipt: vi.fn() }));
vi.mock("@/components/admin/accounting/IngredientCosts", () => ({ default: () => null }));
vi.mock("@/components/admin/accounting/InvoiceReaderSettings", () => ({ default: () => null }));
vi.mock("@/components/ui/Sheet", () => ({ default: ({ open, children }: { open: boolean; children: React.ReactNode }) => open ? <section role="dialog">{children}</section> : null }));
const invoice = () => ({ ...blankInvoice(), supplier: "Test supply", number: "TEST-1", date: ledgerToday(), dueDate: ledgerToday(), subtotalCents: 1000, totalCents: 1000, items: [{ description: "Flour", quantity: 1, unit: "bag", unitPriceCents: 1000, amountCents: 1000 }] });
const originalEntry = (): LedgerEntry => ({ id: "original", date: ledgerToday(), description: "Factura Test supply", kind: "expense", origin: "manual", invoice: invoice(), reference: "TEST-1", receiptUrl: "https://example.test/original", createdAt: 0, createdBy: "demo", lines: makeSimpleLines("expense", 1000, "cash", "ingredients"), reversedBy: "reversal" });
const originalBill = (): Bill => ({ id: "original", date: ledgerToday(), dueDate: ledgerToday(), description: "Test invoice", contact: "Test supply", reference: "TEST-1", direction: "payable", invoice: invoice(), receiptUrl: "https://example.test/original", amountCents: 1000, paidCents: 0, categoryId: "ingredients", cancelledAt: 1 });
const data = (): AccountingData => ({ config: defaultLedgerConfig(), accounts: DEFAULT_ACCOUNTS, entries: [], bills: [], statements: [], issues: [], receivables: [], invoiceDrafts: [], complete: true });
const draft = (replacementOf: InvoiceRecordRef): InvoiceDraft => ({ id: "corrected-draft", invoice: invoice(), replacementOf, originalDraftId: "old-draft", status: "review", sha256: "a".repeat(64), receiptUrl: "https://example.test/original", storagePath: "accounting-invoices/original.jpg", createdAt: 0, warnings: [] });
let container: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("React", React); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
const button = (text: string) => [...container.querySelectorAll("button")].find(b => b.textContent === text)!;

it.each(["entry", "bill"] as const)("opens an explicit correction from an inactive %s and submits the archived draft", async sourceType => {
  const base = data();
  if (sourceType === "entry") base.entries = [originalEntry()]; else base.bills = [originalBill()];
  const prepared = draft({ sourceType, sourceId: "original" }), calls: Record<string, unknown>[] = [];
  let current = base;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      const body = JSON.parse(String(init.body)); calls.push(body);
      if (body.action === "correct-invoice") current = { ...base, invoiceDrafts: [prepared] };
      return { ok: true, json: async () => ({ id: body.action === "correct-invoice" ? prepared.id : "replacement" }) };
    }
    return { ok: true, json: async () => current };
  }));
  await act(async () => root.render(<AccountingWorkspace view={sourceType === "entry" ? "movements" : "pending"} />));
  if (sourceType === "entry") await act(async () => button("Abrir →").click());
  else await act(async () => {
    const select = [...container.querySelectorAll("select")].find(s => [...s.options].some(o => o.value === "cancelled"))!;
    select.value = "cancelled"; select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await act(async () => button("Registrar factura corregida").click());
  expect(calls[0]).toMatchObject({ action: "correct-invoice", sourceType, id: "original" });
  expect(container.textContent).toContain("Estás corrigiendo una factura anulada");
  expect(button("Reintentar lectura")).toBeUndefined();
  const save = button(sourceType === "entry" ? "Guardar gasto pagado" : "Guardar factura por pagar");
  expect(save.disabled).toBe(true);
  await act(async () => container.querySelector<HTMLInputElement>('input[type="checkbox"][required]')!.click());
  await act(async () => save.click());
  expect(calls[1]).toMatchObject({ action: "invoice", draftId: prepared.id, reviewed: true, mode: sourceType === "entry" ? "paid" : "payable", ...(sourceType === "entry" ? { accountId: "cash" } : {}) });
});

it("offers an explicit correction for an uploaded duplicate only when the original is inactive", async () => {
  const base = data(); base.entries = [originalEntry()];
  const initial: InvoiceDraft = { ...draft({ sourceType: "entry", sourceId: "original" }), id: "duplicate-upload", replacementOf: undefined, duplicateId: "original", duplicateKind: "file" };
  const onCorrect = vi.fn(async (_source: InvoiceRecordRef, _id?: string) => {}), run = vi.fn(async () => true);
  await act(async () => root.render(<InvoiceCapture data={base} initialDraft={initial} demo={false} run={run} onCorrect={onCorrect} onDone={() => {}} onRefresh={() => {}} />));
  await act(async () => button("Registrar factura corregida").click());
  expect(onCorrect).toHaveBeenCalledWith({ sourceType: "entry", sourceId: "original" }, "duplicate-upload");
  expect(run).not.toHaveBeenCalled();
  base.entries = [{ ...base.entries[0], reversedBy: undefined }];
  await act(async () => root.render(<InvoiceCapture key="active" data={base} initialDraft={initial} demo={false} run={run} onCorrect={onCorrect} onDone={() => {}} onRefresh={() => {}} />));
  expect(button("Registrar factura corregida")).toBeUndefined();
  expect(button("Guardar factura por pagar").disabled).toBe(true);
});
