// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ExpenseForm from "@/components/admin/accounting/ExpenseForm";
import { DEFAULT_ACCOUNTS, defaultLedgerConfig, type AccountingData } from "../accounting";
import { uploadAccountingReceipt } from "../accountingReceiptClient";

vi.mock("@/lib/accountingReceiptClient", () => ({ uploadAccountingReceipt: vi.fn() }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user: { getIdToken: async () => "test-token" } }) }));
const receiptUrl = "nac-receipt:550e8400-e29b-41d4-a716-446655440000";
const uploaded = { id: "550e8400-e29b-41d4-a716-446655440000", storagePath: "expense-receipts/test.jpg", receiptUrl };
const fixture = (): AccountingData => ({
  config: { ...defaultLedgerConfig(), startDate: "2026-01-01", bankAccount: "business-bank" },
  accounts: [...DEFAULT_ACCOUNTS, { id: "business-bank", code: "1015", name: "Cuenta del negocio", money: true, type: "asset" }],
  entries: [], bills: [], statements: [], issues: [], receivables: [], complete: true,
});
let host: HTMLDivElement, root: Root;
const run = vi.fn(), onDone = vi.fn();
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-26T18:00:00Z"));
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  run.mockReset().mockResolvedValue(true);
  onDone.mockReset();
  vi.mocked(uploadAccountingReceipt).mockReset().mockResolvedValue(uploaded);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const render = async (data = fixture(), props: { busy?: boolean; demo?: boolean; onBusyChange?: (busy: boolean) => void } = {}) => {
  await act(async () => root.render(<ExpenseForm data={data} run={run} busy={props.busy || false} demo={props.demo || false} onDone={onDone} onBusyChange={props.onBusyChange} />));
};
const input = (name: string) => host.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
const select = (field: string) => host.querySelector<HTMLSelectElement>(`[data-expense-field="${field}"] select`)!;
const button = (label: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent === label)!;
const change = async (name: string, value: string) => {
  await act(async () => {
    const node = input(name);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(node, value);
    node.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const choose = async (field: string, value: string) => {
  await act(async () => { const node = select(field); node.value = value; node.dispatchEvent(new Event("change", { bubbles: true })); });
};
const click = async (label: string) => { await act(async () => button(label).click()); };
const submitEvent = () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
const submit = async () => { await act(async () => { submitEvent(); }); };
const fill = async () => {
  await change("description", "  Harina de la semana  ");
  await change("amount", "24.50");
  await change("contact", "  Proveedor de prueba  ");
  await change("reference", "  F-102  ");
};
const attach = () => {
  const node = host.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(node, "files", { configurable: true, value: [new File(["receipt"], "receipt.jpg", { type: "image/jpeg" })] });
  node.dispatchEvent(new Event("change", { bubbles: true }));
};

it("records exact cents using the configured active account and keeps the receipt with the expense", async () => {
  await render();
  expect(select("account").value).toBe("business-bank");
  await fill();
  await act(async () => { attach(); });
  await submit();
  expect(run).toHaveBeenCalledExactlyOnceWith({
    action: "entry", kind: "expense", accountId: "business-bank", categoryId: "ingredients",
    amountCents: 2450, date: "2026-10-26", description: "Harina de la semana",
    contact: "Proveedor de prueba", reference: "F-102", receiptUrl,
  });
  expect(onDone).toHaveBeenCalledOnce();
});

it("preserves the draft and selected payment account across paid/pending switches and creates only a payable", async () => {
  await render();
  await fill();
  await choose("account", "credit-card");
  await choose("category", "packaging");
  await act(async () => { attach(); });
  await click("Por pagar");
  await change("dueDate", "2026-11-03");
  expect(host.querySelector('[data-expense-field="account"]')).toBeNull();
  await click("Ya pagado");
  expect(select("account").value).toBe("credit-card");
  expect(select("category").value).toBe("packaging");
  expect(input("amount").value).toBe("24.50");
  await click("Por pagar");
  expect(input("dueDate").value).toBe("2026-11-03");
  await submit();
  expect(run).toHaveBeenCalledExactlyOnceWith({
    action: "bill", direction: "payable", categoryId: "packaging", dueDate: "2026-11-03",
    amountCents: 2450, date: "2026-10-26", description: "Harina de la semana",
    contact: "Proveedor de prueba", reference: "F-102", receiptUrl,
  });
  expect(run.mock.calls[0][0]).not.toHaveProperty("accountId");
});

it.each(["24.505", "0", "-1", "12,50"])("rejects invalid precision/amount %s without sending and focuses the amount", async (amount) => {
  await render(); await fill(); await change("amount", amount); await submit();
  expect(run).not.toHaveBeenCalled();
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("dos decimales");
  expect(document.activeElement).toBe(input("amount"));
  expect(input("amount").getAttribute("aria-invalid")).toBe("true");
});

it("requires a provider and a non-backdated due date only for an unpaid expense", async () => {
  await render();
  await change("description", "Envases"); await change("amount", "9.99");
  await click("Por pagar"); await submit();
  expect(document.activeElement).toBe(input("contact"));
  expect(run).not.toHaveBeenCalled();
  await change("contact", "Proveedor"); await change("dueDate", "2026-10-25"); await submit();
  expect(document.activeElement).toBe(input("dueDate"));
  expect(run).not.toHaveBeenCalled();
  await change("dueDate", "2026-10-26"); await submit();
  expect(run).toHaveBeenCalledOnce();
  expect(run.mock.calls[0][0].action).toBe("bill");
});

it("blocks future, pre-ledger and closed-period payments while allowing a future pending document", async () => {
  const data = fixture(); data.config.closedThrough = "2026-09-30";
  await render(data); await fill();
  await change("date", "2025-12-31"); await submit();
  expect(host.textContent).toContain("El libro comienza");
  await change("date", "2026-09-20"); await submit();
  expect(host.textContent).toContain("El período está cerrado");
  await change("date", "2026-11-02"); await submit();
  expect(host.textContent).toContain("fecha futura");
  expect(run).not.toHaveBeenCalled();
  await click("Por pagar"); await change("dueDate", "2026-11-10"); await submit();
  expect(run).toHaveBeenCalledOnce();
  expect(run.mock.calls[0][0]).toMatchObject({ action: "bill", date: "2026-11-02", dueDate: "2026-11-10" });
});

it("retains fields after a refused or failed save so a retry sends the same draft", async () => {
  run.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce(true);
  await render(); await fill(); await submit();
  expect(onDone).not.toHaveBeenCalled();
  expect(input("description").value).toBe("  Harina de la semana  ");
  expect(document.activeElement).toBe(host.querySelector('[role="alert"]'));
  await submit();
  expect(onDone).not.toHaveBeenCalled();
  await submit();
  expect(run).toHaveBeenCalledTimes(3);
  expect(run.mock.calls[1][0]).toEqual(run.mock.calls[0][0]);
  expect(run.mock.calls[2][0]).toEqual(run.mock.calls[0][0]);
  expect(onDone).toHaveBeenCalledOnce();
});

it("locks duplicate submit events immediately while saving", async () => {
  const onBusyChange = vi.fn();
  let release!: (saved: boolean) => void;
  run.mockImplementationOnce(() => new Promise<boolean>((resolve) => { release = resolve; }));
  await render(fixture(), { onBusyChange }); await fill();
  await act(async () => { submitEvent(); expect(onBusyChange).toHaveBeenLastCalledWith(true); submitEvent(); });
  expect(run).toHaveBeenCalledOnce();
  expect(onDone).not.toHaveBeenCalled();
  expect(host.querySelector("fieldset")?.disabled).toBe(true);
  await submit(); expect(run).toHaveBeenCalledOnce();
  await act(async () => { release(true); });
  expect(onDone).toHaveBeenCalledOnce();
  expect(onBusyChange).toHaveBeenLastCalledWith(false);
});

it("blocks an immediate submit while a receipt is uploading, then saves its completed URL", async () => {
  let release!: (result: typeof uploaded) => void;
  vi.mocked(uploadAccountingReceipt).mockImplementationOnce(() => new Promise<typeof uploaded>((resolve) => { release = resolve; }));
  await render(); await fill();
  await act(async () => { attach(); submitEvent(); });
  expect(run).not.toHaveBeenCalled();
  expect(host.textContent).toContain("Subiendo comprobante");
  await act(async () => { release(uploaded); });
  await submit();
  expect(run).toHaveBeenCalledOnce();
  expect(run.mock.calls[0][0].receiptUrl).toBe(receiptUrl);
});

it("guards the sheet immediately during upload and never lets an old unmounted upload unlock a new one", async () => {
  const onBusyChange = vi.fn();
  let first!: (result: typeof uploaded) => void, second!: (result: typeof uploaded) => void;
  vi.mocked(uploadAccountingReceipt)
    .mockImplementationOnce(() => new Promise<typeof uploaded>((resolve) => { first = resolve; }))
    .mockImplementationOnce(() => new Promise<typeof uploaded>((resolve) => { second = resolve; }));
  await render(fixture(), { onBusyChange });
  await act(async () => { attach(); expect(onBusyChange).toHaveBeenLastCalledWith(true); });
  await act(async () => root.render(null));
  expect(onBusyChange).toHaveBeenLastCalledWith(false);
  await render(fixture(), { onBusyChange });
  await act(async () => { attach(); expect(onBusyChange).toHaveBeenLastCalledWith(true); });
  const callsWhileNewUpload = onBusyChange.mock.calls.length;
  await act(async () => first(uploaded));
  expect(onBusyChange).toHaveBeenCalledTimes(callsWhileNewUpload);
  expect(onBusyChange).toHaveBeenLastCalledWith(true);
  await act(async () => second(uploaded));
  expect(onBusyChange).toHaveBeenLastCalledWith(false);
});

it("associates unavailable-category feedback with the focused select", async () => {
  const data = fixture(); data.accounts = data.accounts.filter((account) => account.type !== "expense");
  await render(data); await fill(); await submit();
  const category = select("category"), error = host.querySelector('[role="alert"]');
  expect(document.activeElement).toBe(category);
  expect(category.getAttribute("aria-invalid")).toBe("true");
  expect(category.getAttribute("aria-describedby")).toBe(error?.id);
  expect(run).not.toHaveBeenCalled();
});

it("excludes archived accounts, falls back from an inactive default, and forbids writes in demo or busy mode", async () => {
  const data = fixture();
  data.accounts = data.accounts.map((account) => ["business-bank", "ingredients"].includes(account.id) ? { ...account, archived: true } : account);
  await render(data, { demo: true });
  expect(select("account").value).toBe("cash");
  expect(select("category").value).toBe("packaging");
  expect([...select("account").options].some((option) => option.value === "business-bank")).toBe(false);
  await fill(); await submit(); expect(run).not.toHaveBeenCalled();
  await render(data, { busy: true }); await submit(); expect(run).not.toHaveBeenCalled();
});
