"use client";
import { useState } from "react";
import FrozenArtwork from "./FrozenArtwork";
import Image from "next/image";
import { canOptimize } from "@/lib/imageHost";
import { safeImage } from "@/lib/seo";
import { useI18n } from "@/context/I18nContext";
export default function SeoProductPhoto({ src, alt, frozen, priority = false }: { frozen?: boolean; src?: string | null; alt: string; priority?: boolean }) {
  const { locale } = useI18n();
  const image = safeImage(src);
  const [failedImage, setFailedImage] = useState<string | null>(null);
  if (frozen && (!image || failedImage === image)) return <div className="seo-public-photo"><FrozenArtwork locale={locale} /></div>;
  if (!image || failedImage === image) return <div className="seo-public-photo" style={{ background: "#490000", color: "#f6ddbe", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 22, padding: 24 }}>
    <Image src="/logo-wordmark-cream.svg" alt="Not a Croissant" width={220} height={74} unoptimized style={{ maxWidth: "80%", height: "auto" }} />
    <span style={{ fontSize: 12, textAlign: "center" }}>{locale === "es" ? "Imagen de marca · Foto del producto próximamente" : "Brand artwork · Product photo coming soon"}</span>
  </div>;
  return <div className="seo-public-photo">{canOptimize(image)
    ? <Image src={image} alt={alt} fill sizes="(max-width:700px) 92vw, 520px" priority={priority} onError={() => setFailedImage(image)} style={{ objectFit: "cover" }} />
    // eslint-disable-next-line @next/next/no-img-element
    : <img src={image} alt={alt} loading={priority ? "eager" : "lazy"} width={640} height={480} onError={() => setFailedImage(image)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
  }</div>;
}
