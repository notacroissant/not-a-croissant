import { describe, expect, it } from "vitest";
import { filterQuickReplies, quickReplyDraft, whatsappQuickReplies, type QuickReplyContext, type ReplyProduct } from "../whatsappQuickReplies";
import type { WhatsappCustomerOrder } from "../whatsappCustomer";

const order: WhatsappCustomerOrder = { id: "one", orderNum: "NAC-ONE", userId: "customer-one", customerName: "Valen", customerEmail: "valen@example.test", customerPhone: "+15555550101", items: [], totalCents: 3000, status: 0, fulfillment: "pickup", paymentMethod: "zelle", paymentStatus: "pending", cancelledAt: null, confirmedDate: null, pickupDate: "2026-10-16", timeSlot: "morning", createdAt: 1 };
const reply = (id: string, patch: Partial<QuickReplyContext> = {}) => whatsappQuickReplies({ locale: "es", name: "Valen", order, ...patch }).find(r => r.id === id)!;
const product = { id: "classic", nameEs: "Clásicas", nameEn: "Classics", unit: "dozen", priceCents: 3200, active: true, sortOrder: 0 } as ReplyProduct;
describe("WhatsApp quick replies", () => {
  it("uses one language and a safe customer greeting without an agent signature", () => {
    expect(reply("hello").body).toBe("¡Hola, Valen! Bienvenido a Not a Croissant. Lo nuestro son las medialunas. ¿En qué te ayudamos?");
    expect(reply("hello", { locale: "en" }).body).toContain("Hi Valen! Welcome");
    expect(reply("hello", { locale: "en" }).body).not.toContain("Hola");
    expect(reply("hello", { name: "person@example.test" }).body).toContain("¡Hola!");
    expect(reply("hello", { name: "Valen\nhttps://example.test" }).body).not.toContain("https");
  });
  it("never confirms requested dates or slots, invalid dates or cancelled orders", () => {
    expect(reply("date").unavailable).toContain("Confirma primero");
    expect(reply("order").body).toContain("Fecha pendiente");
    expect(reply("date", { order: { ...order, confirmedDate: "2026-10-16" } }).body).toContain("16 de octubre de 2026");
    expect(reply("date", { order: { ...order, confirmedDate: "2026-10-16" } }).body).not.toContain("mañana");
    expect(reply("date", { order: { ...order, confirmedDate: "2026-10-16", confirmedTimeSlot: "morning" } }).body).toContain("Por la mañana");
    expect(reply("date", { order: { ...order, confirmedDate: "2026-02-30" } }).unavailable).toBeTruthy();
    expect(reply("date", { order: { ...order, confirmedDate: "2026-10-16", cancelledAt: 1 } }).unavailable).toBeTruthy();
  });
  it("distinguishes a ready delivery from an order actually on its way", () => {
    expect(reply("status", { order: { ...order, status: 2, fulfillment: "delivery" } }).body).toContain("todavía no ha salido");
    expect(reply("status", { order: { ...order, status: 3, fulfillment: "delivery" } }).body).toContain("está en reparto");
    expect(reply("status", { order: { ...order, status: 3, fulfillment: "pickup" } }).body).not.toContain("reparto");
    expect(reply("status", { order: { ...order, status: 2, cancelledAt: 1 } }).body).toContain("cancelado");
    expect(reply("status", { order: { ...order, status: 4, paymentStatus: "refunded" } }).body).toContain("reembolsado");
  });
  it("uses payment state and outstanding balance without requesting a second full payment", () => {
    expect(reply("payment").body).toContain("todavía no necesitas pagar");
    expect(reply("payment", { order: { ...order, paymentStatus: "paid" } }).body).toContain("está confirmado");
    const due = reply("payment", { order: { ...order, paymentStatus: "paid", balanceDueCents: 500 } }).body;
    expect(due).toContain("$5"); expect(due).not.toContain("$30");
    expect(reply("payment", { order: { ...order, paymentStatus: "failed" } }).body).toContain("antes de intentarlo otra vez");
    expect(reply("payment", { order: { ...order, paymentStatus: "refunded" } }).body).toContain("reembolsado");
    expect(reply("zelle").body).toContain("Verificaremos el pago");
  });
  it("uses supplied public catalog prices, excludes inactive products and labels stock and minimums", () => {
    expect(reply("prices", { products: null }).unavailable).toBeTruthy();
    const products: ReplyProduct[] = [product, { ...product, id: "filled", nameEs: "Rellenas", unit: "unit", priceCents: 525, dozenPriceCents: 5500, minQty: 3, stock: 0 }, { ...product, id: "hidden", nameEs: "Ocultas", active: false }];
    const text = reply("prices", { products }).body;
    expect(text).toContain("Clásicas: $32/docena"); expect(text).toContain("$5.25/unidad · $55/docena · mínimo 3 · agotado");
    expect(text).not.toContain("Ocultas"); expect(text).not.toContain("$30");
    expect(reply("prices", { products: [{ ...product, priceCents: 3400 }] }).body).toContain("$34/docena");
    expect(reply("prices", { products: Array.from({ length: 50 }, (_, i) => ({ ...product, nameEs: `Variedad ${i}` })) }).body.length).toBeLessThanOrEqual(1600);
  });
  it("searches across categories and accents, and explains unavailable order replies", () => {
    const replies = whatsappQuickReplies({ locale: "es", products: [product] });
    expect(filterQuickReplies(replies, "care", "menu precio").map(r => r.id)).toEqual(["prices"]);
    expect(filterQuickReplies(replies, "payments", "").map(r => r.id)).toEqual(["payment", "zelle"]);
    expect(reply("order", { order: null }).unavailable).toContain("Vincula un pedido");
    expect(reply("status", { order: null }).body).toBe("");
  });
  it("preserves the existing draft and enforces the provider's 1600-character limit", () => {
    expect(quickReplyDraft("Texto mío", "Respuesta")).toEqual({ text: "Texto mío\n\nRespuesta", fits: true });
    expect(quickReplyDraft("a".repeat(1590), "b".repeat(8)).fits).toBe(true);
    expect(quickReplyDraft("a".repeat(1590), "b".repeat(9)).fits).toBe(false);
    expect(quickReplyDraft("Keep me", "").fits).toBe(false);
  });
});
