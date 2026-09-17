// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import InvoiceCapture, { InvoiceItems } from "@/components/admin/accounting/InvoiceCapture";
import { DEFAULT_ACCOUNTS, defaultLedgerConfig, ledgerToday, type AccountingData } from "../accounting";
import { blankInvoice, validatePurchaseInvoice, type InvoiceDraft, type PurchaseInvoice } from "../purchaseInvoice";

vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/uploadImage", () => ({ uploadInvoice: vi.fn() }));
vi.mock("@/components/admin/accounting/InvoiceReaderSettings", () => ({ default: () => null }));
let container: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("React", React); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
const data = (): AccountingData => ({ config: defaultLedgerConfig(), accounts: DEFAULT_ACCOUNTS, entries: [], bills: [], statements: [], issues: [], receivables: [], complete: true });
const draft = (): InvoiceDraft => ({ id: "precision-test", status: "review", receiptUrl: "https://example.test/invoice.png", storagePath: "test", sha256: "test", createdAt: 0, warnings: [], invoice: {
  ...blankInvoice(), supplier: "Test supplier", number: "PRECISION-1", date: ledgerToday(), dueDate: ledgerToday(), subtotalCents: 3457, totalCents: 3457,
  items: [{ description: "Paper", quantity: 1000, unit: "ea", unitPriceCents: 3, amountCents: 3457 }],
} });
const input = (label: string) => [...container.querySelectorAll("label")].find(l => l.textContent?.startsWith(label))!.querySelector("input")!;
const saveButton = () => [...container.querySelectorAll("button")].find(b => b.textContent === "Guardar factura por pagar")!;
async function change(label: string, value: string) {
  await act(async () => { const el = input(label); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
}
async function review() { await act(async () => container.querySelector<HTMLInputElement>('input[type="checkbox"][required]')!.click()); }

it("lets a user type six decimals, submit a valid payload and reopen without losing precision", async () => {
  const run = vi.fn(async (body: Record<string, unknown>) => { validatePurchaseInvoice(body.invoice); return true; });
  const onDone = vi.fn(), initial = draft();
  await act(async () => root.render(<InvoiceCapture data={data()} initialDraft={initial} demo run={run} onDone={onDone} onRefresh={() => {}} />));
  for (const text of ["0", "0.", "0.0", "0.03", "0.034", "0.0345", "0.03456", "0.034567"]) {
    await change("Precio unitario", text);
    expect(input("Precio unitario").value).toBe(text);
  }
  expect(container.textContent).not.toContain("Corrige los importes antes de guardar");
  await review(); expect(saveButton().disabled).toBe(false);
  await act(async () => saveButton().click());
  expect(run).toHaveBeenCalledTimes(1); expect(onDone).toHaveBeenCalledTimes(1);
  const saved = validatePurchaseInvoice(JSON.parse(JSON.stringify(run.mock.calls[0][0].invoice)));
  expect(saved.items[0].unitPriceCents).toBe(3.4567); expect(saved.totalCents).toBe(3457);
  await act(async () => root.render(<InvoiceCapture key="reopened" data={data()} initialDraft={{ ...initial, invoice: saved }} demo run={run} onDone={onDone} onRefresh={() => {}} />));
  expect(input("Precio unitario").value).toBe("0.034567");
  expect(input("Total de la factura").value).toBe("34.57");
  await act(async () => root.render(<InvoiceItems invoice={saved} />));
  expect(container.textContent).toContain("$0.034567");
  expect(container.textContent).toContain("34.57");
});

it.each(["0.0345678", "-0.01"])("rejects invalid unit price %s instead of saving null", async value => {
  const run = vi.fn(async (_body: Record<string, unknown>) => true);
  await act(async () => root.render(<InvoiceCapture data={data()} initialDraft={draft()} demo run={run} onDone={() => {}} onRefresh={() => {}} />));
  await change("Precio unitario", value); await review();
  await act(async () => saveButton().click());
  expect(run).not.toHaveBeenCalled();
  expect(container.textContent).toContain("Revisa el precio unitario de la línea 1");
});

it("does not round invoice totals silently", async () => {
  const initial = draft(); initial.invoice.items[0].unitPriceCents = 3.4567;
  const run = vi.fn(async (_body: Record<string, unknown>) => true);
  await act(async () => root.render(<InvoiceCapture data={data()} initialDraft={initial} demo run={run} onDone={() => {}} onRefresh={() => {}} />));
  await change("Total de la factura", "34.567"); await review();
  await act(async () => saveButton().click());
  expect(run).not.toHaveBeenCalled(); expect(container.textContent).toContain("Revisa los importes de línea y los totales");
});

it("retains review and arithmetic protections", async () => {
  const run = vi.fn(async (_body: Record<string, unknown>) => true);
  await act(async () => root.render(<InvoiceCapture data={data()} initialDraft={draft()} demo run={run} onDone={() => {}} onRefresh={() => {}} />));
  expect(saveButton().disabled).toBe(true);
  await review(); expect(saveButton().disabled).toBe(true);
  expect(container.textContent).toContain("Corrige los importes antes de guardar");
  await change("Precio unitario", "0.034567");
  expect(container.querySelector<HTMLInputElement>('input[type="checkbox"][required]')!.checked).toBe(false);
  expect(saveButton().disabled).toBe(true); expect(run).not.toHaveBeenCalled();
});
