import { describe, expect, it, vi } from "vitest";

// email.ts is server-only and reads the site URL from the env.
vi.mock("server-only", () => ({}));

import { escapeHtml, newOrderAdminEmail, announcementEmail, fromHeader, htmlToText, shell, teamInviteEmail } from "../email";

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
