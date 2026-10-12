// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clearPromotionLink, selectPromotionLink, usePromotionLink } from "../promotionLinkClient";
import { useLinkedPromotionCheckout } from "@/components/portal/useLinkedPromotionCheckout";
let host: HTMLDivElement, root: Root;
const apply = vi.fn(async () => {});
function Harness({ ready = true, busy = false, validationKey = "cart1:guest", appliedCode, initialInput = "" }: { ready?: boolean; busy?: boolean; validationKey?: string; appliedCode?: string; initialInput?: string }) {
  const promotion = usePromotionLink(); const [input, setInput] = useState(initialInput);
  useLinkedPromotionCheckout({ promotion, input, ready, busy, validationKey, appliedCode, select: setInput, apply });
  return <span>{input}</span>;
}
beforeEach(() => { vi.useFakeTimers(); vi.clearAllMocks(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); clearPromotionLink(); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); clearPromotionLink(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const tick = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(400); }); };
it("prefills and validates once, including when the input already has that code", async () => {
  selectPromotionLink("MALVINAS"); await act(async () => root.render(<Harness initialInput="MALVINAS" />)); await tick();
  expect(host.textContent).toBe("MALVINAS"); expect(apply).toHaveBeenCalledTimes(1);
  await act(async () => root.render(<Harness initialInput="MALVINAS" />)); await tick(); expect(apply).toHaveBeenCalledTimes(1);
});
it("waits for the cart and authentication rather than validating an empty order", async () => {
  selectPromotionLink("MALVINAS"); await act(async () => root.render(<Harness ready={false} />)); await tick(); expect(apply).not.toHaveBeenCalled();
  await act(async () => root.render(<Harness ready />)); await tick(); expect(apply).toHaveBeenCalledTimes(1);
});
it("revalidates for a changed cart or signed-in account, without loops", async () => {
  selectPromotionLink("MALVINAS"); await act(async () => root.render(<Harness />)); await tick();
  await act(async () => root.render(<Harness validationKey="cart2:guest" />)); await tick();
  await act(async () => root.render(<Harness validationKey="cart2:verified-member" />)); await tick();
  expect(apply).toHaveBeenCalledTimes(3);
});
it("does not automatically retry an already applied promotion", async () => {
  selectPromotionLink("MALVINAS"); await act(async () => root.render(<Harness appliedCode="MALVINAS" />)); await tick(); expect(apply).not.toHaveBeenCalled();
});
it("cancels the scheduled request when the customer removes the promotion", async () => {
  selectPromotionLink("MALVINAS"); await act(async () => root.render(<Harness />));
  await act(async () => clearPromotionLink()); await tick(); expect(apply).not.toHaveBeenCalled();
});
it("waits for an in-flight validation before retrying for a new cart", async () => {
  selectPromotionLink("MALVINAS"); await act(async () => root.render(<Harness busy />)); await tick(); expect(apply).not.toHaveBeenCalled();
  await act(async () => root.render(<Harness validationKey="cart2" />)); await tick(); expect(apply).toHaveBeenCalledTimes(1);
});
