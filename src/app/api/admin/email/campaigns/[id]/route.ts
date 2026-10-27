import { after } from "next/server";
import { actorFrom } from "@/lib/audit";
import { emailAdmin, emailApiError, emailBody, emailJson } from "@/lib/emailAdminRoute";
import { actOnEmailCampaign, CampaignError, getEmailCampaign, refreshCampaignDeliveries, runEmailWorker } from "@/lib/emailCampaignServer";
export const runtime = "nodejs";
export const maxDuration = 60;
type Context = { params: Promise<{ id: string }> };
export async function GET(req: Request, context: Context) {
  try { const auth = await emailAdmin(req); if (auth.response) return auth.response;
    return emailJson(await getEmailCampaign((await context.params).id, new URL(req.url).searchParams.get("cursor")));
  } catch (error) { return emailApiError(error); }
}
export async function POST(req: Request, context: Context) {
  try {
    const auth = await emailAdmin(req, true); if (auth.response) return auth.response;
    const id = (await context.params).id, body = await emailBody(req);
    if (body.action === "process" || body.action === "refresh") {
      const current = (await getEmailCampaign(id)).campaign;
      if (body.action === "process") {
        if (!["preparing", "sending"].includes(current.status)) throw new CampaignError("La campaña no tiene un envío activo.", 409);
        await runEmailWorker({ campaignId: id });
      } else await refreshCampaignDeliveries(id);
      return emailJson({ campaign: (await getEmailCampaign(id)).campaign });
    }
    const campaign = await actOnEmailCampaign(id, body, actorFrom(auth.admin!));
    if (["start", "resume"].includes(String(body.action)) && ["preparing", "sending"].includes(campaign.status)) {
      // The explicit action is already committed. A worker interruption is resumed by cron.
      after(async () => { try { await runEmailWorker({ campaignId: id }); } catch { /* status is recorded by the worker */ } });
    }
    return emailJson({ campaign });
  } catch (error) { return emailApiError(error); }
}
