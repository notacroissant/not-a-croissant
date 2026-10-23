// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import WhatsappConsent from "@/components/portal/WhatsappConsent";

it("shows an unchecked independent WhatsApp disclosure and requires an affirmative click", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div"), root = createRoot(host), change = vi.fn(); document.body.append(host);
  try {
    await act(async () => root.render(createElement(WhatsappConsent, { checked: false, onChange: change, locale: "en" })));
    const input = host.querySelector<HTMLInputElement>('input[name="whatsappConsent"]')!;
    expect(input.checked).toBe(false); expect(change).not.toHaveBeenCalled();
    expect(host.textContent).toContain("consent is not required to buy"); expect(host.textContent).toContain("Choose either WhatsApp or SMS");
    await act(async () => input.closest("label")!.click()); expect(change).toHaveBeenCalledWith(true);
    await act(async () => root.render(createElement(WhatsappConsent, { checked: false, onChange: change, locale: "es" })));
    expect(host.textContent).toContain("no es requisito para comprar"); expect(host.textContent).toContain("STOP o BAJA");
  } finally { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); }
});

