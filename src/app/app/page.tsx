import Shop from "./Shop";
import FocusedProduct from "@/components/FocusedProduct";
import ThanksgivingCampaign from "@/components/ThanksgivingCampaign";
import { selectedProductId } from "@/lib/productSelection";
import { getSiteMedia } from "@/lib/firebase/siteMediaServer";
import "./store-refinements.css";

export const revalidate = 600;

export default async function ShopPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [media, query] = await Promise.all([getSiteMedia(), searchParams]);
  return <><FocusedProduct productId={selectedProductId(query.product)} /><ThanksgivingCampaign /><Shop heroUrl={media.heroUrl} /></>;
}
