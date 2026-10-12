import "server-only";
import { sendEmail } from "./email";
import { destinatariosDeAvisos } from "./correosServer";
import { rateLimit } from "./rateLimit";
import { adminDb } from "./firebase/admin";

/**
 * Alert the owner by email when something CRITICAL breaks server-side (a
 * failed webhook, a charge that couldn't be recorded…). Best-effort and
 * rate-limited (max 5/hour across the app) so an outage never becomes an
 * email storm. Always console.error too, so Vercel logs keep the full detail.
 */
export async function notifyError(context: string, error: unknown): Promise<void> {
  const detail = error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error);
  console.error(`[notifyError] ${context}:`, error);
  try {
    const rl = await rateLimit("notify-error", 5, 60 * 60 * 1000);
    if (!rl.ok) return;
    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const recipients = await destinatariosDeAvisos();
    const accepted = await Promise.all(recipients.map(to => sendEmail({
        to,
        correo: "aviso-error",
        subject: `⚠️ Error en la página: ${context}`,
        preview: "Algo falló en el servidor y puede necesitar tu atención.",
        body: `<p style="margin:0 0 12px"><b>Algo falló en el servidor.</b></p>
          <p style="margin:0 0 12px">Dónde: <b>${esc(context)}</b></p>
          <pre style="margin:0;background:#f1e4d3;border-radius:8px;padding:10px;font-size:11px;white-space:pre-wrap;word-break:break-word">${esc(detail.slice(0, 1500))}</pre>
          <p style="margin:12px 0 0;font-size:12px;color:#8a6a52">Si se repite, revisa los logs de Vercel. (Máx. 5 avisos por hora.)</p>`,
      })));
    await adminDb().doc("systemHealth/alerts").set({ lastAttemptAt: Date.now(),
      recipientCount: recipients.length, acceptedCount: accepted.filter(Boolean).length,
      ...(accepted.length > 0 && accepted.every(Boolean) ? { lastAcceptedAt: Date.now() } : {}),
    }, { merge: true });
  } catch {
    /* never throw from the notifier */
  }
}

