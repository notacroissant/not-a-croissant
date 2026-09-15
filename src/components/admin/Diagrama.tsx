import type { DiagramName } from "@/lib/panelGuide";

/**
 * Los dibujos de la Ayuda.
 *
 * Explican el CONCEPTO —el camino de un pedido, quién ve qué, por dónde entra
 * el dinero—, no la pantalla, así que siguen siendo verdad aunque movamos un
 * botón. Por eso son dibujos y no capturas: una captura envejece y una ayuda
 * que miente es peor que no tenerla.
 *
 * Están hechos con texto y cajas de verdad, no con SVG. Antes eran SVG sobre un
 * lienzo fijo de 340 unidades, y ahí estaba el problema: en un teléfono ese
 * lienzo se encoge para caber en 316px y ARRASTRA el texto con él. Las
 * etiquetas acababan dibujadas a 6px al lado de párrafos de 13.5px. No es que
 * se leyeran mal: no se leían. Con texto normal la letra mide lo mismo en el
 * teléfono que en el monitor, se parte sola cuando hace falta y respeta el
 * tamaño de letra que tenga puesto quien mira.
 *
 * El aspecto vive en globals.css (.dia-*), con la paleta de la marca.
 */

/** Una parada del recorrido. La última va en granate: es el final. */
function Pastilla({ children, fin }: { children: React.ReactNode; fin?: boolean }) {
  return <span className={fin ? "dia-pastilla dia-fin" : "dia-pastilla"}>{children}</span>;
}

/**
 * La flecha entre dos cajas.
 *
 * En pantalla ancha apunta a la derecha; cuando el flujo se apila en un
 * teléfono, globals.css la gira y apunta hacia abajo. Una sola flecha en el
 * marcado, dos lecturas.
 */
function Flecha({ nota }: { nota?: string }) {
  return (
    <span className="dia-flecha" aria-hidden="true">
      {nota && <span className="dia-flecha-nota">{nota}</span>}
      <span className="dia-punta">→</span>
    </span>
  );
}

/** El camino de un pedido, de recibido a entregado. Los estados son los de verdad. */
function Pedido() {
  const pasos = ["Recibido", "Horneando", "Listo", "En camino", "Entregado"];
  return (
    <figure
      className="dia"
      role="img"
      aria-label="El camino de un pedido: Recibido, Horneando, Listo, En camino y Entregado. Cada flecha es un botón que tocas tú, y en cada paso el cliente recibe un aviso automático."
    >
      <div className="dia-nota dia-nota-acento">cada flecha es un botón que tocas tú</div>
      {/* Se parte en varias líneas cuando no cabe: cinco paradas seguidas no
          entran en un teléfono sin encoger la letra, y encoger la letra es
          justamente lo que estamos arreglando. */}
      <div className="dia-fila">
        {pasos.map((nombre, i) => (
          <span key={nombre} className="dia-tramo">
            <Pastilla fin={i === pasos.length - 1}>{nombre}</Pastilla>
            {i < pasos.length - 1 && <Flecha />}
          </span>
        ))}
      </div>
      <div className="dia-llave">
        <span className="dia-nota">en cada paso, el cliente recibe un aviso solo</span>
      </div>
    </figure>
  );
}

/** Quién ve qué. Una tabla de verdad, que es lo que esto siempre fue. */
function Roles() {
  const filas: { que: string; admin: boolean | string; editor: boolean | string; driver: boolean | string; kitchen: boolean | string }[] = [
    { que: "Pedidos y entregas", admin: true, editor: false, driver: "las suyas", kitchen: "preparación" },
    { que: "Dinero: cobros, gastos, ingresos", admin: true, editor: false, driver: false, kitchen: false },
    { que: "Precios", admin: true, editor: false, driver: false, kitchen: false },
    { que: "Fichas de clientes", admin: true, editor: false, driver: "el contacto", kitchen: false },
    { que: "Fotos, nombres y stock", admin: true, editor: true, driver: false, kitchen: false },
    { que: "Textos de la página", admin: true, editor: true, driver: false, kitchen: false },
    { que: "Anuncios al newsletter", admin: true, editor: true, driver: false, kitchen: false },
    { que: "Equipo y roles", admin: true, editor: false, driver: false, kitchen: false },
  ];

  /**
   * El "sí" es la noticia y el "no" es el fondo, así que la ✓ va en granate y
   * la ✗ apagada. Pero apagado no es invisible: una ✗ dice que ese rol NO puede
   * hacer eso, o sea que es contenido, y por eso lleva su propio tono legible y
   * no el de las rayas de separación.
   */
  function marca(v: boolean | string) {
    if (v === true) return <span className="dia-si">✓</span>;
    if (v === false) return <span className="dia-no">✗</span>;
    return <span className="dia-parcial">{v}</span>;
  }

  return (
    <figure className="dia" style={{ overflowX: "auto" }}>
      <table className="dia-tabla">
        <caption className="sr-only">
          Qué alcanza cada rol: el administrador lo ve todo; el editor sólo el aspecto de la tienda; el
          repartidor sólo sus entregas; obrador, la preparación.
        </caption>
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">Qué</span>
            </th>
            <th scope="col">Admin</th>
            <th scope="col">Editor</th>
            <th scope="col">Repartidor</th>
            <th scope="col">Obrador</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.que}>
              <th scope="row">{f.que}</th>
              <td>{marca(f.admin)}</td>
              <td>{marca(f.editor)}</td>
              <td>{marca(f.driver)}</td>
              <td>{marca(f.kitchen)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/** Por dónde entra el dinero, y quién confirma cada camino. */
function Dinero() {
  return (
    <figure
      className="dia"
      role="img"
      aria-label="Los dos caminos del dinero: con tarjeta lo confirma Stripe solo; con Zelle o efectivo lo confirmas tú a mano en la pestaña Pagos."
    >
      <div className="dia-nota dia-nota-titulo">El cliente paga</div>

      {/* Camino automático */}
      <div className="dia-flujo">
        <Pastilla>
          Tarjeta
          <small>Apple Pay · Google Pay</small>
        </Pastilla>
        <Flecha nota="solo" />
        <Pastilla>Cobrado</Pastilla>
      </div>

      {/* Camino a mano */}
      <div className="dia-flujo">
        <Pastilla>
          Zelle
          <small>y el efectivo del mostrador</small>
        </Pastilla>
        <Flecha nota="tú" />
        <Pastilla>Miras el comprobante</Pastilla>
        <Flecha />
        <Pastilla>Cobrado</Pastilla>
      </div>

      <figcaption className="dia-pie">
        Hasta que no marcas el Zelle, para la aplicación ese pedido no está pagado.
      </figcaption>
    </figure>
  );
}

const DIAGRAMAS: Record<DiagramName, () => React.ReactElement> = {
  pedido: Pedido,
  roles: Roles,
  dinero: Dinero,
};

export default function Diagrama({ name }: { name: DiagramName }) {
  const D = DIAGRAMAS[name];
  return D ? <D /> : null;
}

