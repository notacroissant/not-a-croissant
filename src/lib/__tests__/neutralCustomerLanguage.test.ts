import { describe, expect, it } from "vitest";
import { es } from "../i18n/messages/es";

/** Customer-facing Spanish must not assume a reader's gender. */
describe("trato neutro en los textos dirigidos a clientes", () => {
  it("saluda a cualquier persona sin usar bienvenido o bienvenida", () => {
    const heading = [es["login.welcomeBack1"], es["login.welcomeBack2"]].join(" ");
    expect(heading).toBe("Qué gusto verte de nuevo");
    expect(heading).not.toMatch(/bienvenid[oa]/i);
  });

  it("evita el masculino genérico al dirigirse a quien compra o recibe una invitación", () => {
    const keys = [
      "ordering.browseFirst", "ordering.faqOrder", "faq.a3",
      "terms.intro", "terms.orders.p1a", "account.refTitle",
      "account.refBody", "invite.readyTitle",
    ] as const;
    for (const key of keys) {
      expect(es[key], key).not.toMatch(/bienvenido a Not|bienvenida a Not|como invitado|los invitados|tu amigo|invita a un amigo|¡listo!/i);
    }
  });
});
