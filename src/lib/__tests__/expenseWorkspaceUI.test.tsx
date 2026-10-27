// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ExpenseWorkspace from "@/components/admin/accounting/ExpenseWorkspace";
import { DEFAULT_ACCOUNTS, defaultLedgerConfig, makeSimpleLines, type AccountingData } from "../accounting";

vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/components/admin/accounting/ReceiptLink", () => ({ default: () => <button>Descargar comprobante</button> }));
vi.mock("@/components/admin/accounting/downloadLedgerCsv", () => ({ downloadLedgerCsv: vi.fn() }));
vi.mock("@/components/admin/accounting/ExpenseForm", () => ({
  default: ({ onBusyChange }: { onBusyChange?: (busy: boolean) => void }) => <div>
    <p>Formulario de gasto</p><button onClick={() => onBusyChange?.(true)}>Iniciar subida ficticia</button><button onClick={() => onBusyChange?.(false)}>Terminar subida ficticia</button>
  </div>,
}));
vi.mock("@/components/admin/accounting/AccountingDialog", () => ({
  DialogContent: ({ dialog, onBusyChange }: { dialog: { type: string }; onBusyChange?: (busy: boolean) => void }) => <div>
    <p>Detalle {dialog.type}</p><button onClick={() => onBusyChange?.(true)}>Iniciar lectura ficticia</button><button onClick={() => onBusyChange?.(false)}>Terminar lectura ficticia</button>
  </div>,
}));
vi.mock("@/components/ui/Sheet", () => ({
  default: ({ open, onClose, children }: { open: boolean; onClose: () => void; children: React.ReactNode }) => open
    ? <section role="dialog"><button onClick={onClose}>Cerrar</button>{children}</section> : null,
}));
vi.mock("next/dynamic", () => ({
  default: (loader: () => Promise<{ default: React.ComponentType<any> } | React.ComponentType<any>>) => {
    const Lazy = React.lazy(async () => { const loaded = await loader(); return typeof loaded === "function" ? { default: loaded } : loaded; });
    return function DynamicFixture(props: Record<string, unknown>) { return <React.Suspense fallback={<p>Cargando fixture</p>}><Lazy {...props} /></React.Suspense>; };
  },
}));
import { downloadLedgerCsv } from "@/components/admin/accounting/downloadLedgerCsv";

function fixture(): AccountingData {
  return {
    config: { ...defaultLedgerConfig(), lastSyncAt: Date.now() }, accounts: DEFAULT_ACCOUNTS,
    entries: Array.from({ length: 27 }, (_, index) => ({
      id: "expense-" + index, date: "2026-10-12", description: "Compra " + index, contact: "Proveedor de prueba",
      kind: "expense", origin: "manual", createdAt: index, createdBy: "fixture",
      lines: makeSimpleLines("expense", 100, index === 0 ? "cash" : "bank", "ingredients"),
    })),
    bills: [
      { id: "old-bill", direction: "payable", date: "2026-09-01", dueDate: "2026-09-20", contact: "Proveedor anterior", description: "Factura septiembre", reference: "DEMO-1", amountCents: 10000, paidCents: 2500, categoryId: "packaging" },
      { id: "future-bill", direction: "payable", date: "2026-10-01", dueDate: "2026-11-01", contact: "Proveedor siguiente", description: "Factura noviembre", reference: "DEMO-2", amountCents: 5000, paidCents: 0, categoryId: "ingredients" },
      { id: "cancelled", direction: "payable", date: "2026-10-01", dueDate: "2026-10-02", contact: "Anulada", description: "No debe aparecer", reference: "", amountCents: 99999, paidCents: 0, categoryId: "ingredients", cancelledAt: 10 },
    ],
    statements: [], issues: [], receivables: [], complete: true, purchaseSourcesComplete: true,
  };
}
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-10-26T16:00:00Z"));
  vi.stubGlobal("React", React); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Fixture must never call a service"); }));
  vi.mocked(downloadLedgerCsv).mockClear();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const buttons = () => [...host.querySelectorAll("button")];
const button = (name: string) => buttons().find(item => item.textContent?.trim() === name)!;
const click = async (name: string) => { expect(button(name), name).toBeTruthy(); await act(async () => button(name).click()); };
const render = async (data = fixture()) => { await act(async () => root.render(<ExpenseWorkspace demoData={data} />)); };
const change = async (input: HTMLInputElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
};

it("keeps old pending bills visible and exports only the chosen payable state, without writing", async () => {
  await render();
  expect(host.textContent).toContain("$27.00");
  expect(host.textContent).toContain("$125.00");
  await act(async () => buttons().find(item => item.textContent?.startsWith("Vencido"))!.click());
  expect(host.textContent).toContain("Proveedor anterior");
  expect(host.textContent).not.toContain("Proveedor siguiente");
  expect(host.textContent).not.toContain("No debe aparecer");
  expect(host.textContent).toContain("$75.00");
  await click("Exportar CSV");
  expect(vi.mocked(downloadLedgerCsv).mock.calls[0][1]).toContain("DEMO-1");
  expect(vi.mocked(downloadLedgerCsv).mock.calls[0][1]).not.toContain("DEMO-2");
  expect(fetch).not.toHaveBeenCalled();
});

it("does not hide current bills when the historical date range is invalid", async () => {
  await render();
  await change(host.querySelector('input[type="date"]')!, "");
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("período válido");
  expect(button("Exportar CSV").disabled).toBe(true);
  await act(async () => buttons().find(item => item.textContent?.startsWith("Por pagar ahora"))!.click());
  expect(host.textContent).toContain("Proveedor anterior");
  expect(host.textContent).toContain("Proveedor siguiente");
  expect(button("Exportar CSV").disabled).toBe(false);
});

it("resets pagination on search and makes a hidden account filter explicit in pending", async () => {
  await render(); await click("Siguiente");
  expect(host.textContent).toContain("2 de 2");
  await change(host.querySelector('input[type="search"]')!, "Compra 26");
  expect(host.textContent).toContain("Compra 26");
  expect(host.textContent).not.toContain("2 de 2");
  await click("Limpiar filtros");
  const account = [...host.querySelectorAll("select")].find(item => [...item.options].some(option => option.value === "cash"))!;
  await act(async () => { account.value = "cash"; account.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(host.textContent).toContain("$1.00");
  await act(async () => buttons().find(item => item.textContent?.startsWith("Por pagar ahora"))!.click());
  expect(host.textContent).toContain("Cuenta aplicada al resumen de gastos:");
  await click("Quitar filtro de cuenta");
  expect(host.textContent).not.toContain("Cuenta aplicada al resumen de gastos:");
});

it("labels incomplete reads without zero totals or an all-paid conclusion", async () => {
  const data = fixture(); data.entries = []; data.bills = []; data.purchaseSourcesComplete = false;
  await render(data);
  expect(host.textContent).toContain("Total pendiente de una lectura completa");
  expect(host.textContent).toContain("No hay gastos disponibles en esta lectura");
  expect(host.textContent).not.toContain("$0.00");
  expect(button("Exportar CSV").disabled).toBe(true);
  await act(async () => buttons().find(item => item.textContent?.startsWith("Por pagar ahora"))!.click());
  expect(host.textContent).toContain("Una lectura parcial no confirma que todo esté pagado");
});

it("keeps expense and invoice dialogs open throughout attachment work", async () => {
  await render(); await click("+ Registrar gasto");
  await click("Iniciar subida ficticia"); await click("Cerrar");
  expect(host.querySelector('[role="dialog"]')).not.toBeNull();
  await click("Terminar subida ficticia"); await click("Cerrar");
  expect(host.querySelector('[role="dialog"]')).toBeNull();
  await click("Subir factura"); await click("Iniciar lectura ficticia"); await click("Cerrar");
  expect(host.querySelector('[role="dialog"]')).not.toBeNull();
  await click("Terminar lectura ficticia"); await click("Cerrar");
  expect(host.querySelector('[role="dialog"]')).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});
