import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { emulatorDb } from "./emulatorDb";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", async () => {
  const real = await vi.importActual<typeof import("@/lib/firebase/admin")>("@/lib/firebase/admin");
  return { ...real, adminDb: () => emulatorDb("correos") };
});

/**
 * El interruptor de los correos, contra un Firestore de verdad (el emulador).
 *
 * Se salta solo cuando no hay emulador, para que `npm run test` siga siendo un
 * comando sin dependencias. Para correrlo:
 *
 *   npx firebase-tools emulators:exec --only firestore --project demo-nac-ci \
 *     --config firebase.test.json "npx vitest run src/lib/__tests__/correosServer.emulator.test.ts"
 *
 * Lo que sólo se comprueba aquí: que lo guardado se LEE, que la cache no deja
 * un ajuste viejo pegado, y —lo que de verdad importa— que un correo apagado
 * hace que `sendEmail` devuelva false sin llamar a Resend.
 */
const HAY_EMULADOR = !!process.env.FIRESTORE_EMULATOR_HOST;

let db: FirebaseFirestore.Firestore;
let correoApagado: (id: string) => Promise<boolean>;
let destinatariosDeAvisos: () => Promise<string[]>;
let olvidar: () => void;
let sendEmail: (a: Record<string, unknown>) => Promise<boolean>;

const DOC = "config/emails";

beforeAll(async () => {
  if (!HAY_EMULADOR) return;
  const { adminDb } = await import("../firebase/admin");
  db = adminDb();
  const mod = await import("../correosServer");
  correoApagado = mod.correoApagado as never;
  destinatariosDeAvisos = mod.destinatariosDeAvisos as never;
  olvidar = mod.olvidarAjustesDeCorreo;
  sendEmail = (await import("../email")).sendEmail as never;
});

beforeEach(async () => {
  if (!HAY_EMULADOR) return;
  await db.doc(DOC).delete().catch(() => {});
  olvidar();
});

describe.skipIf(!HAY_EMULADOR)("los ajustes de correo contra Firestore", () => {
  it("sin documento no hay nada apagado", async () => {
    expect(await correoApagado("pedido-recibido")).toBe(false);
  });

  it("lo guardado se lee", async () => {
    await db.doc(DOC).set({ apagados: ["estado-entregado"] });
    olvidar();
    expect(await correoApagado("estado-entregado")).toBe(true);
    expect(await correoApagado("estado-listo")).toBe(false);
  });

  it("un correo sin interruptor no se apaga ni escribiéndolo a mano en la base", async () => {
    await db.doc(DOC).set({ apagados: ["invitacion-equipo"] });
    olvidar();
    expect(await correoApagado("invitacion-equipo")).toBe(false);
  });

  it("la cache aguanta el cambio hasta que se la olvida", async () => {
    await db.doc(DOC).set({ apagados: [] });
    expect(await correoApagado("reembolso")).toBe(false);
    await db.doc(DOC).set({ apagados: ["reembolso"] });
    // Todavía la lectura vieja: es el precio, y es a propósito.
    expect(await correoApagado("reembolso")).toBe(false);
    olvidar();
    expect(await correoApagado("reembolso")).toBe(true);
  });

  describe("los destinatarios de los avisos internos", () => {
    it("con la lista vacía, manda a los de la variable del servidor", async () => {
      process.env.ADMIN_EMAILS = "duena@ejemplo.com, socio@ejemplo.com";
      await db.doc(DOC).set({ avisosInternos: [] });
      olvidar();
      expect(await destinatariosDeAvisos()).toEqual(["duena@ejemplo.com", "socio@ejemplo.com"]);
    });

    it("con lista propia, manda a esas y sólo a esas", async () => {
      process.env.ADMIN_EMAILS = "duena@ejemplo.com";
      await db.doc(DOC).set({ avisosInternos: ["contable@ejemplo.com"] });
      olvidar();
      expect(await destinatariosDeAvisos()).toEqual(["contable@ejemplo.com"]);
    });
  });

  /**
   * La comprobación que da sentido a todo lo demás. Lo que se quiere saber no
   * es que el ajuste se guarda: es que un correo apagado NO SALE.
   */
  describe("sendEmail y el interruptor", () => {
    const fetchOriginal = globalThis.fetch;
    let llamadas: number;

    beforeEach(() => {
      process.env.RESEND_API_KEY = "re_test";
      process.env.RESEND_FROM = "Not a Croissant <hola@ejemplo.com>";
      llamadas = 0;
      globalThis.fetch = (async () => {
        llamadas++;
        return new Response(JSON.stringify({ id: "email-test-accepted" }), { status: 200 });
      }) as typeof fetch;
    });

    afterEach(() => { globalThis.fetch = fetchOriginal; });

    it("encendido: llama a Resend", async () => {
      const ok = await sendEmail({ to: "a@b.com", subject: "x", body: "<p>x</p>", correo: "pedido-recibido" });
      expect(ok).toBe(true);
      expect(llamadas).toBe(1);
    });

    it("apagado: ni siquiera llama a Resend", async () => {
      await db.doc(DOC).set({ apagados: ["pedido-recibido"] });
      olvidar();
      const ok = await sendEmail({ to: "a@b.com", subject: "x", body: "<p>x</p>", correo: "pedido-recibido" });
      expect(ok).toBe(false);
      expect(llamadas).toBe(0);
    });

    it("un correo sin nombre se manda igual: el de anuncios no se apaga desde aquí", async () => {
      await db.doc(DOC).set({ apagados: ["pedido-recibido"] });
      olvidar();
      const ok = await sendEmail({ to: "a@b.com", subject: "x", body: "<p>x</p>" });
      expect(ok).toBe(true);
      expect(llamadas).toBe(1);
    });
  });
});
