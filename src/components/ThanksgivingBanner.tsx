"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useI18n } from "@/context/I18nContext";

type Offer = { available: true; code: string; price: number; deliveryDate: string };
export default function ThanksgivingBanner() {
  const { locale } = useI18n();
  const es = locale === "es";
  const [offer, setOffer] = useState<Offer | null>(null);
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const refresh = async () => {
      try {
        const response = await fetch("/api/campaigns/thanksgiving-banner", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("Campaign unavailable");
        const data = await response.json();
        if (active) setOffer(data.available === true ? data as Offer : null);
      } catch { if (active) setOffer(null); }
    };
    void refresh();
    const id = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 60000);
    return () => { active = false; controller.abort(); clearInterval(id); };
  }, []);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);
  useEffect(() => { if (!offer) setOpen(false); }, [offer]);
  if (!offer) return null;
  return <>
    <button type="button" onClick={() => setOpen(true)} style={{ width:"100%",background:"#F6DDBE",color:"#490000",border:0,borderBottom:"1px solid rgba(73,0,0,.24)",fontSize:12,letterSpacing:".045em",fontWeight:700,padding:"12px 14px",cursor:"pointer",textAlign:"center",fontFamily:"inherit" }}>
      {es ? "THANKSGIVING BOX · 12 MEDIALUNAS POR $35 · VER PROMO ↗" : "THANKSGIVING BOX · 12 MEDIALUNAS FOR $35 · VIEW OFFER ↗"}
    </button>
    <dialog ref={dialog} onClose={() => setOpen(false)} onClick={e => { if (e.target === dialog.current) setOpen(false); }} aria-labelledby="thanksgiving-title" style={{ border:"1px solid #490000",borderRadius:8,maxWidth:440,width:"calc(100% - 32px)",padding:"36px 26px",background:"#F6DDBE",color:"#490000",textAlign:"center",boxShadow:"0 22px 70px rgba(35,0,0,.3)" }}>
      <button type="button" onClick={() => setOpen(false)} aria-label={es ? "Cerrar" : "Close"} style={{ position:"absolute",top:8,right:9,border:0,background:"none",color:"#490000",fontSize:26,cursor:"pointer",padding:"5px 12px" }}>×</button>
      <p style={{fontSize:11,letterSpacing:".14em",fontWeight:700}}>NOT A CROISSANT™ · THANKSGIVING</p>
      <h2 id="thanksgiving-title" style={{fontFamily:"Georgia,serif",fontSize:"clamp(26px,6vw,37px)",lineHeight:1.1,margin:"20px 0"}}>NOT YOUR ORDINARY THANKSGIVING.</h2>
      <p style={{lineHeight:1.6}}>{es ? "6 medialunas clásicas + 6 rellenas de dulce de leche. Una caja para compartir." : "6 classic medialunas + 6 dulce de leche filled. One box to share."}</p>
      <div style={{fontSize:39,fontWeight:800,margin:"18px 0"}}>$35</div>
      <p style={{fontSize:13,lineHeight:1.6}}>{es ? "Entrega el 26 de noviembre · Delivery aparte · Manhattan y Brooklyn sujetos a confirmación" : "November 26 delivery · Delivery fee extra · Manhattan & Brooklyn subject to confirmation"}</p>
      <p style={{fontSize:12,marginTop:14}}>{es ? "La promoción se seleccionará al entrar en la tienda. Elige las 12 medialunas y la fecha de entrega." : "The promotion will be selected in the shop. Choose your 12 medialunas and delivery date."}</p>
      <Link href={"/app?lang=" + locale + "&promo=" + encodeURIComponent(offer.code)} onClick={() => setOpen(false)} style={{display:"block",background:"#490000",color:"#F6DDBE",padding:"15px",fontWeight:700,marginTop:22,textDecoration:"none"}}>{es ? "RESERVAR MI CAJA" : "PRE-ORDER YOUR BOX"}</Link>
      <button type="button" onClick={() => setOpen(false)} style={{marginTop:18,border:0,background:"none",color:"#490000",textDecoration:"underline",cursor:"pointer"}}>{es ? "Seguir mirando" : "Keep browsing"}</button>
    </dialog>
    <style>{'dialog::backdrop{background:rgba(25,0,0,.66)}'}</style>
  </>;
}
