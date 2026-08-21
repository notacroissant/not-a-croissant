import type { DeliveryAddress, Order } from "./types";
import { contactKeyOf } from "./customerKey";
import { phoneDigits } from "./phone";

/**
 * Lo que ya sabemos de alguien que ya pidió antes.
 *
 * Un pedido cargado a mano se escribe entero: nombre, teléfono, email y, si es
 * delivery, calle, ciudad y código postal. Para un cliente que pide todas las
 * semanas eso es escribir cinco veces al mes la misma dirección — y cada vez
 * es una oportunidad de equivocarse en el número del portal.
 *
 * Aquí se arma, a partir de los pedidos que ya hay, la ficha de cada persona:
 * su contacto, su lista de precios y **su dirección**. No hace falta guardar
 * nada nuevo en la base de datos: la dirección ya está escrita en su último
 * pedido de delivery.
 *
 * Es una función pura sobre los pedidos que el panel ya tiene cargados, así que
 * no cuesta una consulta más y se puede probar sin Firebase.
 */
export interface FichaRapida {
  name: string;
  phone: string;
  email: string;
  /** Su lista de precios: la del último pedido. */
  wholesale: boolean;
  /**
   * Su dirección, de la última vez que pidió a domicilio.
   *
   * Del último pedido CON dirección, no del último pedido a secas: quien pidió
   * a domicilio en junio y pasó a recoger en julio sigue viviendo donde vivía.
   */
  address: DeliveryAddress | null;
  /**
   * Lo que se le cobró de envío la última vez que se le llevó.
   *
   * Va pegado a la dirección y sale del MISMO pedido, porque responde a la
   * misma pregunta: cuánto cuesta llegar hasta ahí. `null` si nunca se le llevó.
   */
  deliveryFeeCents: number | null;
  /** Cómo suele recibir: lo del último pedido. */
  fulfillment: "pickup" | "delivery";
  /** Cuándo fue ese último pedido. Ordena la lista: primero quien pidió hace menos. */
  at: number;
}

function limpio(v: string | null | undefined): string {
  return (v ?? "").trim();
}

/**
 * Una ficha por persona, a partir de los pedidos que haya.
 *
 * Los pedidos cancelados también cuentan: que un pedido se cayera no cambia
 * dónde vive quien lo hizo, y es justo cuando alguien vuelve a pedir tras una
 * cancelación cuando más se agradece no tener que escribirlo todo otra vez.
 */
export function fichasRapidas(orders: Order[]): FichaRapida[] {
  // `dirAt` sólo vive aquí dentro: es la fecha del pedido de donde salió la
  // dirección, y hace falta para saber si un pedido que llega después la
  // reemplaza. Fuera de esta función no le importa a nadie.
  interface Acumulada extends FichaRapida {
    dirAt: number;
  }
  const mapa = new Map<string, Acumulada>();

  for (const o of orders) {
    const key = contactKeyOf(o);
    if (!key) continue;

    const suDireccion = o.fulfillment === "delivery" && o.address ? o.address : null;
    const previa = mapa.get(key);

    if (!previa) {
      mapa.set(key, {
        name: limpio(o.customerName),
        phone: limpio(o.customerPhone),
        email: limpio(o.customerEmail),
        wholesale: o.wholesale === true,
        address: suDireccion,
        deliveryFeeCents: suDireccion ? Math.max(0, Math.floor(Number(o.deliveryFeeCents) || 0)) : null,
        dirAt: suDireccion ? o.createdAt : -Infinity,
        fulfillment: o.fulfillment === "delivery" ? "delivery" : "pickup",
        at: o.createdAt,
      });
      continue;
    }

    if (o.createdAt > previa.at) {
      // El contacto, la lista de precios y la costumbre de recibir son los del
      // pedido más nuevo. Un campo vacío no borra lo que ya sabíamos: quien
      // esta vez no dejó email sigue teniendo el de la vez pasada.
      previa.name = limpio(o.customerName) || previa.name;
      previa.phone = limpio(o.customerPhone) || previa.phone;
      previa.email = limpio(o.customerEmail) || previa.email;
      previa.wholesale = o.wholesale === true;
      previa.fulfillment = o.fulfillment === "delivery" ? "delivery" : "pickup";
      previa.at = o.createdAt;
    } else {
      // Un pedido más viejo sólo puede aportar lo que falte, nunca pisar lo
      // nuevo. Es lo que rescata el email de alguien que la última vez sólo
      // dejó el teléfono.
      previa.name ||= limpio(o.customerName);
      previa.phone ||= limpio(o.customerPhone);
      previa.email ||= limpio(o.customerEmail);
    }

    // La dirección va por su cuenta, y ésta es la razón de todo el módulo: se
    // queda la más nueva que EXISTA, aunque el último pedido fuera de recoger.
    // Quien pidió a domicilio en junio y pasó a recoger en julio sigue
    // viviendo donde vivía.
    if (suDireccion && o.createdAt > previa.dirAt) {
      previa.address = suDireccion;
      previa.deliveryFeeCents = Math.max(0, Math.floor(Number(o.deliveryFeeCents) || 0));
      previa.dirAt = o.createdAt;
    }
  }

  return [...mapa.values()]
    .map(({ dirAt: _dirAt, ...ficha }) => ficha)
    .sort((a, b) => b.at - a.at);
}

/**
 * Las fichas que casan con lo que se está escribiendo.
 *
 * El teléfono se compara por dígitos: quien escribe "6465" tiene que encontrar
 * a la persona guardada como "(646) 555-1234", y con la cadena tal cual no la
 * encontraría nunca — los paréntesis y el espacio no están en lo que teclea.
 */
export function buscarFichas(fichas: FichaRapida[], q: string, max = 5): FichaRapida[] {
  const texto = q.trim().toLowerCase();
  if (texto.length < 2) return [];
  const digitos = phoneDigits(texto);

  return fichas
    .filter((f) => {
      if (f.name.toLowerCase().includes(texto)) return true;
      if (f.email.toLowerCase().includes(texto)) return true;
      if (digitos.length >= 2 && phoneDigits(f.phone).includes(digitos)) return true;
      return false;
    })
    .slice(0, max);
}

/** Cómo se resume una dirección en una línea, para la lista de sugerencias. */
export function direccionCorta(a: DeliveryAddress | null): string {
  if (!a) return "";
  const calle = limpio(a.line1);
  const ciudad = limpio(a.city);
  if (!calle) return ciudad;
  return ciudad ? `${calle}, ${ciudad}` : calle;
}
