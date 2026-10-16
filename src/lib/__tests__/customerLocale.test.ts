import { describe, expect, it, vi } from "vitest";
import { customerErrorMessage } from "../i18n/customerError";
import { orderItemName } from "../catalog";
import { serviceDateLabel } from "../serviceSchedule";
import { en } from "../i18n/messages/en";
import { es } from "../i18n/messages/es";
import { whatsappQuickReplies } from "../whatsappQuickReplies";
import { whatsappOrderSummary } from "../whatsappWorkspace";
import type { Order } from "../types";
import { siteBaseUrl } from "../site";

vi.mock("server-only", () => ({}));
const delivery = vi.hoisted(() => ({ send: vi.fn(async (..._args: unknown[]) => true), guest: vi.fn(async (): Promise<string | null> => null) }));
vi.mock("../emailDelivery", () => ({ sendTrackedEmail: delivery.send }));
vi.mock("../guest", () => ({ guestLinkForEmail: delivery.guest }));
vi.mock("../correosServer", () => ({ correoApagado: vi.fn(async () => false) }));
import { sendEmail, orderConfirmationEmail, dateConfirmedEmail, zelleOrderConfirmedEmail, orderEditedEmail } from "../email";

describe("customer locale across checkout, order messages and links", () => {
  it("keeps catalog keys and interpolation variables aligned", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(es).sort());
    const variables = (s: string) => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort();
    for (const key of Object.keys(es) as (keyof typeof es)[]) expect(variables(en[key]), key).toEqual(variables(es[key]));
    expect(en["store.halfRule"]).not.toMatch(/clásicas|rellenas/);
  });
  it.each([
    ["Ese cupón venció.", "That code has expired."],
    ["Ese día ya está completo. Prueba con otro.", "That date is fully booked. Please choose another day."],
    ["Hay un pago en curso. Actualiza el pedido para comprobarlo antes de volver a pagar.", "A payment is in progress. Refresh your order to check its status before paying again."],
    ["Necesitas un mínimo de $50.00 para ese cupón.", "Your order must total at least $50.00 to use this code."],
    ['Solo quedan 2 de "Rellenas crema pastelera". Ajusta la cantidad.', 'Only 2 of "Pastry cream filled" remain. Please adjust the quantity.'],
    ["El pedido mínimo de Rellenas crema pastelera es 3 u.", "The minimum order for Pastry cream filled is 3 units."],
    ["Para delivery necesitas al menos 12 medialunas en total. Te falta 1 medialuna; puedes combinar variedades. También puedes elegir pickup.", "Delivery requires at least 12 medialunas. Add 1 more; you can mix varieties. You can also choose pickup."],
    ["Sube una imagen (foto o captura).", "Please upload an image (a photo or screenshot)."],
  ])("translates %s without losing its action", (source, translated) => {
    expect(customerErrorMessage(source, "en", "Try again")).toBe(translated);
    expect(customerErrorMessage(source, "es", "Inténtalo de nuevo")).toBe(source);
  });
  it.each([null, undefined, {}, "toString", "Unrecognized provider error"])("uses the English fallback for unknown errors", value => {
    expect(customerErrorMessage(value, "en", "Please try again.")).toBe("Please try again.");
  });
  it("localizes standard names, preserving custom products and quantities", () => {
    expect(orderItemName({ name: "Rellenas jamón & queso" }, "en")).toBe("Ham & cheese filled");
    expect(orderItemName({ productId: "special", name: "Caja Sol" }, "en")).toBe("Caja Sol");
    const order = {orderNum: "NAC-1", totalCents: 1500, paymentStatus: "pending", items: [{productId: "cf", name: "Clásicas fresh", unit: "dozen", qty: 0.5, promotionGift: true}]} as Order;
    expect(whatsappOrderSummary(order, "en")).toContain("½ dz × Classic fresh (free gift)");
    expect(whatsappOrderSummary(order, "es")).toContain("½ doc × Clásicas fresh (regalo)");
  });
  it("formats dates without changing the calendar day across daylight saving time", () => {
    expect(serviceDateLabel("2026-11-01", "en")).toBe("November 1, 2026");
    expect(serviceDateLabel("2026-11-01", "es")).toBe("1 de noviembre de 2026");
    expect(serviceDateLabel("2026-02-30", "en")).toBe("2026-02-30");
    expect(dateConfirmedEmail("NAC-1", "2026-10-16", "pickup", false, undefined, "en").body).toContain("October 16, 2026");
    expect(zelleOrderConfirmedEmail("NAC-1", "2026-10-16", "delivery", "es").body).toContain("16 de octubre de 2026</b> (entrega)");
    expect(orderEditedEmail("NAC-1", [{productId: "jq", name: "Rellenas jamón & queso", qty: 3, lineTotalCents: 1425}], 1425, {}, "en").body).toContain("Ham &amp; cheese filled × 3");
  });
  it.each(["en", "es"] as const)("keeps %s in quick-reply shop links", locale => {
    const replies = whatsappQuickReplies({ locale, products: [] });
    for (const id of ["shop", "prices"]) expect(replies.find(r => r.id === id)?.body).toContain(`/app?lang=${locale}`);
  });
  it.each(["en", "es"] as const)("keeps %s in private email links without exposing the secret as a query", async locale => {
    const base = siteBaseUrl();
    delivery.guest.mockResolvedValueOnce(`${base}/guest#private-token`);
    await sendEmail({orderId: "test", to: "customer@example.test", ...orderConfirmationEmail("NAC-1", 3000, true, locale, "pickup")});
    const payload = delivery.send.mock.calls.at(-1)![0] as {html: string; text: string};
    expect(payload.html).toContain(`href="${base}/guest?lang=${locale}#private-token"`);
    expect(payload.text).toContain(`${base}/guest?lang=${locale}#private-token`);
    expect(payload.html).not.toContain("token=private-token");
  });
  it("preserves existing query parameters and leaves external payment/account links alone", async () => {
    const base = siteBaseUrl();
    await sendEmail({to: "customer@example.test", subject: "Test", locale: "en", body: `<a href="${base}/app/pay?order=test&amp;source=email">Pay</a><a href="https://checkout.stripe.com/test">Stripe</a><a href="${base}/reset-password?token=test">Reset</a>`});
    const payload = delivery.send.mock.calls.at(-1)![0] as {html: string; text: string};
    expect(payload.html).toContain(`href="${base}/app/pay?order=test&amp;source=email&amp;lang=en"`);
    expect(payload.text).toContain(`${base}/app/pay?order=test&source=email&lang=en`);
    expect(payload.html).not.toContain("&amp;amp;");
    expect(payload.html).toContain('href="https://checkout.stripe.com/test"');
    expect(payload.html).toContain(`href="${base}/reset-password?token=test"`);
  });
});
