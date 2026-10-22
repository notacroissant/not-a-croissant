// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import AccountingWorkspace from "@/components/admin/accounting/AccountingWorkspace";
import {
  DEFAULT_ACCOUNTS,
  defaultLedgerConfig,
  ledgerToday,
  makeSimpleLines,
  type AccountingData,
} from "../accounting";

vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/uploadImage", () => ({
  uploadInvoice: vi.fn(),
  uploadReceipt: vi.fn(),
}));
vi.mock("@/components/admin/accounting/IngredientCosts", () => ({
  default: () => <p>Ingredient cost workspace</p>,
}));
vi.mock("@/components/admin/accounting/InvoiceReaderSettings", () => ({
  default: () => null,
}));
vi.mock("@/components/ui/Sheet", () => ({
  default: ({
    open,
    children,
  }: {
    open: boolean;
    children: React.ReactNode;
  }) => (open ? <section role="dialog">{children}</section> : null),
}));
const fixture = (): AccountingData => ({
  config: defaultLedgerConfig(),
  accounts: DEFAULT_ACCOUNTS,
  entries: Array.from({ length: 32 }, (_, i) => ({
    id: `entry-${i}`,
    date: ledgerToday(),
    description: `Purchase ${i}`,
    kind: "expense",
    origin: "manual",
    createdAt: i,
    createdBy: "test",
    lines: makeSimpleLines("expense", 100, "cash", "ingredients"),
  })),
  bills: [],
  statements: [],
  issues: [],
  receivables: [],
  complete: true,
});
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Demo must not use the network");
    }),
  );
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
const button = (text: string) =>
  [...host.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === text,
  )!;
const click = async (text: string) => {
  await act(async () => button(text).click());
};

it("retains movement pagination across view switches and resets it when filters change", async () => {
  await act(async () =>
    root.render(<AccountingWorkspace demoData={fixture()} />),
  );
  await click("Movimientos");
  expect(host.textContent).toContain("Página 1 de 2");
  await click("Siguiente");
  expect(host.textContent).toContain("Página 2 de 2");
  await click("Resumen");
  await click("Movimientos");
  expect(host.textContent).toContain("Página 2 de 2");
  await act(async () => {
    const select = [...host.querySelectorAll("select")].find((s) =>
      [...s.options].some((o) => o.value === "stripe"),
    )!;
    select.value = "stripe";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(host.textContent).toContain("Página 1 de 1");
  expect(host.textContent).toContain("No hay movimientos en esta vista");
});

it("navigates from an account report to its movement filter", async () => {
  await act(async () =>
    root.render(<AccountingWorkspace demoData={fixture()} view="reports" />),
  );
  const cash = DEFAULT_ACCOUNTS.find((a) => a.id === "cash")!;
  await click(`${cash.code} · ${cash.name} →`);
  expect(host.textContent).toContain("Movimiento en cuenta");
  expect(
    [...host.querySelectorAll("select")].some(
      (select) => select.value === "cash",
    ),
  ).toBe(true);
  expect(host.textContent).toContain("32 asientos");
});

it("opens unclassified movements from summary issues and honors controlled navigation", async () => {
  const data = fixture();
  data.issues = [
    { id: "issue", message: "Revisar clasificación", blocking: true },
  ];
  const onView = vi.fn();
  await act(async () =>
    root.render(
      <AccountingWorkspace demoData={data} view="summary" onView={onView} />,
    ),
  );
  await click("Revisar movimientos →");
  expect(onView).toHaveBeenCalledWith("movements");
  await act(async () =>
    root.render(
      <AccountingWorkspace demoData={data} view="movements" onView={onView} />,
    ),
  );
  expect(
    [...host.querySelectorAll("select")].some(
      (select) => select.value === "unassigned",
    ),
  ).toBe(true);
  expect(host.querySelector('nav[aria-label="Contabilidad"]')).toBeNull();
});

it("keeps costs-only separate from the ledger and renders the pending and report extensions", async () => {
  const data = fixture();
  await act(async () =>
    root.render(<AccountingWorkspace demoData={data} costsOnly />),
  );
  expect(host.textContent).toContain("Ingredient cost workspace");
  expect(host.textContent).not.toContain("Ingresos netos");
  await act(async () =>
    root.render(
      <AccountingWorkspace
        key="ledger"
        demoData={data}
        view="pending"
        paymentQueue={<p>Payment review</p>}
        salesAnalytics={<p>Sales analytics</p>}
      />,
    ),
  );
  expect(host.textContent).toContain("Payment review");
  expect(host.textContent).toContain("No hay pedidos pendientes de cobro");
  await click("Informes");
  expect(host.textContent).toContain("Sales analytics");
  expect(host.textContent).toContain("Exportar libro para contaduría");
  expect(fetch).not.toHaveBeenCalled();
});
