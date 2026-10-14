export type WhatsappOrderEvent = "order_received" | "date_confirmed" | "payment_received" | "pickup_ready" | "out_for_delivery";
export const WHATSAPP_ACCOUNT = "ACfac0948ed5c53c138a4bf152a4ceb6d1";
export const WHATSAPP_SENDER = "whatsapp:+19144547959";
export const whatsappTemplates = {
  order_received: {
    en: { sid: "HX135dd0545b0953831661ee321063d15e", body: "Hi {{1}}! NOT received your order {{2}}. Availability and your date are still pending confirmation. We'll be in touch to agree the details before any payment. Thanks for choosing our little bakery." },
    es: { sid: "HXfe19eae647d36095507c25a07672ab55", body: "¡Hola, {{1}}! En NOT recibimos tu pedido {{2}}. La disponibilidad y la fecha siguen pendientes de confirmación. Te contactaremos para acordar los detalles antes de pedirte el pago. Gracias por elegir nuestro obrador." },
  },
  date_confirmed: {
    en: { sid: "HX19121d61126212e3188fabda0d0688ec", body: "Hi {{1}}! Your NOT order {{2}} is available for the agreed date: {{3}}. Fulfillment: {{4}}. Review the confirmed details and pay any balance due at {{5}}. See you soon!" },
    es: { sid: "HX3866631b621d04bf36c8fe875d17e3a4", body: "¡Hola, {{1}}! Tu pedido {{2}} de NOT tiene disponibilidad confirmada para la fecha acordada: {{3}}. Modalidad: {{4}}. Revisa los detalles confirmados y paga el saldo pendiente, si corresponde, en {{5}}. ¡Nos vemos pronto!" },
  },
  payment_received: {
    en: { sid: "HXb97e73a20e21297fe9a6cdeda110483f", body: "Hi {{1}}! We've verified your payment of {{3}} for NOT order {{2}}. Your payment is confirmed. Thank you from the NOT team!" },
    es: { sid: "HX546c2e93ab1cfae8ff22e1d241f1273b", body: "¡Hola, {{1}}! Verificamos tu pago de {{3}} para el pedido {{2}} de NOT. El pago queda confirmado. ¡Gracias de parte del equipo NOT!" },
  },
  pickup_ready: {
    en: { sid: "HX23bd82ecc01e99988654e69d0b1bcf97", body: "Hi {{1}}! Your NOT order {{2}} is ready for pickup. Please use the pickup details agreed for {{3}}. You can review your order here: {{4}}. See you soon!" },
    es: { sid: "HXde60c6b82d699ff1e8603ad29e97d657", body: "¡Hola, {{1}}! Tu pedido {{2}} de NOT está listo para recoger. Sigue los detalles de recogida acordados para el {{3}}. Puedes revisar tu pedido aquí: {{4}}. ¡Nos vemos pronto!" },
  },
  out_for_delivery: {
    en: { sid: "HXde292559e84f4dfe5bb729bb849829f4", body: "Hi {{1}}! Your NOT order {{2}} is out for delivery for the agreed date: {{3}}. We will use the delivery details confirmed for your order. Review them here: {{4}}. Thanks from the NOT team!" },
    es: { sid: "HX2d4ded206959b022fdd0f0b8422e62a1", body: "¡Hola, {{1}}! Tu pedido {{2}} de NOT está en reparto para la fecha acordada: {{3}}. Usaremos los detalles de entrega confirmados en tu pedido. Revísalos aquí: {{4}}. ¡Gracias de parte del equipo NOT!" },
  },
} as const;
