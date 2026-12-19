import { describe, expect, it, vi } from "vitest";

// email.ts is server-only and reads the site URL from the env.
vi.mock("server-only", () => ({}));
const delivery = vi.hoisted(() => ({ send: vi.fn(async (..._args: unknown[]) => true), guest: vi.fn(async (): Promise<string | null> => null) }));
vi.mock("../emailDelivery", () => ({ sendTrackedEmail: delivery.send }));
vi.mock("../guest", () => ({ guestLinkForEmail: delivery.guest }));
vi.mock("../correosServer", () => ({ correoApagado: vi.fn(async () => false) }));

import {
  sendEmail,
  escapeHtml,
  newOrderAdminEmail,
  announcementEmail,
  cartReminderEmail,
  fromHeader,
  htmlToText,
  shell,
  teamInviteEmail,
  orderConfirmationEmail,
  statusChangeEmail,
  zelleProofReceivedEmail,
  zelleOrderConfirmedEmail,
  paymentConfirmedEmail,
  dateConfirmedEmail,
  orderCancelledEmail,
  paymentReminderEmail,
  subscriptionOrderEmail,
  refundEmail,
  orderEditedEmail,
  weeklySummaryEmail,
  newsletterWelcomeEmail,
} from "../email";
import { CORREOS, esCorreoId, type CorreoId } from "../correos";

/** What a customer could type as their name at sign-up. */
const EVIL = '<a href="https://phishing.example">Ver pedido</a>';

describe("escapeHtml", () => {
  it("neutraliza los caracteres con los que se arma HTML", () => {
    expect(escapeHtml('<b>"x"</b> & y')).toBe("&lt;b&gt;&quot;x&quot;&lt;/b&gt; &amp; y");
  });

  it("tolera valores vacíos", () => {
    expect(escapeHtml("")).toBe("");
  });
});

describe("newOrderAdminEmail", () => {
  const base = {
    orderNum: "NAC-ABC123",
    customerName: EVIL,
    customerEmail: "cliente@example.com",
    itemsText: "1 doc clásicas",
    totalCents: 2500,
    paymentMethod: "card",
    fulfillment: "pickup",
    pickupDate: "2026-08-07",
    isZellePending: false,
  };

  it("no deja pasar el HTML que escribió el cliente", () => {
    const mail = newOrderAdminEmail(base);
    // El link de phishing no puede llegar como markup al mail que lee el obrador.
    expect(mail.body).not.toContain("<a href=\"https://phishing.example\"");
    expect(mail.body).toContain("&lt;a href=");
  });

  it("tampoco por el preheader, que también se interpola en el HTML", () => {
    const mail = newOrderAdminEmail(base);
    expect(mail.preview).not.toContain("<a href");
    expect(mail.preview).toContain("&lt;a href=");
  });

  it("sigue mostrando los datos reales del pedido", () => {
    const mail = newOrderAdminEmail({ ...base, customerName: "Ana" });
    expect(mail.body).toContain("Ana");
    expect(mail.body).toContain("cliente@example.com");
    expect(mail.subject).toContain("NAC-ABC123");
  });

  // El nombre estaba cubierto; los otros tres campos que también llegan en el
  // body del pedido no, y por ahí se coló el método de pago. Van uno por uno
  // para que el test diga CUÁL se rompió, no sólo que algo se rompió.
  it.each([["el método de pago", "paymentMethod"], ["el detalle del pedido", "itemsText"], ["la fecha", "pickupDate"]])(
    "tampoco por %s",
    (_label, field) => {
      const mail = newOrderAdminEmail({ ...base, customerName: "Ana", [field]: EVIL });
      expect(mail.body).not.toContain("<a href=\"https://phishing.example\"");
      expect(mail.body).toContain("&lt;a href=");
    }
  );

  it("los métodos que sí existen siguen saliendo en español", () => {
    expect(newOrderAdminEmail({ ...base, paymentMethod: "card" }).body).toContain("Tarjeta");
    expect(newOrderAdminEmail({ ...base, paymentMethod: "zelle" }).body).toContain("Zelle");
    expect(newOrderAdminEmail({ ...base, reservation: true }).body).toContain("Reserva");
  });
});

describe("teamInviteEmail", () => {
  const URL_OK = "https://notacroissant.com/invite?token=abc";

  it("nombra a quien invita por su NOMBRE, no por su casilla", () => {
    const mail = teamInviteEmail("editor", URL_OK, "Luna");
    expect(mail.subject).toContain("Luna");
    expect(mail.body).toContain("Luna");
    expect(mail.subject).not.toContain("@");
  });

  it("sin nombre, no enseña ninguna direccion", () => {
    // Este es el objetivo entero: la casilla de quien invita no puede viajar
    // en cada invitacion, ni en el asunto ni en el cuerpo.
    const mail = teamInviteEmail("editor", URL_OK, "");
    expect(mail.subject).toBe("Te invitaron a Not a Croissant 🥐");
    expect(mail.subject).not.toContain("@");
    expect(mail.body).not.toContain("@");
    expect(mail.body).toContain("Te invitaron");
  });

  it("escapa el nombre, que lo escribe una persona", () => {
    const mail = teamInviteEmail("editor", URL_OK, EVIL);
    expect(mail.body).not.toContain('<a href="https://phishing.example"');
  });

  // La invitacion es el UNICO correo que no puede saber el idioma de quien lo
  // recibe: esa persona todavia no tiene cuenta. Lo elige quien invita, y el
  // `locale` que devuelve el constructor es lo que hace que el marco del correo
  // (encabezado y pie) hable el mismo idioma que la carta.
  it("viaja con su idioma, para que el marco no quede en otro", () => {
    expect(teamInviteEmail("editor", URL_OK, "Luna", "en").locale).toBe("en");
    expect(teamInviteEmail("editor", URL_OK, "Luna", "es").locale).toBe("es");
    expect(teamInviteEmail("editor", URL_OK, "Luna").locale).toBe("es"); // sin elegir, espanol
  });

  it("en ingles, la carta esta en ingles", () => {
    const mail = teamInviteEmail("editor", URL_OK, "Luna", "en");
    expect(mail.subject).toContain("invited");
    expect(mail.body).not.toContain("Te invitaron");
  });

  it("dice el rol y lleva el enlace", () => {
    const mail = teamInviteEmail("editor", URL_OK, "Luna");
    // En el HTML va en minuscula: la mayuscula la pone el CSS del correo.
    expect(mail.body).toContain("editor");
    expect(mail.body).toContain(URL_OK);
  });
});

describe("encabezado de la marca", () => {
  // Gmail en modo oscuro invierte los colores del correo pero no las imagenes:
  // el granate del encabezado se volvia rosa claro y el logotipo crema quedaba
  // ilegible encima. Ahora fondo y logotipo son la misma imagen, y por eso hay
  // una por idioma: la bajada va dentro.
  const es = shell("<p>Hola</p>", undefined, "es");
  const en = shell("<p>Hi</p>", undefined, "en");

  it("usa la imagen horneada del idioma que corresponde", () => {
    expect(es).toContain("/email-header-es.png");
    expect(en).toContain("/email-header-en.png");
    expect(es).not.toContain("email-header-en");
  });

  it("ya no pinta el fondo del encabezado con el logotipo aparte", () => {
    expect(es).not.toContain("logo-wordmark-cream.png");
  });

  it("con las imagenes bloqueadas queda la marca y la bajada legibles", () => {
    expect(es).toContain('alt="Not a Croissant \u2014 Medialunas \u00b7 72 horas \u00b7 sin atajos"');
    expect(en).toContain('alt="Not a Croissant \u2014 Medialunas \u00b7 72 hours \u00b7 no shortcuts"');
    expect(es).toContain("color:#f5efe4"); // el color del alt, o se lee granate sobre granate
  });

  it("pide a los clientes de correo que no inviertan nada", () => {
    expect(es).toContain('name="color-scheme" content="light dark"');
    expect(es).toContain('name="supported-color-schemes"');
  });

  it("sigue siendo una sola imagen: el resto del correo es texto", () => {
    expect(es.match(/<img\b/g) ?? []).toHaveLength(1);
  });

  it("no manda comentarios de HTML dentro del correo", () => {
    expect(es).not.toContain("<!--");
  });
});

describe("announcementEmail", () => {
  it("escapa el cuerpo y el preheader", () => {
    const mail = announcementEmail("Novedad", EVIL);
    expect(mail.body).not.toContain("<a href=\"https://phishing.example\"");
    expect(mail.preview).not.toContain("<a href");
  });
});

describe("fromHeader", () => {
  it("pone el nombre de la marca aunque la variable traiga solo la casilla", () => {
    expect(fromHeader("hola@notacroissant.com")).toBe("Not a Croissant <hola@notacroissant.com>");
  });
  it("pisa el nombre que venga escrito (de ahi salia “Luna”)", () => {
    expect(fromHeader("Luna <hola@notacroissant.com>")).toBe("Not a Croissant <hola@notacroissant.com>");
  });
  it("aguanta espacios de mas", () => {
    expect(fromHeader("  Otra Cosa < hola@notacroissant.com > ")).toBe("Not a Croissant <hola@notacroissant.com>");
  });
});

describe("htmlToText", () => {
  it("deja el texto legible sin etiquetas", () => {
    expect(htmlToText("<p>Hola <b>Ana</b></p><p>Tu pedido <i>#0042</i></p>")).toBe("Hola Ana\n\nTu pedido #0042");
  });
  it("conserva el destino de los links", () => {
    expect(htmlToText('<a href="https://x.com/a">Pagar</a>')).toBe("Pagar (https://x.com/a)");
  });
  it("convierte las listas en vinetas", () => {
    expect(htmlToText("<ul><li>Uno</li><li>Dos</li></ul>")).toBe("· Uno\n· Dos");
  });
  it("devuelve las entidades a su caracter", () => {
    expect(htmlToText("<p>Pan &amp; queso &quot;rico&quot;</p>")).toBe('Pan & queso "rico"');
  });
});

/**
 * El nombre del correo viaja DENTRO de lo que devuelve cada plantilla, porque
 * las rutas hacen `sendEmail({ to, ...mail })` y así no tienen que acordarse de
 * nada. El precio de esa comodidad es que una plantilla nueva sin nombre se
 * cuela sin ruido: se manda siempre, y el interruptor del panel no la apaga.
 * Nadie revisa que un correo NO llegue, así que lo revisa esto.
 */
describe("cada plantilla dice qué correo es", () => {
  const llamadas: Record<string, { correo?: string }> = {
    orderConfirmationEmail: orderConfirmationEmail("NAC-1", 2000, false),
    "statusChangeEmail(listo)": statusChangeEmail("NAC-1", 2, "pickup"),
    "statusChangeEmail(en camino)": statusChangeEmail("NAC-1", 3, "delivery"),
    "statusChangeEmail(entregado)": statusChangeEmail("NAC-1", 4, "delivery"),
    zelleProofReceivedEmail: zelleProofReceivedEmail("NAC-1"),
    paymentConfirmedEmail: paymentConfirmedEmail("NAC-1", 2000),
    newOrderAdminEmail: newOrderAdminEmail({
      orderNum: "NAC-1",
      customerName: "Ana",
      customerEmail: "a@b.com",
      itemsText: "1 docena",
      totalCents: 2000,
      paymentMethod: "zelle",
      fulfillment: "pickup",
      pickupDate: null,
      isZellePending: true,
    }),
    dateConfirmedEmail: dateConfirmedEmail("NAC-1", "2026-09-10", "pickup"),
    orderCancelledEmail: orderCancelledEmail("NAC-1", null, false),
    paymentReminderEmail: paymentReminderEmail("NAC-1", 2000, "id", "delivery-ready"),
    subscriptionOrderEmail: subscriptionOrderEmail("NAC-1", 2000, "id"),
    refundEmail: refundEmail("NAC-1", 500, true, true),
    orderEditedEmail: orderEditedEmail("NAC-1", [{ name: "Medialuna", qty: 12, lineTotalCents: 2000 }], 2000, {}),
    teamInviteEmail: teamInviteEmail("admin", "https://x.test/i", "Ana"),
    weeklySummaryEmail: weeklySummaryEmail({
      paidCount: 3,
      revenueCents: 6000,
      pendingCents: 0,
      topProduct: "Medialuna",
      expenseCents: 1000,
      netCents: 5000,
    }),
    newsletterWelcomeEmail: newsletterWelcomeEmail(),
    cartReminderEmail: cartReminderEmail("es"),
  };

  for (const [nombre, mail] of Object.entries(llamadas)) {
    it(`${nombre} lleva un nombre del catálogo`, () => {
      expect(esCorreoId(mail.correo)).toBe(true);
    });
  }

  it("el de anuncios NO lleva nombre: no es automático y no se apaga desde ahí", () => {
    expect((announcementEmail("Hola", "Texto") as { correo?: string }).correo).toBeUndefined();
  });

  it("los tres correos de estado son tres nombres distintos", () => {
    const ids = [2, 3, 4].map((n) => statusChangeEmail("NAC-1", n as 2 | 3 | 4, "delivery").correo);
    expect(new Set(ids).size).toBe(3);
  });

  it("todo correo del catálogo tiene quien lo mande", () => {
    const deLasPlantillas = new Set(Object.values(llamadas).map((m) => m.correo));
    // El aviso de error no sale de una plantilla: lo arma notifyError.ts.
    const sinPlantilla: CorreoId[] = ["aviso-error"];
    const huerfanos = CORREOS.filter((c) => !deLasPlantillas.has(c.id) && !sinPlantilla.includes(c.id));
    expect(huerfanos.map((c) => c.id)).toEqual([]);
  });
});


describe("Bake at Home emails for frozen purchases", () => {
  it.each(["es", "en"] as const)("only sends the Bake at Home guide after payment is confirmed (%s)", locale => {
    const saved = orderConfirmationEmail("NAC-FROZEN", 3000, false, locale, "delivery", true);
    const paid = paymentConfirmedEmail("NAC-FROZEN", 3000, locale, true);
    expect(saved.body).not.toContain("/bake-at-home");
    expect(saved.body).toContain(locale === "en" ? "Bake at Home guide" : "guía Bake at Home");
    expect(paid.body).toContain(`https://www.notacroissant.com/bake-at-home?lang=${locale}`);
    expect(paid.body).toContain(locale === "en" ? "vacuum-sealed" : "envasadas al vacío");
    expect(htmlToText(paid.body)).toContain("/bake-at-home");
  });

  it("does not include a guide in fresh-only receipts or payments", () => {
    expect(orderConfirmationEmail("NAC-FRESH", 3000, false, "en", "pickup").body).not.toContain("/bake-at-home");
    expect(paymentConfirmedEmail("NAC-FRESH", 3000, "en").body).not.toContain("/bake-at-home");
  });
});

describe("customer checkout / payment lifecycle wording", () => {
  const orderItems = [{ name: "Clásicas congeladas", productId: "cz", qty: 3.75, unit: "dozen" as const }];
  it.each(["es", "en"] as const)("saves a delivery request without suggesting payment or confirmed date (%s)", locale => {
    const mail = orderConfirmationEmail("NAC-REQ45", 15000, false, locale, "delivery", true,
      { items: orderItems, requestedDate: "2026-11-13", timeSlot: "morning" });
    expect(mail.subject).toContain(locale === "en" ? "date pending" : "fecha pendiente");
    expect(mail.body).toContain(locale === "en" ? "Requested date (not confirmed)" : "Fecha solicitada (sin confirmar)");
    expect(mail.body).toContain(locale === "en" ? "Please do not pay yet" : "Todavía no envíes el pago");
    expect(mail.body).toContain("45 u");
    expect(mail.body).toContain("NAC-REQ45");
    expect(mail.body).not.toContain("https://www.notacroissant.com/bake-at-home");
    expect(mail.body).not.toMatch(/Order confirmed|Pedido confirmado|payment received|pago confirmado/i);
  });
  it.each(["es", "en"] as const)("never describes an unfinished card checkout as paid (%s)", locale => {
    const mail = orderConfirmationEmail("NAC-CARD", 3500, false, locale, "pickup", false);
    expect(mail.subject).toContain(locale === "en" ? "payment not confirmed" : "pago sin confirmar");
    expect(mail.body).toContain(locale === "en" ? "card payment is NOT confirmed" : "pago con tarjeta NO está confirmado");
    expect(mail.body).toContain(locale === "en" ? "still finishing checkout" : "todavía terminas el checkout");
  });
  it("does not request money for a fully discounted $0 order", () => {
    const mail = orderConfirmationEmail("NAC-ZERO", 0, false, "en", "pickup");
    expect(mail.subject).toContain("no payment needed");
    expect(mail.body).toContain("No payment is required");
    expect(mail.body).toContain("pickup date");
    expect(mail.body).not.toContain("card payment is NOT confirmed");
  });
  it("keeps pending-Zelle pickup separate from proof accepted and verified payment", () => {
    const saved = orderConfirmationEmail("NAC-ZELLE", 3000, true, "en", "pickup");
    const proof = zelleProofReceivedEmail("NAC-ZELLE", "en");
    const accepted = zelleOrderConfirmedEmail("NAC-ZELLE", "2026-11-13", "pickup", "en");
    const paid = paymentConfirmedEmail("NAC-ZELLE", 3000, "en");
    expect(saved.body).toContain("NOT paid");
    expect(proof.body).toContain("not a confirmed bank payment");
    expect(accepted.subject).toContain("bank pending");
    expect(accepted.body).toContain("Bank verification is handled separately");
    expect(paid.subject).toContain("Payment confirmed");
  });
  it("correctly says picked up rather than delivered when a pickup closes", () => {
    expect(statusChangeEmail("NAC-PICK", 4, "pickup", "en").subject).toContain("picked up");
    expect(statusChangeEmail("NAC-PICK", 4, "pickup", "es").subject).toContain("Retiraste");
    expect(statusChangeEmail("NAC-DEL", 4, "delivery", "en").subject).toContain("delivered");
    expect(statusChangeEmail("NAC-READY", 2, "delivery", "en").body).not.toContain("Heading out for delivery soon");
  });
  it("date confirmation enables payment but is not bank payment confirmation", () => {
    const awaiting = dateConfirmedEmail("NAC-DATE", "2026-11-13", "delivery", true, "id", "en", "morning", true, 15000);
    expect(awaiting.subject).toContain("payment pending");
    expect(awaiting.body).toContain("$150.00");
    expect(awaiting.body).toContain("View Zelle payment instructions");
    expect(awaiting.body).not.toContain("Payment confirmed");
    const alreadyPaid = dateConfirmedEmail("NAC-DATE", "2026-11-13", "delivery", false, "id", "en");
    expect(alreadyPaid.subject).not.toContain("payment pending");
    expect(alreadyPaid.body).not.toContain("Pay now");
  });
  it("only says that an extra balance is uncharged, never that the full order is unpaid", () => {
    expect(orderEditedEmail("NAC-EDIT", [], 4500, { dueCents: 1000 }, "en").body).toContain("not charged this additional amount");
    expect(orderEditedEmail("NAC-EDIT", [], 4500, { dueCents: 1000 }, "es").body).toContain("No hemos cobrado esa diferencia");
  });
});

describe("customer email accuracy", () => {
  it.each(["es", "en"] as const)("does not claim payment or a new 72-hour wait on receipt (%s)", locale => {
    for (const isZelle of [true, false]) {
      const mail = orderConfirmationEmail("NAC-123", 3000, isZelle, locale, "pickup");
      expect(mail.body).not.toMatch(/72|Recibimos tu pago|We received your.*payment/);
      expect(mail.body).toContain("$30.00");
    }
  });
  it.each([true, false])("delivery asks customers to wait before paying, including regular checkout (%s)", zelle => {
    expect(orderConfirmationEmail("NAC-1", 4000, zelle, "en", "delivery").body).toContain("Please do not pay yet");
    expect(orderConfirmationEmail("NAC-1", 4000, zelle, "es", "delivery").body).toContain("Todavía no envíes el pago");
  });
  it("distinguishes manual refunds from online refunds in the body and inbox preview", () => {
    const manual = [refundEmail("NAC-1", 500, true, false, "en"), orderCancelledEmail("NAC-1", 3000, false, "en")];
    for (const mail of manual) {
      expect(mail.body).toContain("does not confirm that the money has been returned");
      expect(mail.preview).toContain("to be arranged");
    }
    expect(refundEmail("NAC-1", 500, true, true, "en").body).toContain("We initiated");
    expect(orderEditedEmail("NAC-1", [], 2500, {refundCents:500, refundOnline:false}, "es").body).toContain("no se ha devuelto automáticamente");
  });
  it("does not promise automatic cancellation for all weekly deliveries", () => {
    expect(subscriptionOrderEmail("NAC-1", 3000, "id", "en").body).not.toContain("cancels itself");
  });
  it("uses the subscription reason and selected language in welcome emails", () => {
    for (const locale of ["es", "en"] as const) {
      const mail = newsletterWelcomeEmail(locale);
      const html = shell(mail.body, mail.preview, locale, mail.footerNote);
      expect(html).toContain(`lang="${locale}"`);
      expect(html).not.toContain("automatically for your order");
      expect(html).not.toContain("automáticamente por tu pedido");
    }
  });
  it("keeps a working private order link in HTML and plain text", async () => {
    const link = "https://notacroissant.com/guest#test-private-token";
    delivery.guest.mockResolvedValueOnce(link);
    await sendEmail({orderId:"order-test", to:"customer@example.com", ...orderConfirmationEmail("NAC-1",3000,true,"en","pickup")});
    expect(delivery.send.mock.calls.at(-1)?.[0]).toMatchObject({ reply_to: "orders@notacroissant.com" });
    const payload = delivery.send.mock.calls.at(-1)![0] as unknown as { html:string; text:string };
    expect(payload.html).toContain(`href="${link}"`);
    expect(payload.text).toContain(link);
    expect(payload.html).not.toContain('/app/orders"');
    expect(payload.html).not.toContain("Unsubscribe");
  });
  it("shows a visible unsubscribe link as well as one-click headers", async () => {
    const url = "https://notacroissant.com/api/unsubscribe?e=test&t=signed";
    await sendEmail({to:"customer@example.com", ...newsletterWelcomeEmail("en"), unsubscribeUrl:url});
    const payload = delivery.send.mock.calls.at(-1)![0] as unknown as { html:string; text:string; headers:Record<string,string> };
    expect(payload.html).toContain("Unsubscribe from these updates");
    expect(payload.text).toContain(url);
    expect(payload.headers["List-Unsubscribe"]).toBe(`<${url}>`);
  });
});




describe("cancellation explanations", () => {
  it.each(["es", "en"] as const)("includes the escaped reason for paid and unpaid orders (%s)", locale => {
    const reason = '24 hours required.\n<b>Call us</b> & $&';
    for (const refunded of [null, 1500]) for (const online of [true, false]) {
      const mail = orderCancelledEmail("TEST-1", refunded, online, locale, reason);
      expect(mail.body).toContain(locale === "en" ? "Reason for cancellation" : "Motivo de cancelación");
      expect(mail.body).toContain('24 hours required.<br />&lt;b&gt;Call us&lt;/b&gt; &amp; $&');
      expect(mail.body).not.toContain('<b>Call us</b>');
      expect(htmlToText(mail.body)).toContain('24 hours required.');
    }
  });
  it("keeps historical calls without a reason valid", () => {
    expect(orderCancelledEmail("TEST-1", null, false, "en").body).not.toContain("Reason for cancellation");
  });
});
