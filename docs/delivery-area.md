# Delivery dentro del estado de Nueva York

La cobertura permitida es **New York State**, no solo NYC. El estado se comprueba
con la respuesta de Google Geocoding obtenida por el servidor y restringida a US.
La ciudad, ZIP, estado o coordenadas enviados por el navegador no autorizan cobertura.
No se fuerza la búsqueda a NY: una dirección de otro estado debe rechazarse,
no convertirse en otra dirección parecida dentro de Nueva York.

`deliveryArea.ts` centraliza la regla y sus mensajes ES/EN. Se aplica al checkout
normal y Zelle, altas y generación de suscripciones, nuevos pedidos manuales,
cambios de dirección o de pickup a delivery y aprobación de direcciones propuestas.
La disponibilidad de cada entrega sigue pendiente de confirmación antes de pagar.
La web y pickup no se restringen por IP ni residencia del comprador.

Si no se puede verificar el estado (Google caído, sin clave o sin estado), no se
crea el delivery: se devuelve `DELIVERY_AREA_UNVERIFIED` con 503 y opción de
reintentar. Hace falta `GOOGLE_MAPS_SERVER_KEY` operativa en Production. El SDK de
mapas del navegador sigue siendo opcional y la dirección puede escribirse a mano.
Los pedidos existentes no se cancelan ni reembolsan por este cambio. Una dirección
existente fuera de NY debe revisarse por separado; editar solo notas/importes no
la vuelve a validar. Las consultas de eventos no reservan pedidos ni capacidad.

Pruebas: direcciones fuera de NY (incluido Charlotte, NC), NYC y otras ciudades
del estado, estado escrito por el cliente distinto al geocodificado, indisponibilidad,
pickup, aviso ES/EN y revalidación de direcciones guardadas antes de renovar.
