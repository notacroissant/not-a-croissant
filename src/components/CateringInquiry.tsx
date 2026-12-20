"use client";

import { useState } from "react";
import type { SiteTextData } from "@/lib/i18n/siteText";
import PreorderForm from "./PreorderForm";

export default function CateringInquiry({ text, menu }: { text: SiteTextData; menu: string[] }) {
  const [inquiry, setInquiry] = useState<"cafe" | "event">();
  const es = text.locale === "es";
  return <>
    <div className="inquiry-options">
      <section>
        <h2>{es ? "Para tu cafetería" : "For your café"}</h2>
        <p>{es ? "Ofrecemos medialunas horneadas y clásicas congeladas para hornear en tu cafetería. Los precios de la tienda son al público. Cotizamos el suministro mayorista por separado según la variedad, las docenas por semana y la zona." : "Choose baked medialunas or frozen classics to bake at your café. The shop lists retail prices. We quote wholesale supply separately based on varieties, dozens per week and neighborhood."}</p>
        <a className="btn btn-primary" href="#inquiry" onClick={() => setInquiry("cafe")}>{es ? "Consultar para mi café" : "Ask about wholesale"}</a>
      </section>
      <section>
        <h2>{es ? "Para tu evento" : "For your event"}</h2>
        <p>{es ? "¿Organizas un desayuno de equipo o una celebración? Con la fecha, la zona y el número de invitados podemos revisar la disponibilidad." : "Planning a team breakfast or celebration? Send your date, neighborhood and guest count so we can check availability."}</p>
        <a className="btn btn-primary" href="#inquiry" onClick={() => setInquiry("event")}>{es ? "Consultar mi evento" : "Ask about your event"}</a>
      </section>
    </div>
    <div id="inquiry" tabIndex={-1}>
      <PreorderForm text={text} menu={menu} specialInquiry inquiry={inquiry} />
    </div>
  </>;
}
