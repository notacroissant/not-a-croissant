// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import OrderActions from "@/components/kitchen/OrderActions";
import Confirmation, { kitchenChangeMessage, reviewConfirmation, type KitchenConfirmation } from "@/components/kitchen/Confirmation";
import { kitchenDemo } from "../kitchenDemo";
import type { KitchenOrder } from "../kitchen";

const date = "2026-12-19";
const order = { ...kitchenDemo(date).orders[5], timeSlot: "morning" as const };
const save = vi.fn();
let host: HTMLDivElement, root: Root;

function Review({ current }: { current: KitchenOrder }) {
  const [dialog, setDialog] = useState<KitchenConfirmation | null>(null);
  return <>
    <OrderActions order={current} admin disabled={false} onReady={vi.fn()} onAdvance={vi.fn()} onUndo={vi.fn()}
      onReview={action => setDialog(reviewConfirmation(current, date, action))} />
    {dialog && <Confirmation value={dialog} busy={false} onClose={() => setDialog(null)}
      onConfirm={patch => save(dialog.action, { ...dialog.extra, ...patch })} />}
  </>;
}

beforeEach(() => {
  save.mockReset();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
function click(text: string) {
  const button = Array.from(host.querySelectorAll("button")).find(b => b.textContent === text);
  expect(button?.disabled).toBe(false);
  act(() => button!.click());
}

it("lets an admin wait without a write or explicitly approve without rescheduling", () => {
  act(() => root.render(<Review current={{ ...order, confirmed: true }} />));
  click("Autorizar preparación →");
  const dialog = host.querySelector("dialog")!;
  expect(dialog.textContent).toContain("Por la mañana");
  expect(dialog.textContent).toContain("seguirá pendiente de cobro");
  expect(dialog.querySelector("input")).toBeNull();
  click("Esperar pago");
  expect(host.querySelector("dialog")).toBeNull();
  expect(save).not.toHaveBeenCalled();
  click("Autorizar preparación →");
  click("Autorizar preparación");
  expect(save).toHaveBeenCalledExactlyOnceWith("approve", {});
  expect(kitchenChangeMessage(order, "approve", {})).toContain("cobro sigue pendiente");
});

it("defaults to date only and requires an explicit choice to also release preparation", () => {
  act(() => root.render(<Review current={order} />));
  click("Confirmar fecha y franja →");
  click("Solo confirmar fecha");
  expect(save).toHaveBeenCalledExactlyOnceWith("confirm", { date, timeSlot: "morning", allowUnpaid: false });
  expect(kitchenChangeMessage(order, "confirm", { allowUnpaid: false })).toContain("Por revisar");
  act(() => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  click("Guardar y autorizar preparación");
  expect(save).toHaveBeenLastCalledWith("confirm", { date, timeSlot: "morning", allowUnpaid: true });
});

it("prevents saving an unchanged schedule and requires renewed consent after a slot change", () => {
  act(() => root.render(<Review current={{ ...order, confirmed: true, approved: true, stage: "queued" }} />));
  click("Cambiar fecha y franja");
  expect(host.querySelector<HTMLButtonElement>("dialog .kitchen-primary")?.disabled).toBe(true);
  const slot = host.querySelector("select")!;
  act(() => { slot.value = "midday"; slot.dispatchEvent(new Event("change", { bubbles: true })); });
  click("Guardar cambios");
  expect(save).toHaveBeenCalledExactlyOnceWith("confirm", { date, timeSlot: "midday", allowUnpaid: false });
});
