import type { Locale } from "@/lib/i18n";
import "./FrozenArtwork.css";

export default function FrozenArtwork({ locale }: { locale: Locale }) {
  return <div className="frozen-art" aria-hidden="true">
    <span>NOT · NYC</span>
    <i />
    <strong>{locale === "es" ? "Para hornear en casa" : "Bake at home"}</strong>
  </div>;
}
