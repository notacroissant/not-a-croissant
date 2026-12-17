import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import OrderCard from "@/components/kitchen/OrderCard";
import { kitchenDemo } from "../kitchenDemo";
import type { KitchenOrder } from "../kitchen";

const orders = kitchenDemo("2026-09-19").orders;
const render = (order: KitchenOrder, admin = true) => renderToStaticMarkup(<OrderCard order={order} admin={admin} disabled={false} onReady={() => {}} onAdvance={() => {}} onUndo={() => {}} onReview={() => {}} />);

describe("a direct action for each kitchen order", () => {
  it("lets confirmed baked and frozen orders be marked ready without recording a start", () => {
    for (const order of [orders[0], orders[2]]) {
      const html = render(order);
      expect(html).toContain('class="kitchen-primary">Marcar listo');
      expect(html).toContain("Cuando esté preparado y empaquetado. Se avisa al cliente.");
      expect(html).toMatch(/<details[^>]*>[\s\S]*Registrar en preparación[\s\S]*<\/details>/);
      expect(html).not.toContain("Confirmar fecha y franja →");
      expect(html).not.toContain("Autorizar preparación →");
    }
  });
  it("offers one review entry instead of separate date and unpaid authorization actions", () => {
    const html = render(orders[5]);
    expect(html).toContain("Confirmar fecha y franja →");
    expect(html).not.toContain("Autorizar preparación →");
    expect(html).not.toContain("Autorizar sin pago</button>");
    expect(html).not.toContain("Marcar listo →");
    expect(render(orders[5], false)).toContain("Administración debe revisar");
  });
  it("only offers approval for confirmed unpaid orders with valid products to admins", () => {
    const order = { ...orders[5], confirmed: true };
    const html = render(order);
    expect(html).toContain("Autorizar preparación →");
    expect(html).toContain("Cambiar fecha y franja");
    expect(html).not.toContain("Confirmar fecha y franja →");
    expect(render(order, false)).not.toContain("Autorizar preparación →");
    expect(render({ ...order, lines: [] })).not.toContain("Autorizar preparación →");
    expect(render({ ...order, approved: true })).toContain("Marcar listo →");
  });
  it("explains why production staff cannot hand off an unpaid order", () => {
    const html = render({ ...orders[3], paid: false, paymentPending: true }, false);
    expect(html).toContain('disabled="">Marcar entregado');
    expect(html).toContain("administración debe autorizar la entrega");
  });
  it("removes ready when an authorization is invalidated during preparation", () => {
    const html = render({ ...orders[1], approved: false, paid: false, paymentPending: true });
    expect(html).not.toContain("Marcar listo →");
    expect(html).toContain("Administración debe revisar");
  });
});
