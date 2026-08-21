import type { DiagramName } from "@/lib/panelGuide";

/**
 * Los dibujos de la Ayuda.
 *
 * SVG a mano y no capturas de pantalla, a propósito: una captura envejece el
 * día que movemos un botón, y una ayuda que miente es peor que no tenerla.
 * Estos explican el CONCEPTO —el camino de un pedido, quién ve qué, por dónde
 * entra el dinero—, así que siguen siendo verdad aunque cambie el panel.
 *
 * Pesan nada, no traen dependencias, y el color sale de las variables de la
 * marca (globals.css), así que si cambia la paleta cambian con ella.
 */

const INK = "var(--ink)";
const TERRACOTTA = "var(--terracotta)";
/**
 * El tono de las anotaciones del diagrama: las flechas finas y las etiquetas
 * pequeñas que explican por qué pasa algo.
 *
 * Era `--gold`, que es el acento pensado para fondos OSCUROS. Sobre la crema de
 * estas tarjetas daba un contraste de 1.4:1 — es decir, no se leía: "solo",
 * "tú", "las suyas" y "en cada paso, el cliente recibe un aviso solo" estaban
 * ahí y no se veían. Un diagrama con la mitad de sus explicaciones invisibles
 * explica la mitad.
 */
const GOLD = "var(--text-faint)";
const LINE = "rgb(var(--ink-rgb) / .22)";
/**
 * La ✗ de la tabla de permisos.
 *
 * Iba dibujada con LINE, el tono de las rayas de separación — 0.22 de
 * opacidad. Pero una raya es decoración y una ✗ es CONTENIDO: dice que ese rol
 * no puede hacer eso, y se comparaba con una ✓ granate bien visible al lado.
 * Es decir, la mitad de la tabla se leía y la otra mitad se adivinaba.
 *
 * 0.5 da 3.26:1 sobre la crema, que es lo que pide el mínimo para un símbolo,
 * y sigue quedando por debajo de la ✓ — que es lo correcto: el "sí" es la
 * noticia, el "no" es el fondo.
 */
const NO = "rgb(var(--ink-rgb) / .5)";
const MUTED = "var(--text-faint)";

/** Marco común: se adapta al ancho, conserva la proporción y se anuncia solo. */
function Marco({
  viewBox,
  alto,
  titulo,
  children,
}: {
  viewBox: string;
  alto: number;
  titulo: string;
  children: React.ReactNode;
}) {
  return (
    <figure style={{ margin: "12px 0 4px" }}>
      <svg
        viewBox={viewBox}
        role="img"
        aria-label={titulo}
        style={{ width: "100%", height: "auto", maxHeight: alto, display: "block", overflow: "visible" }}
      >
        {children}
      </svg>
    </figure>
  );
}

function Etiqueta({
  x,
  y,
  children,
  color = MUTED,
  size = 9,
  weight = 600,
  anchor = "middle",
}: {
  x: number;
  y: number;
  children: React.ReactNode;
  color?: string;
  size?: number;
  weight?: number;
  anchor?: "start" | "middle" | "end";
}) {
  return (
    <text
      x={x}
      y={y}
      textAnchor={anchor}
      fill={color}
      fontSize={size}
      fontWeight={weight}
      fontFamily="inherit"
      letterSpacing=".02em"
    >
      {children}
    </text>
  );
}

/**
 * El camino de un pedido, de recibido a entregado. Los estados son los de verdad.
 *
 * Sin el nombre del botón sobre cada flecha, a propósito: en un teléfono de
 * 390px las cuatro etiquetas se tocaban y no se leía ninguna. Los nombres están
 * en el texto de al lado, que es donde se leen bien. El dibujo aporta la FORMA
 * —cinco paradas, una detrás de otra, y un aviso en cada una—, no las palabras.
 */
function Pedido() {
  const pasos = ["Recibido", "Horneando", "Listo", "En camino", "Entregado"];
  const ANCHO = 58;
  const HUECO = 12;
  const paso = ANCHO + HUECO;
  return (
    <Marco
      viewBox="0 0 340 92"
      alto={130}
      titulo="El camino de un pedido: Recibido, Horneando, Listo, En camino y Entregado. Cada flecha es un botón que tocas tú, y en cada paso el cliente recibe un aviso automático."
    >
      {pasos.map((nombre, i) => {
        const x = i * paso;
        const ultimo = i === pasos.length - 1;
        return (
          <g key={nombre}>
            <rect
              x={x}
              y={20}
              width={ANCHO}
              height={26}
              rx={13}
              fill={ultimo ? TERRACOTTA : "none"}
              stroke={ultimo ? TERRACOTTA : LINE}
              strokeWidth={1.4}
            />
            <Etiqueta x={x + ANCHO / 2} y={37} color={ultimo ? "#fff" : INK} size={9} weight={700}>
              {nombre}
            </Etiqueta>
            {!ultimo && (
              <>
                <path d={`M${x + ANCHO + 2} 33 L${x + ANCHO + HUECO - 2} 33`} stroke={TERRACOTTA} strokeWidth={1.5} strokeLinecap="round" />
                <path
                  d={`M${x + ANCHO + HUECO - 5} 30.5 L${x + ANCHO + HUECO - 2} 33 L${x + ANCHO + HUECO - 5} 35.5`}
                  stroke={TERRACOTTA}
                  strokeWidth={1.5}
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </>
            )}
          </g>
        );
      })}

      <Etiqueta x={170} y={10} color={TERRACOTTA} size={8} weight={700}>
        cada flecha es un botón que tocas tú
      </Etiqueta>

      {/* Una sola llave para los cinco, en vez de repetir "aviso" cinco veces. */}
      <path
        d={`M${ANCHO / 2} 54 L${ANCHO / 2} 62 L${4 * paso + ANCHO / 2} 62 L${4 * paso + ANCHO / 2} 54`}
        stroke={GOLD}
        strokeWidth={1.2}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M170 62 L170 68" stroke={GOLD} strokeWidth={1.2} strokeLinecap="round" />
      <Etiqueta x={170} y={80} color={GOLD} size={8.5} weight={700}>
        en cada paso, el cliente recibe un aviso solo
      </Etiqueta>
    </Marco>
  );
}

/** Quién ve qué. Tres columnas, y lo que cada una alcanza. */
function Roles() {
  const filas = [
    { que: "Pedidos y entregas", admin: true, editor: false, driver: "las suyas" },
    { que: "Dinero: cobros, gastos, ingresos", admin: true, editor: false, driver: false },
    { que: "Precios", admin: true, editor: false, driver: false },
    { que: "Fichas de clientes", admin: true, editor: false, driver: "el contacto" },
    { que: "Fotos, nombres y stock", admin: true, editor: true, driver: false },
    { que: "Textos de la página", admin: true, editor: true, driver: false },
    { que: "Anuncios al newsletter", admin: true, editor: true, driver: false },
    { que: "Equipo y roles", admin: true, editor: false, driver: false },
  ];
  // La última columna se mete hacia dentro: los textos que lleva ("las suyas",
  // "el contacto") van centrados, y a 308 se salían del borde de la tarjeta.
  const COLS = [
    { x: 192, nombre: "Admin" },
    { x: 248, nombre: "Editor" },
    { x: 304, nombre: "Repartidor" },
  ];
  const alto = 26 + filas.length * 20;
  const marca = (v: boolean | string, x: number, y: number) => {
    if (v === true) return <path d={`M${x - 4} ${y - 1} l3 3 l6 -7`} stroke={TERRACOTTA} strokeWidth={1.8} fill="none" strokeLinecap="round" strokeLinejoin="round" />;
    if (v === false) return <path d={`M${x - 3.5} ${y - 4} l7 7 M${x + 3.5} ${y - 4} l-7 7`} stroke={NO} strokeWidth={1.5} strokeLinecap="round" />;
    return <Etiqueta x={x} y={y + 2} size={6.5} color={GOLD}>{v}</Etiqueta>;
  };
  return (
    <Marco viewBox={`0 0 340 ${alto}`} alto={alto * 1.5} titulo="Qué alcanza cada rol: el administrador lo ve todo; el editor sólo el aspecto de la tienda; el repartidor sólo sus entregas.">
      {COLS.map((c) => (
        <Etiqueta key={c.nombre} x={c.x} y={12} color={INK} size={8.5} weight={800}>
          {c.nombre}
        </Etiqueta>
      ))}
      {filas.map((f, i) => {
        const y = 30 + i * 20;
        return (
          <g key={f.que}>
            <line x1={0} y1={y - 11} x2={340} y2={y - 11} stroke={LINE} strokeWidth={0.6} />
            <Etiqueta x={0} y={y} anchor="start" color={INK} size={8.5} weight={500}>
              {f.que}
            </Etiqueta>
            {marca(f.admin, COLS[0].x, y - 3)}
            {marca(f.editor, COLS[1].x, y - 3)}
            {marca(f.driver, COLS[2].x, y - 3)}
          </g>
        );
      })}
    </Marco>
  );
}

/** Por dónde entra el dinero, y quién confirma cada camino. */
function Dinero() {
  return (
    <Marco viewBox="0 0 340 132" alto={180} titulo="Los dos caminos del dinero: con tarjeta lo confirma Stripe solo; con Zelle o efectivo lo confirmas tú a mano en la pestaña Pagos.">
      <Etiqueta x={40} y={14} color={INK} size={9.5} weight={800}>
        El cliente paga
      </Etiqueta>

      {/* Camino automático */}
      <rect x={0} y={26} width={104} height={30} rx={8} fill="none" stroke={LINE} strokeWidth={1.3} />
      <Etiqueta x={52} y={41} color={INK} size={9} weight={700}>Tarjeta</Etiqueta>
      <Etiqueta x={52} y={51} color={MUTED} size={7}>Apple Pay · Google Pay</Etiqueta>
      <path d="M104 41 L150 41" stroke={GOLD} strokeWidth={1.4} strokeLinecap="round" />
      <path d="M146 38 L150 41 L146 44" stroke={GOLD} strokeWidth={1.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <Etiqueta x={127} y={34} color={GOLD} size={7} weight={700}>solo</Etiqueta>
      <rect x={150} y={26} width={92} height={30} rx={8} fill="none" stroke={GOLD} strokeWidth={1.3} />
      <Etiqueta x={196} y={45} color={INK} size={9} weight={700}>Cobrado</Etiqueta>

      {/* Camino a mano */}
      <rect x={0} y={72} width={104} height={30} rx={8} fill="none" stroke={LINE} strokeWidth={1.3} />
      <Etiqueta x={52} y={87} color={INK} size={9} weight={700}>Zelle</Etiqueta>
      <Etiqueta x={52} y={97} color={MUTED} size={7}>y el efectivo del mostrador</Etiqueta>
      <path d="M104 87 L150 87" stroke={TERRACOTTA} strokeWidth={1.4} strokeLinecap="round" />
      <path d="M146 84 L150 87 L146 90" stroke={TERRACOTTA} strokeWidth={1.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <Etiqueta x={127} y={80} color={TERRACOTTA} size={7} weight={700}>tú</Etiqueta>
      <rect x={150} y={72} width={92} height={30} rx={8} fill="none" stroke={TERRACOTTA} strokeWidth={1.3} />
      <Etiqueta x={196} y={85} color={INK} size={8.5} weight={700}>Miras el</Etiqueta>
      <Etiqueta x={196} y={96} color={INK} size={8.5} weight={700}>comprobante</Etiqueta>
      <path d="M242 87 L288 87" stroke={TERRACOTTA} strokeWidth={1.4} strokeLinecap="round" />
      <path d="M284 84 L288 87 L284 90" stroke={TERRACOTTA} strokeWidth={1.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <rect x={288} y={72} width={52} height={30} rx={8} fill="none" stroke={TERRACOTTA} strokeWidth={1.3} />
      <Etiqueta x={314} y={91} color={INK} size={9} weight={700}>Cobrado</Etiqueta>

      <Etiqueta x={0} y={124} anchor="start" color={MUTED} size={7.5} weight={500}>
        Hasta que no marcas el Zelle, para la aplicación ese pedido no está pagado.
      </Etiqueta>
    </Marco>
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
