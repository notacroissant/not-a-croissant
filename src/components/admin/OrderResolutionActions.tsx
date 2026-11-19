"use client";
import { useId, useState } from 'react';
import type { Order } from '@/lib/types';
import type { OrderActions } from './orderWorkspaceTypes';
import { fmtCents } from '@/lib/format';
import { netPaidCents } from '@/lib/orderEdit';
import { cobradoPorStripe, pagoDeFacturaPorRevisar } from '@/lib/orderPayment';
import { cancellationReasonSuggestions, CANCELLATION_REASON_MAX_LENGTH } from '@/lib/orderCancellation';

type ResolutionMode = 'cancel' | 'refund';
type SubmittedResolution = { order: Order; mode: ResolutionMode; amountCents: number | null; cancellationReason: string };

/** These controls use the same server cancellation/refund guards as the panel. */
export default function OrderResolutionActions({ order, actions, disabled, onBusy }: {
 order: Order; actions: Pick<OrderActions,'cancel'|'refund'>; disabled: boolean; onBusy: (busy:boolean)=>void;
}) {
 const [mode,setMode]=useState<ResolutionMode|null>(null),[amount,setAmount]=useState(''),[busy,setBusy]=useState(false),[ack,setAck]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState('');
 const [submitted,setSubmitted]=useState<SubmittedResolution|null>(null);
 const [reason,setReason]=useState('');
 const reasonHintId=useId();
 // Live snapshots can include the completed refund before its HTTP response
 // arrives. A retry must keep the original observed balance, mode and amount.
 const formOrder=submitted?.order??order, formMode=submitted?.mode??mode;
 const paid=formOrder.paymentStatus==='paid', remaining=netPaidCents(formOrder), online=cobradoPorStripe(formOrder);
 const needsReview=pagoDeFacturaPorRevisar(formOrder);
 const canCancel=!order.cancelledAt, canRefund=order.paymentStatus==='paid'&&netPaidCents(order)>0;
 const normalized=amount.trim().replace(',','.');
 const cents=submitted?.amountCents??(/^\d+(\.\d{1,2})?$/.test(normalized)?Math.round(Number(normalized)*100):NaN);
 const validAmount=Number.isSafeInteger(cents)&&cents>0&&cents<=remaining;
 const reservedReason=formOrder.refundOperation?.kind==='cancel'&&formOrder.refundOperation.status!=='completed'?formOrder.refundOperation.cancellationReason:undefined;
 const formReason=submitted?.cancellationReason??reservedReason??reason;
 const validReason=!!formReason.trim()&&formReason.trim().length<=CANCELLATION_REASON_MAX_LENGTH;
 const reasonLocked=busy||!!submitted||!!reservedReason;
 const manual=paid&&!online&&!needsReview;
 const available=(formMode==='cancel'?!formOrder.cancelledAt:paid&&remaining>0)&&!needsReview;
 function choose(value:ResolutionMode){if(busy||submitted)return;setMode(value);setAmount((netPaidCents(order)/100).toFixed(2));setReason('');setAck(false);setError('');setSuccess('');}
 function close(){setMode(null);setSubmitted(null);setError('');}
 async function submit(e:React.FormEvent){
  e.preventDefault();if(busy||disabled||!formMode||!available||(formMode==='refund'&&!validAmount)||(formMode==='cancel'&&!validReason)||(manual&&!ack))return;
  const request=submitted??{order:{...order},mode:formMode,amountCents:formMode==='refund'?cents:null,cancellationReason:formReason.trim()};
  setSubmitted(request);
  setBusy(true);onBusy(true);setError('');setSuccess('');
  try {const ok=request.mode==='cancel'?await actions.cancel(request.order,request.cancellationReason):await actions.refund(request.order,request.amountCents!);if(!ok)throw Error(request.mode==='cancel'?'No se pudo cancelar el pedido. Revisa su estado antes de reintentar.':'No se pudo confirmar el reembolso. Revisa su estado antes de reintentar.');setSuccess(request.mode==='cancel'?'Cancelación procesada.':cobradoPorStripe(request.order)?'Solicitud de reembolso procesada por Stripe.':'Reembolso registrado. Debes devolver el dinero por fuera de la web.');setMode(null);setSubmitted(null);}
  catch(e){setError(e instanceof Error?e.message:'No se pudo completar la acción.');}
  finally{setBusy(false);onBusy(false);}
 }
 return <section aria-label="Cancelación y reembolsos" style={{border:'1px solid var(--line-strong)',borderRadius:10,padding:12,marginBottom:14}}>
  <div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center'}}>
   {canCancel&&<button type="button" className="btn" disabled={disabled||busy||!!submitted} onClick={()=>choose('cancel')} style={{color:'var(--terracotta)',border:'1px solid var(--line-strong)'}}>Cancelar pedido</button>}
   {canRefund&&<button type="button" className="btn" disabled={disabled||busy||!!submitted} onClick={()=>choose('refund')} style={{border:'1px solid var(--line-strong)'}}>Reembolsar</button>}
   {!canCancel&&<span>Pedido cancelado · historial conservado</span>}
   {order.paymentStatus==='refunded'&&<span>Pago reembolsado</span>}
  </div>
  {order.cancelledAt&&order.cancellationReason&&<p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}><strong>Motivo de cancelación:</strong> {order.cancellationReason}</p>}
  {success&&<p role="status">{success}</p>}
  {formMode&&<form onSubmit={submit} style={{display:'grid',gap:10,marginTop:12}}>
   <strong>{formMode==='cancel'?'Cancelar':'Reembolsar'} {formOrder.orderNum} · {formOrder.customerName}</strong>
   {formMode==='cancel'&&<>
    <label>Usar un motivo frecuente
     <select className="field" value="" disabled={reasonLocked} onChange={e=>setReason(e.target.value)}>
      <option value="">Elegir una sugerencia…</option>
      {cancellationReasonSuggestions(formOrder.locale).map(suggestion=><option key={suggestion.label} value={suggestion.text}>{suggestion.label}</option>)}
     </select>
    </label>
    <label>Motivo de cancelación (obligatorio)
     <textarea className="field" aria-describedby={reasonHintId} rows={4} required maxLength={CANCELLATION_REASON_MAX_LENGTH} value={formReason} disabled={reasonLocked} onChange={e=>setReason(e.target.value)} style={{width:'100%',resize:'vertical'}}/>
    </label>
    <small id={reasonHintId}>{formOrder.customerEmail?'El cliente recibirá este texto en el email de cancelación.':'Este pedido no tiene email. El motivo quedará guardado; avisa al cliente por otro medio.'} {formOrder.locale==='en'?'Escríbelo en inglés.':'Escríbelo en español.'} {formReason.length}/{CANCELLATION_REASON_MAX_LENGTH}</small>
    {reservedReason&&!submitted&&<small>La cancelación está pendiente de finalizar. Se conservará este motivo al reintentar.</small>}
   </>}
   {formMode==='cancel'?<p style={{margin:0}}>El pedido dejará de estar activo y se conservará en el historial.{paid?` También se tramitará el reembolso del saldo cobrado: ${fmtCents(remaining)}.`:' No se devolverá dinero porque no hay un pago pendiente de reembolso.'}</p>:<><label>Importe a reembolsar (USD)<input className="field" aria-label="Importe a reembolsar (USD)" inputMode="decimal" value={submitted?(cents/100).toFixed(2):amount} disabled={busy||!!submitted} onChange={e=>{if(!submitted)setAmount(e.target.value);}}/></label><small>{submitted?'Saldo al iniciar esta acción':'Máximo disponible'}: {fmtCents(remaining)}.{!submitted&&' Puedes devolver todo o una parte.'} El reembolso por sí solo no cancela el pedido.</small>{!validAmount&&<p role="alert">Introduce un importe mayor que cero, con hasta dos decimales y sin superar {fmtCents(remaining)}.</p>}</>}
   {paid&&<p style={{margin:0}}>{needsReview?'Se está comprobando cómo se pagó la factura. No se puede devolver dinero hasta confirmar su origen.':online?'La devolución se solicita a Stripe.':'Pago recibido fuera de Stripe: la web registra el reembolso, pero no mueve el dinero.'}</p>}
   {manual&&<label style={{display:'flex',gap:8,alignItems:'start'}}><input type="checkbox" checked={ack} disabled={busy||!!submitted} onChange={e=>setAck(e.target.checked)}/>Entiendo que debo devolver el dinero al cliente por fuera de la web.</label>}
   {formMode==='refund'&&<small>{formOrder.customerEmail?'Se enviará un aviso al email del pedido.':'Este pedido no tiene email; avisa al cliente por otro medio.'}</small>}
   {submitted&&<p role="status" style={{margin:0}}>Esta acción ya se envió. Reintentar consulta o completa la misma operación con el mismo importe{formMode==='cancel'?' y motivo':''}. Cerrar este formulario no deshace sus efectos.</p>}
   {!available&&<p role="alert">{needsReview?(formOrder.stripeInvoiceSyncReview||'Comprueba los pagos de la factura en Stripe y actualiza este pedido antes de reembolsar o cancelar.'):'El estado del pedido cambió. Esta acción ya no está disponible.'}</p>}
   {error&&<p role="alert">{error}</p>}
   <div style={{display:'flex',gap:8,flexWrap:'wrap'}}><button className="btn btn-terracotta" type="submit" disabled={busy||disabled||!available||(formMode==='refund'&&!validAmount)||(formMode==='cancel'&&!validReason)||(manual&&!ack)}>{busy?'Procesando…':submitted?(formMode==='cancel'?'Reintentar cancelación':'Reintentar reembolso'):formMode==='cancel'?'Confirmar cancelación':'Confirmar reembolso'}</button><button type="button" className="btn" disabled={busy} onClick={close}>{submitted?'Cerrar':'Volver sin cambios'}</button></div>
  </form>}
 </section>;
}

