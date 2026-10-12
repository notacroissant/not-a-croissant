import Image from "next/image";
import { canOptimize } from "@/lib/imageHost";
import { safeImage } from "@/lib/seo";
export default function SeoProductPhoto({ src, alt, priority = false }: { src?: string | null; alt: string; priority?: boolean }) {
  const image = safeImage(src);
  if (!image) return null;
  return <div className="seo-public-photo">{canOptimize(image)
    ? <Image src={image} alt={alt} fill sizes="(max-width:700px) 92vw, 520px" priority={priority} style={{ objectFit: "cover" }} />
    // eslint-disable-next-line @next/next/no-img-element
    : <img src={image} alt={alt} loading={priority ? "eager" : "lazy"} width={640} height={480} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
  }</div>;
}
