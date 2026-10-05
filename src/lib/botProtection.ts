import { checkBotId } from "botid/server";

/** Run before authentication, database work, email or OCR. Never trust a client flag. */
export async function checkShopper(): Promise<Response | null> {
  try {
    const result = await checkBotId({ advancedOptions: { checkLevel: "basic" } });
    if (result.isBot || result.isHuman !== true) {
      return Response.json({
        error: "No pudimos verificar esta solicitud. Actualiza la página e inténtalo de nuevo. / Please refresh the page and try again.",
        code: "verification_required",
      }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }
    return null;
  } catch {
    // A verification outage must not silently turn off abuse protection.
    console.error("[shopper-verification] verification unavailable");
    return Response.json({
      error: "La verificación no está disponible. Espera un momento e inténtalo de nuevo. / Please wait a moment and try again.",
      code: "verification_unavailable",
    }, { status: 503, headers: { "Retry-After": "30", "Cache-Control": "no-store" } });
  }
}
