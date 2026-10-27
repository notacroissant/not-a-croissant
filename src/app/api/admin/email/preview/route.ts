import { emailAdmin, emailApiError, emailBody, emailJson } from "@/lib/emailAdminRoute";
import { normalizeCampaignContent } from "@/lib/emailCampaign";
import { CampaignError } from "@/lib/emailCampaignServer";
import { previewAnnouncement } from "@/lib/email";
export const runtime = "nodejs";
export async function POST(req: Request) {
  try { const auth = await emailAdmin(req, true); if (auth.response) return auth.response;
    const body = await emailBody(req); if (body.locale !== "es" && body.locale !== "en") throw new CampaignError("Selecciona el idioma.");
    let content; try { content = normalizeCampaignContent(body.content)[body.locale]; } catch (error) { throw new CampaignError(error instanceof Error ? error.message : "Revisa el contenido."); }
    return emailJson(previewAnnouncement(content.subject, content.message, body.locale, { label: content.ctaLabel, url: content.ctaUrl }));
  } catch (error) { return emailApiError(error); }
}
