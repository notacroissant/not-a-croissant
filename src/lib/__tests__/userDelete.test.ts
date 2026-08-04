import { describe, it, expect } from "vitest";
import {
  MANUAL_USER_ID,
  UNKNOWN_CUSTOMER_KEY,
  DELETE_BLOCK,
  blockReason,
  blockMessage,
  isAccountId,
  openOrdersOf,
  confirmMatches,
  normalizeConfirm,
  type DeleteBlock,
  type DeleteCheckInput,
} from "../userDelete";

/** A deletion that should go through; each test breaks exactly one thing. */
function ok(o: Partial<DeleteCheckInput> = {}): DeleteCheckInput {
  return {
    targetUid: "a".repeat(28),
    actorUid: "b".repeat(28),
    targetRole: "customer",
    envPinned: false,
    otherAdmins: 2,
    openOrders: 0,
    ...o,
  };
}

describe("isAccountId", () => {
  it("acepta un uid de Firebase", () => {
    expect(isAccountId("a".repeat(28))).toBe(true);
    expect(isAccountId("Xy9".padEnd(128, "z"))).toBe(true);
  });

  it("rechaza la ficha de los pedidos cargados a mano", () => {
    // Todos los clientes de mostrador comparten esta clave: borrarla sería
    // borrarlos a todos de una.
    expect(isAccountId(MANUAL_USER_ID)).toBe(false);
    expect(isAccountId(UNKNOWN_CUSTOMER_KEY)).toBe(false);
  });

  it("rechaza una clave que en realidad es un email", () => {
    expect(isAccountId("ana@ejemplo.com")).toBe(false);
  });

  it("rechaza lo vacio y lo que no tiene forma de uid", () => {
    expect(isAccountId("")).toBe(false);
    expect(isAccountId("   ")).toBe(false);
    expect(isAccountId("abc")).toBe(false);
    expect(isAccountId("user/1")).toBe(false);
    expect(isAccountId("a".repeat(129))).toBe(false);
  });
});

describe("openOrdersOf", () => {
  const o = (status: number, paymentStatus: string, cancelledAt: number | null = null) => ({
    status,
    paymentStatus,
    cancelledAt,
  });

  it("cuenta lo que todavia no se entrego", () => {
    expect(openOrdersOf([o(0, "paid"), o(3, "paid")])).toBe(2);
  });

  it("cuenta lo entregado que quedo sin pagar", () => {
    expect(openOrdersOf([o(4, "pending")])).toBe(1);
  });

  it("no cuenta lo entregado y pagado", () => {
    expect(openOrdersOf([o(4, "paid"), o(4, "refunded")])).toBe(0);
  });

  it("no cuenta lo cancelado, aunque este sin pagar", () => {
    expect(openOrdersOf([o(0, "pending", 123), o(4, "pending", 123)])).toBe(0);
  });

  it("un carrito vacio no bloquea nada", () => {
    expect(openOrdersOf([])).toBe(0);
  });
});

describe("blockReason", () => {
  it("deja pasar el caso limpio", () => {
    expect(blockReason(ok())).toBeNull();
  });

  it("no te deja borrarte a ti misma", () => {
    const uid = "c".repeat(28);
    expect(blockReason(ok({ targetUid: uid, actorUid: uid }))).toBe("self");
  });

  it("no deja borrar un email fijado en el servidor", () => {
    expect(blockReason(ok({ envPinned: true }))).toBe("env-pinned");
  });

  it("no deja quedarse sin ninguna admin", () => {
    expect(blockReason(ok({ targetRole: "admin", otherAdmins: 0 }))).toBe("last-admin");
    expect(blockReason(ok({ targetRole: "admin", otherAdmins: 1 }))).toBeNull();
  });

  it("la cuenta de admins no aplica a los demas roles", () => {
    // La unica editora del equipo si se puede borrar.
    expect(blockReason(ok({ targetRole: "editor", otherAdmins: 0 }))).toBeNull();
    expect(blockReason(ok({ targetRole: "driver", otherAdmins: 0 }))).toBeNull();
  });

  it("no deja borrar a alguien con pedidos sin cerrar", () => {
    expect(blockReason(ok({ openOrders: 2 }))).toBe("open-orders");
  });

  it("la ficha de pedidos manuales no es borrable ni siendo otra cosa", () => {
    expect(blockReason(ok({ targetUid: MANUAL_USER_ID }))).toBe("not-a-user");
  });

  // El orden importa: el mensaje que ve el dueño tiene que ser el motivo mas
  // fuerte, no el primero que se encuentre por casualidad.
  it("prioriza no-es-cuenta sobre todo lo demas", () => {
    expect(
      blockReason(ok({ targetUid: MANUAL_USER_ID, actorUid: MANUAL_USER_ID, envPinned: true }))
    ).toBe("not-a-user");
  });

  it("prioriza que-eres-tú sobre fijado y ultima-admin", () => {
    const uid = "d".repeat(28);
    expect(
      blockReason(ok({ targetUid: uid, actorUid: uid, envPinned: true, targetRole: "admin", otherAdmins: 0 }))
    ).toBe("self");
  });

  it("prioriza fijado sobre ultima-admin y pedidos abiertos", () => {
    expect(
      blockReason(ok({ envPinned: true, targetRole: "admin", otherAdmins: 0, openOrders: 5 }))
    ).toBe("env-pinned");
  });

  it("prioriza ultima-admin sobre pedidos abiertos", () => {
    expect(blockReason(ok({ targetRole: "admin", otherAdmins: 0, openOrders: 5 }))).toBe("last-admin");
  });
});

describe("DELETE_BLOCK", () => {
  const reasons: DeleteBlock[] = ["not-a-user", "self", "env-pinned", "last-admin", "open-orders"];

  it("cada motivo tiene su mensaje y su estado", () => {
    for (const r of reasons) {
      const entry = DELETE_BLOCK[r];
      expect(entry).toBeDefined();
      expect([400, 409]).toContain(entry.status);
      expect(entry.message({ email: "a@b.com", name: "Ana", n: 1, pinnedAs: "admin" }).length).toBeGreaterThan(10);
    }
  });

  it("el mensaje de fijado nombra la variable correcta", () => {
    const ctx = { email: "a@b.com", name: "Ana", n: 0, pinnedAs: "admin" as const };
    expect(blockMessage("env-pinned", ctx)).toContain("ADMIN_EMAILS");
    expect(blockMessage("env-pinned", { ...ctx, pinnedAs: "driver" })).toContain("DRIVER_EMAILS");
  });

  it("el mensaje de ultima admin es el mismo que el de cambiar el rol", () => {
    expect(blockMessage("last-admin", { email: "", name: "", n: 0, pinnedAs: "admin" })).toBe(
      "Tiene que quedar al menos una admin."
    );
  });

  it("los pedidos sin cerrar se cuentan en singular y en plural", () => {
    const c = { email: "a@b.com", name: "Ana", n: 1, pinnedAs: "admin" as const };
    expect(blockMessage("open-orders", c)).toContain("1 pedido sin cerrar");
    expect(blockMessage("open-orders", { ...c, n: 3 })).toContain("3 pedidos sin cerrar");
  });
});

describe("confirmMatches", () => {
  it("pide el email exacto", () => {
    expect(confirmMatches("ana@ejemplo.com", "ana@ejemplo.com")).toBe(true);
    expect(confirmMatches("ana@ejemplo.co", "ana@ejemplo.com")).toBe(false);
  });

  it("perdona mayusculas y espacios (el teléfono las mete solo)", () => {
    expect(confirmMatches("  Ana@Ejemplo.com ", "ana@ejemplo.com")).toBe(true);
  });

  it("sin un email esperado NUNCA coincide", () => {
    // Si no, una cuenta sin email se borraria con el campo vacio.
    expect(confirmMatches("", "")).toBe(false);
    expect(confirmMatches("lo que sea", "")).toBe(false);
    expect(confirmMatches("", "ana@ejemplo.com")).toBe(false);
  });

  it("normaliza igual de los dos lados", () => {
    expect(normalizeConfirm("  A@B.COM ")).toBe("a@b.com");
  });
});
