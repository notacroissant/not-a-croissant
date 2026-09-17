import Shop from "./Shop";
import { getSiteMedia } from "@/lib/firebase/siteMediaServer";

// Reuse the owner's real brand photography, editable from the existing panel.
export const revalidate = 600;

export default async function ShopPage() {
  const media = await getSiteMedia();
  return <Shop heroUrl={media.heroUrl} />;
}
