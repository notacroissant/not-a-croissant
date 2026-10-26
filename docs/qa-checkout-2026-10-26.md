# Checkout y seguimiento — 26 de octubre de 2026

## Alcance

- La confirmación se deriva de `paymentStatus`, método, comprobante y coordinación
  de delivery. Un comprobante no equivale a dinero verificado. El enlace para
  continuar reutiliza el pedido existente.
- Se conserva la reconciliación con Stripe antes de leer el pedido, la recuperación
  con plazos/reintento y el marcador que evita borrar un carrito nuevo al abrir una
  confirmación antigua.
- Los errores de nombre, correo y teléfono se muestran junto al campo, con
  `aria-invalid`, descripción y foco. Cliente y servidor comparten las restricciones
  de contacto que ya aplicaba el servidor.
- Se revisó la PR #166 y se reutilizaron el mapeo de errores de dirección y las
  mejoras de `DeliveryFields`. No se integró su rama completa. Se conservan los
  controles visibles, opcionales y sin marcar de WhatsApp/SMS del `main` actual.
- Cambiar retiro/delivery conserva la fecha elegida. Una fecha vacía, anterior al
  mínimo o incompatible con delivery muestra el motivo y bloquea una nueva compra.
  La recuperación de un intento idéntico ya enviado conserva su excepción existente.
- El grupo se llama «Pedidos activos»; una reserva de delivery en etapa inicial
  muestra coordinación pendiente. Una etapa de producción ya avanzada se respeta.
  El origen desconocido se presenta como «Pedido recibido». No se migran estados.
- Jamón y queso y clásicas frozen siguen sin fotografía: se usa una tarjeta de
  marca explícitamente sin foto. Los archivos de marca aportados no contienen esas
  fotos. Pendiente: fotografías reales aprobadas de ambos productos.

## Evidencia y límites

En producción, sin enviar pedidos, se probó con teclado la secuencia delivery →
retiro → 2026-10-26: el campo conservó el 26 y mostró el mínimo 2026-10-28, bloqueando
continuar. No se reprodujo el salto exacto al 31 descrito en la prueba automatizada.
Sí se observó que seleccionar delivery sustituía automáticamente la fecha por el
31; ese cambio implícito se elimina. La selección desde el calendario nativo queda
pendiente de completar en un navegador/dispositivo que exponga el selector.

Validación local: `npm test` (2073 pruebas Vitest y 16 de tooling), lint, tipos y
auditoría sin vulnerabilidades. Los 677 tests de emuladores omitidos en esa ejecución
no se cuentan como integración superada; la integración Firestore/Storage y Packaging
debe comprobarse por separado en CI del último SHA. Las regresiones cubren ES/EN,
validación y foco, estados de confirmación, conservación de datos, fechas explícitas,
recuperación/idempotencia, importes, docenas, mínimo delivery, cupones y cancelación.
Las pruebas de correos y pagos con mocks no acreditan entrega o cobro real.

La preview del primer SHA de esta PR (`18bea2a`) quedó READY. Se verificó sin enviar
pedidos: catálogo, docena de clásicas a $30, contacto inválido con error/foco y
conservación de datos, delivery a $40 sin sustituir la fecha incompatible. CI y
Packaging de ese SHA pasaron, incluyendo Firestore y Storage. Se deben verificar de
nuevo los checks de cualquier commit posterior; el resultado vigente está en la PR.

Pendiente la inspección visual a 320, 375 y 390 px y la revisión visual de los estados
privados de confirmación/seguimiento. Los componentes se cubren con regresiones
jsdom, pero eso no acredita layout en navegador. El navegador de esta sesión no
expone redimensionado y su política bloquea la apertura de archivos locales del
visor aislado; no se ha sustituido esta comprobación por un resultado simulado.

La auditoría detectó GHSA-xjj6-f33q-929c en Undici 8.10.2, dependencia de desarrollo
de jsdom. Se fija únicamente ese transitorio a 8.12.2; no se desactiva el control.

La configuración inspeccionada de `not-a-croissant-app` asigna las mismas entradas
Stripe a Preview y Production, sin override de rama ni entorno test separado.
Production está en modo live. No se recuperaron ni copiaron claves privadas y no se
simularon pagos en ese entorno. Quedan bloqueados los pagos Stripe aprobados,
rechazados y 3D Secure y su webhook real hasta disponer de un proyecto Firebase de
desarrollo, claves Stripe test, webhook test y comunicaciones aisladas.

No se crearon cobros ni pedidos reales, no se enviaron comunicaciones y no se
reactivaron NAC-8Z7GSG, NAC-EVESD7 ni NAC-DK9ZDA. No se cambian precios, permisos,
reglas comerciales, historial, reglas Firebase ni configuración live.

La publicación debe seguir `docs/development.md`: checks del último SHA, preview,
checks del SHA integrado y promoción manual del Production READY exacto, manteniendo
`autoAssignCustomDomains: false`. Este documento no acredita una promoción.
