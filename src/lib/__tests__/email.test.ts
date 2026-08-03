import { describe, expect, it, vi } from "vitest";

// email.ts is server-only and reads the site URL from the env.
vi.mock("server-only", () => ({}));

import { escapeHtml, newOrderAdminEmail, announcementEmail } from "../email";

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
});

describe("announcementEmail", () => {
  it("escapa el cuerpo y el preheader", () => {
    const mail = announcementEmail("Novedad", EVIL);
    expect(mail.body).not.toContain("<a href=\"https://phishing.example\"");
    expect(mail.preview).not.toContain("<a href");
  });
});
