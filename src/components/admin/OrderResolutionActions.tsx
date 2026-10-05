"use client";
import { useState } from 'react';
import type { Order } from '@/lib/types';
import type { OrderActions } from './orderWorkspaceTypes';
import { fmtCents } from '@/lib/format';
import { netPaidCents } from '@/lib/orderEdit';
import { cobradoPorStripe } from '@/lib/orderPayment';

/** These controls use the same server cancellation/refund guards as the panel. */
export default function OrderResolutionActions({ order, actions, disabled, onBusy }: {
 order: Order; actions: Pick<OrderActions,'cancel'|'refund'>; disabled: boolean; onBusy: (busy:boolean)=>void;
}) {
 const [mode,setMode]=useState<'cancel'|'refund'|null>(null),[amount,setAmount]=useState(''),[busy,setBusy]=useState(false),[ack,setAck]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState('');
 const paid=order.paymentStatus==='paid', remaining=netPaidCents(order), online=cobradoPorStripe(order);
 const canCancel=!order.cancelledAt, canRefund=paid&&remaining>0;
 const normalized=amount.trim().replace(',','.');
 const cents=/^\d+(\.\d{1,2})?$/.test(normalized)?Math.round(Number(normalized)*100):NaN;
 const validAmount=Number.isSafeInteger(cents)&&cents>0&&cents<=remaining;
 const manual=paid&&!online;
 const available=mode==='cancel'?canCancel:canRefund;
 function choose(value:'cancel'|'refund'){setMode(value);setAmount((remaining/100).toFixed(2));setAck(false);setError('');setSuccess('');}
 async function submit(e:React.FormEvent){
  e.preventDefault();if(busy||disabled||!mode||!available||(mode==='refund'&&!validAmount)||(manual&&!ack))return;
  setBusy(true);onBusy(true);setError('');setSuccess('');
  try {const ok=mode==='cancel'?await actions.cancel(order):await actions.refund(order,cents);if(!ok)throw Error(mode==='cancel'?'No se pudo cancelar el pedido. Revisa su estado antes de reintentar.':'No se pudo confirmar el reembolso. Revisa su estado antes de reintentar.');setSuccess(mode==='cancel'?'Cancelación procesada.':online?'Solicitud de reembolso procesada por Stripe.':'Reembolso registrado. Debes devolver el dinero por fuera de la web.');setMode(null);}
  catch(e){setError(e instanceof Error?e.message:'No se pudo completar la acción.');}
  finally{setBusy(false);onBusy(false);}
 }
 return <section aria-label="Cancelación y reembolsos" style={{border:'1px solid var(--line-strong)',borderRadius:10,padding:12,marginBottom:14}}>
  <div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center'}}>
   {canCancel&&<button type="button" className="btn" disabled={disabled||busy} onClick={()=>choose('cancel')} style={{color:'var(--terracotta)',border:'1px solid var(--line-strong)'}}>Cancelar pedido</button>}
   {canRefund&&<button type="button" className="btn" disabled={disabled||busy} onClick={()=>choose('refund')} style={{border:'1px solid var(--line-strong)'}}>Reembolsar</button>}
   {!canCancel&&<span>Pedido cancelado · historial conservado</span>}
   {order.paymentStatus==='refunded'&&<span>Pago reembolsado</span>}
  </div>
  {success&&<p role="status">{success}</p>}
  {mode&&<form onSubmit={submit} style={{display:'grid',gap:10,marginTop:12}}>
   <strong>{mode==='cancel'?'Cancelar':'Reembolsar'} {order.orderNum} · {order.customerName}</strong>
   {mode==='cancel'?<p style={{margin:0}}>El pedido dejará de estar activo y se conservará en el historial.{paid?` También se tramitará el reembolso del saldo cobrado: ${fmtCents(remaining)}.`:' No se devolverá dinero porque no hay un pago pendiente de reembolso.'}</p>:<><label>Importe a reembolsar (USD)<input className="field" aria-label="Importe a reembolsar (USD)" inputMode="decimal" value={amount} disabled={busy} onChange={e=>setAmount(e.target.value)}/></label><small>Máximo disponible: {fmtCents(remaining)}. Puedes devolver todo o una parte. El reembolso por sí solo no cancela el pedido.</small>{!validAmount&&<p role="alert">Introduce un importe mayor que cero, con hasta dos decimales y sin superar {fmtCents(remaining)}.</p>}</>}
   {paid&&<p style={{margin:0}}>{online?'La devolución se solicita a Stripe.':'Zelle, efectivo u otro pago manual: la web registra el reembolso, pero no mueve el dinero.'}</p>}
   {manual&&<label style={{display:'flex',gap:8,alignItems:'start'}}><input type="checkbox" checked={ack} disabled={busy} onChange={e=>setAck(e.target.checked)}/>Entiendo que debo devolver el dinero al cliente por fuera de la web.</label>}
   <small>{order.customerEmail?'Se enviará un aviso al email del pedido.':'Este pedido no tiene email; avisa al cliente por otro medio.'}</small>
   {!available&&<p role="alert">El estado del pedido cambió. Esta acción ya no está disponible.</p>}
   {error&&<p role="alert">{error}</p>}
   <div style={{display:'flex',gap:8,flexWrap:'wrap'}}><button className="btn btn-terracotta" type="submit" disabled={busy||disabled||!available||(mode==='refund'&&!validAmount)||(manual&&!ack)}>{busy?'Procesando…':mode==='cancel'?'Confirmar cancelación':'Confirmar reembolso'}</button><button type="button" className="btn" disabled={busy} onClick={()=>setMode(null)}>Volver sin cambios</button></div>
  </form>}
 </section>;
}
