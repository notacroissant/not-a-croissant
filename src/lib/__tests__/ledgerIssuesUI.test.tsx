// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { LedgerIssues } from "@/components/admin/accounting/LedgerIssues";
import type { LedgerIssue } from "../accounting";

it("requires confirmation for the displayed batch and keeps reviewed warnings accessible and reversible", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  const run = vi.fn(async () => true);
  const list: LedgerIssue[] = Array.from({ length: 25 }, (_, index) => ({
    id: "id" + index, message: "Movimiento " + index, blocking: true, reviewVersion: "v" + index,
  }));
  const show = (issues: LedgerIssue[]) => act(async () => {
    root.render(<LedgerIssues issues={issues} run={run} busy={false} onReviewUnassigned={() => {}} />);
  });
  const click = (label: string) => act(async () => {
    const button = Array.from(host.querySelectorAll("button")).find(b => b.textContent === label);
    expect(button).toBeDefined();
    button!.click();
  });
  try {
    await show(list);
    expect(host.textContent).toContain("Movimiento 24");
    await click("Marcar 25 como revisados");
    expect(run).not.toHaveBeenCalled();
    await show([...list, { id: "new", message: "Nuevo", blocking: true, reviewVersion: "v99" }]);
    expect(host.textContent).not.toContain("Confirmar revisión");
    await show(list);
    await click("Marcar 25 como revisados");
    await click("Confirmar revisión (25)");
    expect(run).toHaveBeenCalledWith({ action: "review-issues", reviewed: true, items: list.map(({ id, reviewVersion }) => ({ id, reviewVersion })) });
    const reviewedAt = Date.now();
    await show(list.map(issue => ({ ...issue, reviewedAt })));
    expect(host.querySelector("summary")?.textContent).toContain("(25)");
    expect(host.querySelector("details")?.open).toBe(false);
    expect(host.textContent).not.toContain("Necesita revisión");
    await click("Volver a pendientes");
    expect(run).toHaveBeenLastCalledWith({ action: "review-issues", reviewed: false, items: [{ id: "id0", reviewVersion: "v0" }] });
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
