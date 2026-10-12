import "server-only";
import { randomUUID } from "node:crypto";
import { adminDb } from "./firebase/admin";
import { destinatariosDeAvisos } from "./correosServer";
import { sendEmail } from "./email";
import { namedEmailId, refreshEmailStatus } from "./emailDelivery";

export async function testOperationsAlert() {
  const runId = randomUUID(), recipients = await destinatariosDeAvisos();
  const deliveries = await Promise.all(recipients.map(async to => {
    const key = `operations-check:${runId}:${to.toLowerCase()}`;
    const accepted = await sendEmail({ to, dedupeKey: key, correo: "aviso-error",
      subject: "NOT · Prueba de avisos operativos", preview: "Esta es una comprobación solicitada de las alertas de la web.",
      footerNote: "Comprobación de los avisos internos de Not a Croissant.",
      body: "<p>Esta es una prueba del canal de avisos de Not a Croissant.</p><p>No indica un fallo ni modifica pedidos. Puedes comprobar el estado del envío desde Copias de seguridad y avisos, en el panel.</p>" });
    return { id: namedEmailId(undefined, key), accepted };
  }));
  await adminDb().doc("systemHealth/alerts").set({ lastTestAt: Date.now(), testDeliveryIds: deliveries.map(d => d.id),
    testRecipientCount: recipients.length, testAcceptedCount: deliveries.filter(d => d.accepted).length }, { merge: true });
  return operationsHealth();
}

export async function operationsHealth() {
  const db = adminDb(), data = (await db.doc("systemHealth/alerts").get()).data();
  const ids: string[] = Array.isArray(data?.testDeliveryIds) ? data.testDeliveryIds.filter((id: unknown) => typeof id === "string" && /^[a-f0-9]{64}$/.test(id)).slice(0, 20) : [];
  await Promise.all(ids.map(refreshEmailStatus));
  const deliveries = await Promise.all(ids.map(id => db.doc(`emailDeliveries/${id}`).get()));
  const states = deliveries.map(d => d.data()?.status ?? "unknown");
  return { lastAttemptAt: data?.lastAttemptAt ?? null, lastAcceptedAt: data?.lastAcceptedAt ?? null,
    lastTestAt: data?.lastTestAt ?? null, recipientCount: data?.testRecipientCount ?? 0,
    acceptedCount: states.filter(s => ["sent", "delivered"].includes(s)).length,
    deliveredCount: states.filter(s => s === "delivered").length,
    failedCount: states.filter(s => ["failed", "disabled"].includes(s)).length };
}
