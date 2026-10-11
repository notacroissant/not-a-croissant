import { describe, expect, it } from "vitest";
import { es } from "../i18n/messages/es";
describe("person-neutral Spanish", () => {
  it("uses a gender-neutral login greeting", () => {
    expect(`${es["login.welcomeBack1"]} ${es["login.welcomeBack2"]}`).toBe("Qué gusto verte de nuevo");
  });
  it("does not address customers with gendered greetings or labels", () => {
    const keys = ["ordering.browseFirst", "ordering.faqOrder", "faq.a3", "terms.intro", "terms.orders.p1a", "account.refTitle", "account.refBody", "invite.readyTitle"] as const;
    for (const key of keys) expect(es[key]).not.toMatch(/bienvenido|bienvenida a|como invitado|los invitados|tu amigo|invita a un amigo|¡listo!/i);
  });
});
