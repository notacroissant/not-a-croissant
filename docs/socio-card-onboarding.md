# Alta con carnet SOCIO

Entrada: `/socio`, en español e inglés según el idioma de la web.

1. Foto/captura primero, sin cuenta. Compresión local, lectura de nombre/club/ID y avance automático a revisión editable. No inventa correo, teléfono, vigencia ni datos ausentes.
2. Confirmación de los datos y cuenta obligatoria (Google, email/password o login). El nombre leído se utiliza al registrar la cuenta. El borrador permanece en sessionStorage de esa pestaña hasta enviarlo; caduca tras 24 h de inactividad. Si falla la lectura, permite completar los datos sin repetir la foto.
3. Correo verificado en Firebase Auth antes de enviar. La imagen queda privada, la solicitud pendiente y el cliente puede ir a la tienda. No se aplica beneficio a compras anteriores a la aprobación.
4. Tienda → Promos → Socios y equipos → Solicitudes con carnet SOCIO. El administrador ve imagen/datos, elige un grupo del partner SOCIO, corrige el ID si hace falta y confirma que comprobó titularidad/vigencia con SOCIO. Puede devolver con motivo para reenviar. Una fecha sin etiqueta o el indicador LIVE no prueban vigencia.

La aprobación crea/actualiza la membresía del grupo asociada a UID y correo verificado. Los cupones restringidos existentes comprueban esa membresía en servidor al validar y al reservar el pedido. No se crean ni activan cupones, descuentos, regalos, emails o SMS en este cambio. SOCIO no proporciona todavía una API de verificación; OCR **no** es autenticación. La comprobación manual es obligatoria. Un ID normalizado queda reservado de forma transaccional a una cuenta, incluso entre grupos; las excepciones requieren revisión de administración. Una solicitud por cuenta; no se implementa autoservicio para cambiar de club.

## Privacidad y abuso

- OCR público: BotID primero, 8 intentos por IP/hora y presupuesto global de 150 lecturas/24 h. Usa el lector Google Cloud Vision existente y `VISION_OCR`; si está apagado o falla, permite entrada manual.
- Cuerpo limitado durante lectura del stream; 600 KB de imagen, JPG/PNG/WebP decodificados con Sharp, máximo 16 Mpx, sin animación. El servidor elimina metadatos y normaliza a JPEG. No se aceptan URLs ni SVG/PDF.
- Ninguna imagen/texto OCR persiste en servidor antes del envío autenticado. No se escriben logs con imagen/texto. Borrador de navegador no concede permisos.
- `/api/members/application` exige cuenta real con email verificado; rechaza invitados. Límite 6 envíos/IP y cuenta/hora. Reintentos pendientes conservan la misma evidencia.
- `socioApplications`, `socioEvidence`, `socioCardClaims` son colecciones privadas bajo denegación por defecto en Firestore. La imagen solo se devuelve mediante API admin, nunca mediante URL pública/token de descarga. Respuestas privadas `no-store`.
- `socioEvidence` contiene el JPEG acotado separado de los metadatos. Se elimina al aprobar/rechazar; caduca a los 30 días y `/api/cron/cleanup-orders` elimina vencidos diariamente (hasta 200/ejecución, con relectura transaccional). Se excluye del backup para no prolongar la retención de fotos. Los datos de membresía/revisión permanecen.
- Revisión con número de versión y validación de cuenta actual; duplicados concurrentes no pueden activar dos membresías para un mismo ID. Membresías suspendidas/vencidas no aparecen como activas al cliente.

## Verificación

Pruebas de parser, raster inválido/tamaño, BotID/rate limit antes de OCR y fallback; componente para foto → autorrelleno → cuenta y bloqueo de correo sin verificar; emulador para privacidad, idempotencia, cuenta modificada, versiones, duplicado concurrente, revisión y vencimiento de evidencia. No usar carnets/personas reales ni enviar invitaciones durante pruebas.
