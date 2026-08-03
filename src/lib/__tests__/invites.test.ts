import { describe, expect, it } from "vitest";
import {
  INVITE_TTL_MS,
  isEmail,
  isInvitableRole,
  inviteState,
  normalizeEmail,
  type InviteDoc,
} from "../invites";

const NOW = 1_700_000_000_000;

function invite(over: Partial<InviteDoc> = {}): InviteDoc {
  return {
    email: "socia@notacroissant.com",
    role: "editor",
    invitedByUid: "owner",
    invitedByEmail: "will@notacroissant.com",
    createdAt: NOW,
    expiresAt: NOW + INVITE_TTL_MS,
    acceptedAt: null,
    acceptedUid: null,
    ...over,
  };
}

describe("inviteState", () => {
  it("acepta una invitación fresca", () => {
    expect(inviteState(invite(), NOW)).toBe("ok");
  });

  it("un token inexistente no sirve", () => {
    expect(inviteState(null, NOW)).toBe("missing");
  });

  it("vence exactamente al llegar la fecha", () => {
    const i = invite();
    expect(inviteState(i, i.expiresAt - 1)).toBe("ok");
    expect(inviteState(i, i.expiresAt)).toBe("expired");
  });

  it("es de un solo uso: aceptada nunca vuelve a servir", () => {
    expect(inviteState(invite({ acceptedAt: NOW }), NOW)).toBe("used");
  });

  it("ya usada gana sobre vencida (el mensaje correcto es 'ya se usó')", () => {
    const i = invite({ acceptedAt: NOW, expiresAt: NOW - 1 });
    expect(inviteState(i, NOW)).toBe("used");
  });
});

describe("isInvitableRole", () => {
  it("solo deja repartir los roles del equipo", () => {
    expect(isInvitableRole("admin")).toBe(true);
    expect(isInvitableRole("editor")).toBe(true);
    expect(isInvitableRole("driver")).toBe(true);
  });

  it("no se puede invitar a alguien 'de cliente' ni a un rol inventado", () => {
    expect(isInvitableRole("customer")).toBe(false);
    expect(isInvitableRole("superadmin")).toBe(false);
    expect(isInvitableRole("")).toBe(false);
  });
});

describe("normalizeEmail", () => {
  it("recorta y baja a minúsculas para que la búsqueda sea una sola", () => {
    expect(normalizeEmail("  Socia@NotACroissant.com ")).toBe("socia@notacroissant.com");
  });

  it("cualquier cosa que no sea texto es vacío", () => {
    expect(normalizeEmail(null)).toBe("");
    expect(normalizeEmail(42)).toBe("");
  });
});

describe("isEmail", () => {
  it("acepta direcciones normales", () => {
    expect(isEmail("socia@notacroissant.com")).toBe(true);
    expect(isEmail("a.b+c@sub.dominio.com.ar")).toBe(true);
  });

  it("rechaza lo que claramente no llegaría a destino", () => {
    expect(isEmail("socia")).toBe(false);
    expect(isEmail("socia@")).toBe(false);
    expect(isEmail("socia@dominio")).toBe(false);
    expect(isEmail("con espacio@dominio.com")).toBe(false);
  });
});
