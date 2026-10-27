# Gastos y comprobantes privados

La sección **Contabilidad → Gastos**, disponible para administradores en
`/app/admin?s=gastos`, reúne el registro diario, las cuentas por pagar y el
resumen de gastos. Utiliza las cuentas, movimientos y facturas existentes del
libro contable. No crea un segundo registro de gastos.

## Flujo de trabajo

- **Registrar gasto** abre un formulario corto. El usuario elige **Ya pagado**
  o **Por pagar** y completa concepto, importe, fecha y categoría. Un gasto
  pagado necesita una cuenta de pago; una cuenta pendiente necesita proveedor
  y vencimiento. Referencia y comprobante son opcionales.
- **Subir factura** utiliza la lectura existente. El documento queda como
  borrador y requiere revisión antes de registrar un gasto o una cuenta pendiente.
- **Gastos registrados** permite buscar, filtrar por categoría y cuenta,
  revisar el detalle y descargar el comprobante. La lista muestra 25
  movimientos por página.
- **Por pagar** muestra el saldo abierto de todas las fechas, con filtros de
  vencidas y pagos parciales. Registrar un pago utiliza la operación contable
  existente. Anular una cuenta sin pagos exige un motivo y conserva el registro.
- **Resumen** desglosa los gastos por categoría, proveedor y mes.
- **Herramientas contables** conserva el acceso a cuentas, equipos, importación
  y libro completo. Abrir Gastos o el libro desde esta sección no dispara
  automáticamente una importación de registros anteriores.

Los formularios conservan sus datos ante errores y bloquean el cierre mientras
se sube un documento o se guarda. Los estados de carga, error, ausencia de datos
y lectura incompleta se presentan de forma diferenciada.

## Qué significan los importes

`src/lib/expenseReport.ts` calcula importes en centavos enteros a partir de
las líneas de las cuentas de gasto. Incluye comisiones registradas y ajustes
con su signo y fecha. Un movimiento con varias líneas se cuenta una sola vez;
al filtrar una categoría, su importe corresponde únicamente a esa categoría.

El filtro de cuenta relacionada selecciona movimientos que incluyen esa cuenta;
no reparte el gasto entre cuentas ni atribuye una proporción inventada.
La búsqueda y categoría también filtran las cuentas pendientes.

El período afecta a los gastos registrados. **Por pagar** y **Vencido** son
saldos actuales de todas las fechas, independientes del período y de la cuenta
de pago elegida. Si el usuario cambia a Por pagar con un filtro de cuenta activo,
la pantalla explica que ese filtro sigue aplicado al resumen histórico y permite
quitarlo.

Una factura pendiente no se suma al gasto otra vez al registrar su pago.
Las compras de ingredientes y envases alimentan el cálculo de recetas sin crear
un gasto adicional por vincular sus líneas. Equipos, transferencias y retiros
del dueño se mantienen en el libro y no se presentan como gasto corriente.
Este apartado no calcula impuestos ni declara beneficio contable.

El indicador de comprobantes pendientes excluye originales ya revertidos,
sus anulaciones y las comisiones importadas de Stripe. Cuenta documentos de
origen, no cada línea contable.

## Lecturas incompletas y exportación

La integridad del resultado depende de leer cuentas, movimientos y facturas.
El servidor incorpora los tres estados de completitud a
`purchaseSourcesComplete`.

Si la lectura es parcial, la interfaz muestra una advertencia, sustituye los
indicadores principales por un guion y deshabilita la exportación. Las listas y
los desgloses disponibles siguen siendo revisables; el resumen indica expresamente
que es parcial. Las listas vacías de gastos y pendientes advierten que esa lectura
no permite concluir que no hubo gastos o que todo está pagado.

El CSV utiliza el conjunto filtrado completo, no solo la página visible.
El CSV de Por pagar respeta su filtro de estado. Ambos escapan fórmulas de
hojas de cálculo y exportan la presencia del adjunto, sin URL ni token de descarga.

## Acceso y comprobantes

El servidor verifica la sesión y el rol administrativo actual. Las colecciones
contables no se abren al cliente. La visibilidad de una sección o un botón no
autoriza una operación.

Las cargas nuevas utilizan tickets privados asociados al administrador y al
tipo de documento. La API prepara una ruta temporal, recibe la generación
exacta subida y verifica tamaño, tipo declarado y firma del archivo.
Se admiten JPG, PNG, WebP y PDF de menos de 10 MB.

El servidor archiva un original con precondición de creación, sin tokens públicos
de descarga, y guarda su generación y SHA-256. Los recibos manuales se guardan como
referencias `nac-receipt:`; las facturas nuevas, como `nac-invoice:`.
Los movimientos manuales nuevos no aceptan una URL arbitraria como comprobante.
La contabilización comprueba que el recibo está listo y pertenece a la carga
del administrador que registra el movimiento.

La descarga pasa por una API administrativa, comprueba el original archivado y
devuelve el documento como adjunto, con caché privada deshabilitada y
`nosniff`. La UI no navega a URLs arbitrarias ni incluye los documentos en
la analítica o el CSV.

Los comprobantes históricos se conservan. Sus enlaces antiguos no se convierten
retroactivamente en privados con esta entrega; el lector restringe su apertura a
los hosts HTTPS de Firebase admitidos. Las liquidaciones y correcciones conservan
los originales ya verificados por el flujo existente.

Este cambio no modifica las reglas de Firebase. Las rutas nuevas de originales
están cubiertas por la denegación existente para rutas no autorizadas; la carga
temporal reutiliza la ruta de subida permitida.

## Integridad y límites

Los importes, cuentas activas, períodos cerrados, saldos pendientes y
sobrepagos se validan en el servidor. Las operaciones de pago y sus movimientos
se guardan mediante transacciones. Los ajustes y anulaciones conservan el historial.

La protección de reintentos utiliza el mismo identificador de solicitud.
No equivale a detectar cualquier gasto parecido que un usuario introduzca
manualmente en dos formularios distintos. La lectura de facturas conserva además
sus controles específicos de duplicados.

Las pruebas usan datos ficticios. Ninguna comprobación requiere registrar una
compra real, efectuar un pago, enviar comunicaciones o modificar una factura de
producción.

## Pruebas y mantenimiento

- `expenseReport.test.ts`: cálculos, filtros, duplicados, ajustes y CSV.
- `expenseWorkspaceUI.test.tsx`: fechas, pendientes, paginación, lectura parcial
  y bloqueo del cierre durante una carga.
- `expenseFormUI.test.tsx`: validación, modos pagado/pendiente y reintentos.
- `accountingCompleteness.test.ts`: lectura parcial de las fuentes.
- `receiptRef.test.ts`, `accountingReceiptRoute.test.ts` y
  `accountingReceipt.emulator.test.ts`: referencias, acceso, archivo y descarga.
- Las suites de contabilidad, captura de facturas y correcciones verifican las
  transacciones y la compatibilidad con documentos existentes.

Las pruebas con emulador deben ejecutarse con un proyecto de demostración.
Un resultado omitido por falta de emulador no es una validación de integración.
