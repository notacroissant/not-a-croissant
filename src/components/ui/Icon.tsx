import type { ReactElement } from "react";

/**
 * Small line-icon set (Lucide-style, 24×24, stroke = currentColor).
 * Replaces emoji in navigation and actions for a cleaner, on-brand look.
 */
export type IconName =
  | "store"
  | "box"
  | "user"
  | "bag"
  | "calendar"
  | "clock"
  | "lock"
  | "check"
  | "card"
  | "bank"
  | "whatsapp"
  | "pin"
  | "plus"
  | "minus"
  | "arrowLeft"
  | "arrowRight"
  | "chevronRight"
  | "x"
  | "truck"
  | "bell"
  | "edit"
  | "dots"
  | "medialuna"
  | "alert"
  | "flame"
  | "paperclip"
  | "tag"
  | "phone"
  | "mail"
  | "image"
  | "search"
  | "note"
  | "chat"
  | "map"
  | "moon"
  | "settings"
  | "download"
  | "undo"
  | "sparkle"
  | "repeat"
  | "gift"
  | "bookmark"
  | "mobile"
  | "megaphone"
  | "home"
  | "globe"
  | "menu"
  | "chevronDown"
  | "fullscreen";

const PATHS: Record<IconName, ReactElement> = {
  menu: <><path d="M4 6h16M4 12h16M4 18h16" /></>,
  chevronDown: <path d="m6 9 6 6 6-6" />,
  fullscreen: <path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5" />,
  dots: (
    <>
      <circle cx="5" cy="12" r="1" />
      <circle cx="12" cy="12" r="1" />
      <circle cx="19" cy="12" r="1" />
    </>
  ),
  store: (
    <>
      <path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7" />
      <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
      <path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4" />
      <path d="M2 7h20" />
      <path d="M22 7v2a2 2 0 0 1-2 2 2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 16 11a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 12 11a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 8 11a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 4 11a2 2 0 0 1-2-2V7" />
    </>
  ),
  box: (
    <>
      <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
      <path d="m3.3 7 8.7 5 8.7-5" />
      <path d="M12 22V12" />
    </>
  ),
  user: (
    <>
      <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </>
  ),
  bag: (
    <>
      <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
      <path d="M3 6h18" />
      <path d="M16 10a4 4 0 0 1-8 0" />
    </>
  ),
  calendar: (
    <>
      <rect width="18" height="18" x="3" y="4" rx="2" />
      <path d="M3 10h18" />
      <path d="M8 2v4" />
      <path d="M16 2v4" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  lock: (
    <>
      <rect width="18" height="11" x="3" y="11" rx="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </>
  ),
  check: <path d="M20 6 9 17l-5-5" />,
  card: (
    <>
      <rect width="20" height="14" x="2" y="5" rx="2" />
      <path d="M2 10h20" />
    </>
  ),
  bank: (
    <>
      <path d="M3 22h18" />
      <path d="M6 18v-7" />
      <path d="M10 18v-7" />
      <path d="M14 18v-7" />
      <path d="M18 18v-7" />
      <path d="M12 2 3 8h18Z" />
    </>
  ),
  whatsapp: <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />,
  pin: (
    <>
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
      <circle cx="12" cy="10" r="3" />
    </>
  ),
  plus: (
    <>
      <path d="M5 12h14" />
      <path d="M12 5v14" />
    </>
  ),
  minus: <path d="M5 12h14" />,
  arrowLeft: (
    <>
      <path d="m12 19-7-7 7-7" />
      <path d="M19 12H5" />
    </>
  ),
  arrowRight: (
    <>
      <path d="M5 12h14" />
      <path d="m12 5 7 7-7 7" />
    </>
  ),
  chevronRight: <path d="m9 18 6-6-6-6" />,
  x: (
    <>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </>
  ),
  truck: (
    <>
      <path d="M14 18V6a1 1 0 0 0-1-1H2a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h1" />
      <path d="M14 9h4l3 3v5a1 1 0 0 1-1 1h-1" />
      <circle cx="6.5" cy="18.5" r="1.7" />
      <circle cx="17.5" cy="18.5" r="1.7" />
    </>
  ),
  // El lápiz, para los textos de la página.
  edit: (
    <>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </>
  ),
  bell: (
    <>
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </>
  ),

  // ── Los 24 que sacaron a los emoji del sistema operativo ──
  // Dibujados para esta marca siguiendo ICONOS.md, en el mismo lienzo de
  // 24×24 y sin color ni grosor propios: los pone el componente de abajo.
  // Un emoji lo pinta el teléfono de cada persona; esto lo pintamos nosotros.
  /** La marca. Sale del primer grupo de public/logo-cream.svg: cuerpo, dos alas y las marcas del horneado. */
  medialuna: (
    <>
      <path d="M7.4 20.6A8.8 8.8 0 1 1 17.2 20.2C16.2 13.8 8 14 7.4 20.6Z"/>
      <path d="M8.8 6.4c-.8 3-.2 6 1.6 8.2"/>
      <path d="M15.6 6c1 3 .8 6-1 8.2"/>
    </>
  ),
  /** Aviso o error. Cada mensaje rojo del panel. */
  alert: (
    <>
      <path d="M14.2 4.6 21.3 17.2c1 1.8-.3 4-2.3 4H5c-2 0-3.3-2.2-2.3-4L9.8 4.6a2.5 2.5 0 0 1 4.4 0Z"/>
      <path d="M12 9.8v4"/>
      <path d="M12 17.2h.01"/>
    </>
  ),
  /** En el horno. */
  flame: (
    <>
      <path d="M12 2.8c4 4.4 6.6 7.6 6.6 11a6.6 6.6 0 0 1-13.2 0c0-3 2-5.8 4.6-7.8-.2 2.5.8 4 2.4 4.4.7-2.8.6-5.2-.4-7.6Z"/>
    </>
  ),
  /** El comprobante de pago que sube el cliente. */
  paperclip: (
    <>
      <path d="M19.4 11.8 11.8 19.4a5.4 5.4 0 0 1-7.6-7.6l8-8a3.6 3.6 0 0 1 5.2 5.2l-8 8a1.8 1.8 0 0 1-2.6-2.6l7.2-7.2"/>
    </>
  ),
  /** Cupón de descuento. */
  tag: (
    <>
      <path d="M12.2 2.8H5.6a2.8 2.8 0 0 0-2.8 2.8v6.6c0 .8.3 1.5.8 2l7.8 7.8a2.8 2.8 0 0 0 4 0l6.6-6.6a2.8 2.8 0 0 0 0-4l-7.8-7.8c-.5-.5-1.2-.8-2-.8Z"/>
      <circle cx="8.4" cy="8.4" r="1.7"/>
    </>
  ),
  /** Llamar al cliente. */
  phone: (
    <>
      <path d="M6.2 3h3.1l1.7 5-2.4 1.6a15.2 15.2 0 0 0 6.9 6.9l1.6-2.4 5 1.7v3.1a2.4 2.4 0 0 1-2.6 2.4A19.6 19.6 0 0 1 3.8 5.6 2.4 2.4 0 0 1 6.2 3Z"/>
    </>
  ),
  /** Email. */
  mail: (
    <>
      <rect x="2.6" y="4.6" width="18.8" height="14.8" rx="5"/>
      <path d="M4.2 7 12 13l7.8-6"/>
    </>
  ),
  /** Las fotos de la página. */
  image: (
    <>
      <rect x="2.6" y="3.6" width="18.8" height="16.8" rx="5"/>
      <path d="M18.4 6A2.9 2.9 0 1 1 15.5 8.9c1.7.2 3-1.2 2.9-2.9Z"/>
      <path d="M4 18.6c3-5.2 5.4-7.8 7.2-7.8 2.4 0 4.4 4.4 6.6 4.4 1 0 2-.6 2.9-1.8"/>
    </>
  ),
  /** Buscar. */
  search: (
    <>
      <circle cx="10.4" cy="10.4" r="7.4"/>
      <path d="M15.8 15.8 21.2 21.2"/>
    </>
  ),
  /** Nota interna sobre un pedido. */
  note: (
    <>
      <rect x="4.4" y="2.8" width="15.2" height="18.4" rx="4.4"/>
      <path d="M8.2 9.6h7.6"/>
      <path d="M8.2 13.6h7.6"/>
      <path d="M8.2 17.6h4.4"/>
    </>
  ),
  /** Compartir o mensaje. */
  chat: (
    <>
      <path d="M21.4 11.8c0 4.4-4.2 7.8-9.4 7.8a11 11 0 0 1-3-.4l-5.2 2.2 1.6-4a6.9 6.9 0 0 1-2.8-5.6C2.6 7.5 6.8 4 12 4s9.4 3.5 9.4 7.8Z"/>
    </>
  ),
  /** Ver la entrega en el mapa. */
  map: (
    <>
      <path d="M9 3 3.6 5.1c-.6.2-1 .8-1 1.4v12.9c0 1 1 1.7 2 1.4l4.4-1.6 5.6 2.2 5.4-2.1c.6-.2 1-.8 1-1.4V5c0-1-1-1.7-2-1.4L14.6 5.2Z"/>
      <path d="M9 3v16.2"/>
      <path d="M14.6 5.2V21.4"/>
    </>
  ),
  /** Tienda cerrada. */
  moon: (
    <>
      <path d="M20.6 15.4A9 9 0 0 1 8.6 3.4 9 9 0 1 0 20.6 15.4Z"/>
    </>
  ),
  /** Ajustes del negocio. */
  settings: (
    <>
      <path d="M9.3 3H14.7L15 6.1 15.6 6.5 18.4 5.1 21.2 9.9 18.6 11.6 18.6 12.4 21.2 14.1 18.4 18.9 15.6 17.5 15 17.9 14.7 21H9.3L9 17.9 8.4 17.5 5.6 18.9 2.8 14.1 5.4 12.4 5.4 11.6 2.8 9.9 5.6 5.1 8.4 6.5 9 6.1Z"/>
      <circle cx="12" cy="12" r="3.2"/>
    </>
  ),
  /** Descargar el CSV de ventas. */
  download: (
    <>
      <path d="M12 3v11.6"/>
      <path d="M7.4 10.4 12 15l4.6-4.6"/>
      <path d="M3.4 16.4v1.2a3.4 3.4 0 0 0 3.4 3.4h10.4a3.4 3.4 0 0 0 3.4-3.4v-1.2"/>
    </>
  ),
  /** Volver al original, y repetir el recorrido guiado. */
  undo: (
    <>
      <path d="M3 12.4a9 9 0 1 0 3.2-6.8L3 8.4"/>
      <path d="M3 3.2v5.2h5.2"/>
    </>
  ),
  /** Pedido entregado: el final del recorrido. */
  sparkle: (
    <>
      <path d="M12 2.6c1.2 5.6 3.6 8 9.2 9.2-5.6 1.2-8 3.6-9.2 9.2-1.2-5.6-3.6-8-9.2-9.2 5.6-1.2 8-3.6 9.2-9.2Z"/>
    </>
  ),
  /** Suscripción semanal y cliente frecuente. */
  repeat: (
    <>
      <path d="M4.4 14.2A7.6 7.6 0 0 1 12 4.4h5.8"/>
      <path d="M15 1.8 18.4 4.4 15 7"/>
      <path d="M19.6 9.8A7.6 7.6 0 0 1 12 19.6H6.2"/>
      <path d="M9 22.2 5.6 19.6 9 17"/>
    </>
  ),
  /** Invita a un amigo. */
  gift: (
    <>
      <rect x="2.8" y="8" width="18.4" height="5" rx="2.5"/>
      <path d="M4.6 13v5.6a3 3 0 0 0 3 3h8.8a3 3 0 0 0 3-3V13"/>
      <path d="M12 8v13.6"/>
      <path d="M12 8C10.6 5.2 9.4 3.4 7.6 3.4a2.4 2.4 0 0 0 0 4.6Z"/>
      <path d="M12 8c1.4-2.8 2.6-4.6 4.4-4.6a2.4 2.4 0 0 1 0 4.6Z"/>
    </>
  ),
  /** Referencia de pago. */
  bookmark: (
    <>
      <path d="M6.6 2.8h10.8a2.2 2.2 0 0 1 2.2 2.2v14.6c0 1.6-1.8 2.6-3.2 1.8L12 18.6l-4.4 2.8c-1.4.8-3.2-.2-3.2-1.8V5a2.2 2.2 0 0 1 2.2-2.2Z"/>
    </>
  ),
  /** Instrucciones para el teléfono. */
  mobile: (
    <>
      <rect x="6.4" y="2.8" width="11.2" height="18.4" rx="4.4"/>
      <path d="M10.6 6.2h2.8"/>
    </>
  ),
  /** Anuncio a los suscriptores. */
  megaphone: (
    <>
      <path d="M2.8 10.4v3.2a2 2 0 0 0 2 2h1.8l9 4.8c.8.4 1.8-.2 1.8-1.2V4.8c0-1-1-1.6-1.8-1.2l-9 4.8H4.8a2 2 0 0 0-2 2Z"/>
      <path d="M6.6 15.6v3.8a2 2 0 0 0 2 2h1.4"/>
      <path d="M20 9.6a4.2 4.2 0 0 1 0 4.8"/>
    </>
  ),
  /** Dirección de entrega. */
  home: (
    <>
      <path d="M3 10.4 10.6 3.6a2 2 0 0 1 2.8 0L21 10.4v8.6a2.4 2.4 0 0 1-2.4 2.4H5.4A2.4 2.4 0 0 1 3 19Z"/>
      <path d="M9.4 21.4v-4.2a2.6 2.6 0 0 1 5.2 0v4.2"/>
    </>
  ),
  /** Idioma de la aplicación. */
  globe: (
    <>
      <circle cx="12" cy="12" r="9"/>
      <path d="M3 12h18"/>
      <path d="M12 3c2.4 2.6 3.6 5.6 3.6 9s-1.2 6.4-3.6 9c-2.4-2.6-3.6-5.6-3.6-9S9.6 5.6 12 3Z"/>
    </>
  ),
};

export default function Icon({
  name,
  size = 20,
  stroke = 1.7,
  color,
  style,
}: {
  name: IconName;
  size?: number;
  stroke?: number;
  color?: string;
  style?: React.CSSProperties;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color ?? "currentColor"}
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ display: "block", flex: "none", ...style }}
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  );
}

/**
 * Un icono pegado a su texto.
 *
 * Existe porque son más de cien sitios donde antes había un emoji al principio
 * de una etiqueta ("➕ Pedido manual"). Puestos a mano, cada uno acabaría con su
 * propia separación y su propia alineación, y eso se nota: una fila de botones
 * con los iconos bailando media línea entre sí se ve descuidada aunque cada uno
 * por separado esté bien.
 *
 * `inline-flex` + `align-items:center` alinea por el centro óptico y no por la
 * línea base, que es lo que hace que un icono cuadrado parezca hundido junto a
 * letras. El `gap` es el mismo aire que dejaba el espacio después del emoji.
 */
export function IconLabel({
  name,
  size = 15,
  stroke,
  color,
  gap = 6,
  children,
}: {
  name: IconName;
  size?: number;
  stroke?: number;
  color?: string;
  gap?: number;
  children: React.ReactNode;
}) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap }}>
      <Icon name={name} size={size} stroke={stroke} color={color} />
      {children}
    </span>
  );
}
