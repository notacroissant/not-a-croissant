import { actorFrom } from "@/lib/audit";
import { emailAdmin, emailApiError, emailBody, emailJson } from "@/lib/emailAdminRoute";
import { listEmailCampaigns, saveEmailCampaign } from "@/lib/emailCampaignServer";
export const runtime = "nodejs";
export async function GET(req: Request) {
  try { const auth = await emailAdmin(req); if (auth.response) return auth.response;
    return emailJson(await listEmailCampaigns(new URL(req.url).searchParams.get("cursor")));
  } catch (error) { return emailApiError(error); }
}
export async function POST(req: Request) {
  try { const auth = await emailAdmin(req, true); if (auth.response) return auth.response;
    return emailJson({ campaign: await saveEmailCampaign(await emailBody(req), actorFrom(auth.admin!)) });
  } catch (error) { return emailApiError(error); }
}
