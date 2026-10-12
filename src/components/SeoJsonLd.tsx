import { jsonLd } from "@/lib/seo";
export default function SeoJsonLd({ value }: { value: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(value) }} />;
}
