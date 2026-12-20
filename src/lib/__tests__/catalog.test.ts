import { describe, it, expect } from "vitest";
import {
  CATALOG,
  CATALOG_BY_ID,
  customerSteps,
  nextStatus,
  progressPercent,
  statusActionLabel,
  statusNote,
  lineTotalCents,
  halfDozenRuleOk,
  halfNeedsMix,
  storefrontHalfOk,
  halfHintKey,
  priceLabel,
  minQtyOf,
  smallestStep,
  soloHalfOk,
  snapQty,
  snapQtyAdmin,
  stepDown,
  belowMinimum,
  completionOptions,
  cartDozens,
  MIN_LEAD_HOURS,
} from "../catalog";

describe("catalog data", () => {
  it("has the canonical products with positive prices", () => {
    expect(CATALOG).toHaveLength(5);
    for (const p of CATALOG) {
      expect(p.priceCents).toBeGreaterThan(0);
      expect(["dozen", "unit"]).toContain(p.unit);
    }
    expect(Object.keys(CATALOG_BY_ID).sort()).toEqual(["cf", "cp", "cz", "dl", "jq"]);
  });

  it("requires 24h lead time", () => {
    expect(MIN_LEAD_HOURS).toBe(24);
  });
});

describe("nextStatus", () => {
  it("advances delivery orders through all five states", () => {
    expect(nextStatus(0, "delivery")).toBe(1);
    expect(nextStatus(1, "delivery")).toBe(2);
    expect(nextStatus(2, "delivery")).toBe(3);
    expect(nextStatus(3, "delivery")).toBe(4);
    expect(nextStatus(4, "delivery")).toBeNull();
  });

  it("skips 'out for delivery' (3) for pickup orders", () => {
    expect(nextStatus(2, "pickup")).toBe(4); // ready → picked up
    expect(nextStatus(4, "pickup")).toBeNull();
  });
});

describe("customerSteps", () => {
  it("gives 5 steps for delivery and 4 for pickup", () => {
    expect(customerSteps("delivery")).toHaveLength(5);
    expect(customerSteps("pickup")).toHaveLength(4);
  });
});

describe("progressPercent", () => {
  it("is 100% once delivered", () => {
    expect(progressPercent(4, "delivery")).toBe(100);
    expect(progressPercent(4, "pickup")).toBe(100);
  });

  it("never falls below the 6% floor at the first step", () => {
    expect(progressPercent(0, "delivery")).toBeGreaterThanOrEqual(6);
  });
});

describe("labels", () => {
  it("uses the right action label per status/fulfillment", () => {
    expect(statusActionLabel(2, "delivery")).toContain("reparto");
    expect(statusActionLabel(2, "pickup")).toContain("retirado");
    expect(statusActionLabel(4, "pickup")).toBe("");
  });

  it("varies the 'ready' note by fulfillment", () => {
    expect(statusNote(2, "delivery")).not.toBe(statusNote(2, "pickup"));
  });

  it("only claims 'Pago confirmado' at status 0 when actually paid", () => {
    const paid = statusNote(0, "delivery", true);
    const unpaid = statusNote(0, "delivery", false);
    expect(paid).toContain("Pago confirmado");
    expect(unpaid).not.toContain("Pago confirmado");
    expect(paid).not.toBe(unpaid);
    // Default (no flag) must not claim payment either.
    expect(statusNote(0, "pickup")).not.toContain("Pago confirmado");
  });
});

describe("lineTotalCents", () => {
  const rellena = CATALOG_BY_ID["dl"]; // $4/u · $42 dozen
  it("charges unit price below a dozen", () => {
    expect(lineTotalCents(rellena, 5)).toBe(5 * rellena.priceCents);
  });
  it("applies the dozen price for full dozens + remainder at unit price", () => {
    const dz = rellena.dozenPriceCents!;
    expect(lineTotalCents(rellena, 12)).toBe(dz);
    expect(lineTotalCents(rellena, 14)).toBe(dz + 2 * rellena.priceCents);
    expect(lineTotalCents(rellena, 24)).toBe(2 * dz);
  });
  it("ignores dozen pricing on dozen-unit products", () => {
    const clasica = CATALOG_BY_ID["cf"];
    expect(lineTotalCents(clasica, 2)).toBe(2 * clasica.priceCents);
  });
});


describe("lineTotalCents · media docena", () => {
  const cf = CATALOG_BY_ID["cf"]; // $25 la docena, $14 la media
  it("cobra el precio propio de la media (no la mitad)", () => {
    expect(lineTotalCents(cf, 0.5)).toBe(cf.halfDozenPriceCents!);
  });
  it("suma docenas enteras + la media", () => {
    expect(lineTotalCents(cf, 1)).toBe(cf.priceCents);
    expect(lineTotalCents(cf, 1.5)).toBe(cf.priceCents + cf.halfDozenPriceCents!);
    expect(lineTotalCents(cf, 2.5)).toBe(2 * cf.priceCents + cf.halfDozenPriceCents!);
  });
  it("sin precio de media configurado, cae a la mitad de la docena", () => {
    const sinMedia = { ...cf, halfDozenPriceCents: null };
    expect(lineTotalCents(sinMedia, 0.5)).toBe(Math.round(cf.priceCents / 2));
  });
  it("cantidad 0 o negativa no cobra nada", () => {
    expect(lineTotalCents(cf, 0)).toBe(0);
    expect(lineTotalCents(cf, -1)).toBe(0);
  });
});

describe("halfDozenRuleOk", () => {
  const dozen = { dozenFactor: 1 };      // clásicas
  const unit = { dozenFactor: 1 / 12 };  // rellenas
  it("deja pasar pedidos sin medias", () => {
    expect(halfDozenRuleOk([{ qty: 1, ...dozen }])).toBe(true);
    expect(halfDozenRuleOk([{ qty: 3, ...unit }])).toBe(true); // 3 rellenas sueltas siguen valiendo
  });
  it("media + media completa la docena", () => {
    expect(halfDozenRuleOk([{ qty: 0.5, ...dozen }, { qty: 6, ...unit }])).toBe(true);
  });
  it("rechaza la media sola", () => {
    expect(halfDozenRuleOk([{ qty: 0.5, ...dozen }])).toBe(false);
  });
  it("rechaza media + 3 rellenas (no llega a 12)", () => {
    expect(halfDozenRuleOk([{ qty: 0.5, ...dozen }, { qty: 3, ...unit }])).toBe(false);
  });
  it("media de clásicas + media de clásicas también suma docena", () => {
    expect(halfDozenRuleOk([{ qty: 0.5, ...dozen }, { qty: 0.5, ...dozen }])).toBe(true);
  });
});

describe("cartDozens", () => {
  it("mezcla docenas y unidades en la misma cuenta", () => {
    expect(cartDozens([{ qty: 0.5, dozenFactor: 1 }, { qty: 6, dozenFactor: 1 / 12 }])).toBeCloseTo(1);
  });
  it("ignora las líneas vacías", () => {
    expect(cartDozens([{ qty: 0, dozenFactor: 1 }])).toBe(0);
  });
});

describe("completionOptions", () => {
  const products = CATALOG;
  it("no sugiere nada cuando el pedido ya está bien", () => {
    expect(completionOptions(products, { cf: 1 })).toEqual([]);
    expect(completionOptions(products, { cf: 0.5, dl: 6 })).toEqual([]);
  });
  it("con media sola, ofrece completar y cada opción deja el pedido válido", () => {
    const opts = completionOptions(products, { cf: 0.5 });
    expect(opts.length).toBeGreaterThan(0);
    for (const o of opts) {
      const next = { cf: 0.5, [o.productId]: (o.productId === "cf" ? 0.5 : 0) + o.addQty };
      const lines = products.map((p) => ({ qty: next[p.id] || 0, dozenFactor: p.dozenFactor }));
      expect(halfDozenRuleOk(lines)).toBe(true);
    }
  });
  it("pide exactamente lo que falta: media + 3 rellenas necesita 3 rellenas más", () => {
    const opts = completionOptions(products, { cf: 0.5, dl: 3 });
    const dl = opts.find((o) => o.productId === "dl");
    expect(dl?.addQty).toBe(3);
    expect(dl?.addCents).toBe(3 * CATALOG_BY_ID["dl"].priceCents);
  });
  it("ordena de más barato a más caro", () => {
    const opts = completionOptions(products, { cf: 0.5 });
    expect(opts.map((o) => o.addCents)).toEqual([...opts.map((o) => o.addCents)].sort((a, b) => a - b));
  });
  it("no sugiere más de lo que hay en stock", () => {
    const sinStock = products.map((p) => (p.id === "dl" ? { ...p, stock: 2 } : p));
    expect(completionOptions(sinStock, { cf: 0.5 }).some((o) => o.productId === "dl")).toBe(false);
  });
});

describe("priceLabel", () => {
  it("warns only for selectable halves that require a mixed order", () => {
    const classic = CATALOG_BY_ID.cf;
    expect(halfNeedsMix({ ...classic, minQty: undefined })).toBe(false);
    expect(halfNeedsMix({ ...classic, id: "other", minQty: undefined })).toBe(true);
    for (const p of [CATALOG_BY_ID.cf, CATALOG_BY_ID.cz]) {
      expect(storefrontHalfOk(p)).toBe(true);
      expect(halfHintKey(p)).toBe("shop.pickupHalfHint");
      expect(storefrontHalfOk({ ...p, minQty: 1 })).toBe(false);
      expect(storefrontHalfOk({ ...p, halfDozenPriceCents: null })).toBe(false);
    }
    expect(priceLabel(CATALOG_BY_ID.cp)).toBe("3 por $14.25 · $50 / docena");
    expect(priceLabel({ ...CATALOG_BY_ID.cp, minQty: 4 }, "en")).toBe("4 for $19 · $50 / dozen");
    expect(halfNeedsMix({ ...classic, minQty: 0.5 })).toBe(false);
    expect(halfNeedsMix({ ...classic, minQty: 1 })).toBe(false);
    expect(halfNeedsMix(CATALOG_BY_ID.dl)).toBe(false);
  });
  it("arma el precio de una docena desde los numeros, con su media", () => {
    expect(priceLabel(CATALOG_BY_ID["cf"])).toBe("$30 / docena · ½ docena $15");
  });
  it("los productos por unidad muestran las dos formas", () => {
    expect(priceLabel(CATALOG_BY_ID["dl"])).toBe("$4.75 / unidad · $50 / docena");
  });
  it("traduce al ingles", () => {
    expect(priceLabel(CATALOG_BY_ID["dl"], "en")).toBe("$4.75 / each · $50 / dozen");
  });
  it("si el dueño escribio un texto propio, gana el suyo", () => {
    expect(priceLabel({ ...CATALOG_BY_ID["cf"], sub: "2x1 los martes" })).toBe("2x1 los martes");
  });
  it("un producto sin precio de media no lo inventa", () => {
    expect(priceLabel({ ...CATALOG_BY_ID["cf"], halfDozenPriceCents: null })).toBe("$30 / docena");
  });
});

describe("minimo por producto", () => {
  const cp = CATALOG_BY_ID["cp"]; // crema pastelera, minimo 3
  const dl = CATALOG_BY_ID["dl"]; // sin minimo

  it("la crema pastelera va de a 3", () => {
    expect(minQtyOf(cp)).toBe(3);
    expect(minQtyOf(dl)).toBe(1);
  });

  it("sumar desde cero salta al minimo en vez de quedar en 1", () => {
    expect(snapQty(cp, 1)).toBe(3);
    expect(snapQty(cp, 2)).toBe(3);
    expect(snapQty(cp, 4)).toBe(4);
  });

  it("restar desde el minimo vacia la linea (el boton no se traba)", () => {
    expect(stepDown(cp, 3, 1)).toBe(0);
    expect(stepDown(cp, 4, 1)).toBe(3);
    expect(stepDown(dl, 2, 1)).toBe(1);
  });

  it("detecta el carrito que no llega al minimo", () => {
    expect(belowMinimum(CATALOG, { cp: 2 }).map((p) => p.id)).toEqual(["cp"]);
    expect(belowMinimum(CATALOG, { cp: 3 })).toEqual([]);
    expect(belowMinimum(CATALOG, { dl: 1 })).toEqual([]);
  });

  it("completar la docena nunca sugiere por debajo del minimo", () => {
    // ½ de clasicas: faltan 6 unidades, pero de crema pastelera no puede
    // ofrecer menos de 3 — y de hecho necesita 6, que ya lo supera.
    for (const o of completionOptions(CATALOG, { cf: 0.5 })) {
      const p = CATALOG.find((x) => x.id === o.productId)!;
      // Solo aplica a los que tienen minimo: media docena es valida en los otros.
      if (minQtyOf(p) > 1) expect(o.addQty).toBeGreaterThanOrEqual(minQtyOf(p));
    }
    // Con 2 ya en el carrito y faltando poco, la sugerencia lo lleva al minimo.
    const opts = completionOptions(CATALOG, { cf: 0.5, cp: 2, dl: 3 });
    const cpOpt = opts.find((o) => o.productId === "cp");
    if (cpOpt) expect(2 + cpOpt.addQty).toBeGreaterThanOrEqual(3);
  });
});

describe("pedido manual: el minimo es del cliente, no del mostrador", () => {
  const cf = CATALOG_BY_ID["cf"]; // por docena, con precio de ½
  const cp = CATALOG_BY_ID["cp"]; // por unidad, minimo 3

  // El dueño puso minimo 5 en un producto y el "+" del pedido manual arrancaba
  // en 5 docenas de un toque, sin poder bajar: 4 volvia a subir a 5 y el
  // producto no salia mas del pedido. La ficha del producto ya prometia lo
  // contrario ("desde Pedido manual tu cargas lo que quieras igual").
  it("el escalon arranca en el minimo vendible, no en el minimo del producto", () => {
    const cincoDocenas = { ...cf, minQty: 5 };
    expect(snapQty(cincoDocenas, 0.5)).toBe(5); // la tienda si lo sube
    expect(snapQtyAdmin(cincoDocenas, 0.5)).toBe(0.5); // el mostrador no
    expect(snapQtyAdmin(cincoDocenas, 1)).toBe(1);
  });

  it("restar baja de a un escalon hasta vaciar la linea", () => {
    const cincoDocenas = { ...cf, minQty: 5 };
    expect(snapQtyAdmin(cincoDocenas, 5 - 0.5)).toBe(4.5);
    expect(snapQtyAdmin(cincoDocenas, 0.5 - 0.5)).toBe(0);
    expect(snapQtyAdmin(cp, 1 - 1)).toBe(0);
  });

  it("sigue respetando el escalon: sin precio de ½ no hay medias", () => {
    const soloEnteras = { ...cf, halfDozenPriceCents: null, minQty: 5 };
    expect(snapQtyAdmin(soloEnteras, 1.5)).toBe(1);
    expect(snapQtyAdmin(soloEnteras, 0.5)).toBe(0);
    expect(snapQtyAdmin(cp, 2)).toBe(2); // por unidad, entero, por debajo del minimo 3
  });

  it("no inventa cantidades con basura", () => {
    expect(snapQtyAdmin(cf, Number.NaN)).toBe(0);
    expect(snapQtyAdmin(cf, -3)).toBe(0);
  });
});

describe("minimo de media docena", () => {
  const cf = CATALOG_BY_ID["cf"]; // clasicas, con precio de ½ docena

  // Regresion: al agregar el campo "Minimo" el piso por defecto quedo en 1
  // docena, asi que snapQty redondeaba el ½ para arriba y la media docena
  // dejaba de existir en la tienda aunque el boton siguiera ahi.
  it("sin minimo cargado, la media docena sigue siendo elegible", () => {
    expect(minQtyOf(cf)).toBe(0.5);
    expect(snapQty(cf, 0.5)).toBe(0.5);
    expect(smallestStep(cf)).toBe(0.5);
  });

  it("un producto por docena sin precio de ½ no baja de la docena entera", () => {
    const soloEnteras = { ...cf, halfDozenPriceCents: null };
    expect(smallestStep(soloEnteras)).toBe(1);
    expect(minQtyOf(soloEnteras)).toBe(1);
    expect(snapQty(soloEnteras, 1.5)).toBe(1); // la media no existe: se descarta
    expect(snapQty(soloEnteras, 0.5)).toBe(0);
  });

  it("minimo ½ habilita vender una media sola", () => {
    const mediaSuelta = { ...cf, minQty: 0.5 };
    expect(soloHalfOk(mediaSuelta)).toBe(true);
    expect(minQtyOf(mediaSuelta)).toBe(0.5);
    expect(snapQty(mediaSuelta, 0.5)).toBe(0.5);
    expect(halfDozenRuleOk([{ qty: 0.5, dozenFactor: 1, soloOk: true }])).toBe(true);
    expect(belowMinimum([mediaSuelta], { cf: 0.5 })).toEqual([]);
  });

  it("sin ese minimo, la media sola sigue teniendo que completar la docena", () => {
    expect(soloHalfOk(cf)).toBe(false);
    expect(halfDozenRuleOk([{ qty: 0.5, dozenFactor: 1, soloOk: false }])).toBe(false);
  });

  it("minimo 1 saca la media docena de la tienda", () => {
    const soloEnteras = { ...cf, minQty: 1 };
    expect(soloHalfOk(soloEnteras)).toBe(false);
    expect(minQtyOf(soloEnteras)).toBe(1);
    expect(snapQty(soloEnteras, 0.5)).toBe(1);
    expect(belowMinimum([soloEnteras], { cf: 0.5 }).map((p) => p.id)).toEqual(["cf"]);
  });

  it("minimo 2 pide dos docenas y respeta el paso de ½", () => {
    const dosDocenas = { ...cf, minQty: 2 };
    expect(minQtyOf(dosDocenas)).toBe(2);
    expect(snapQty(dosDocenas, 0.5)).toBe(2);
    expect(snapQty(dosDocenas, 2.5)).toBe(2.5);
    expect(stepDown(dosDocenas, 2, 0.5)).toBe(0);
  });

  it("la media habilitada se puede combinar sin tener que llegar a la docena", () => {
    // ½ de clasicas (habilitada sola) + 3 rellenas = 9 unidades. Antes esto se
    // rechazaba por no llegar a 12; ahora las dos partes son validas por si solas.
    expect(
      halfDozenRuleOk([
        { qty: 0.5, dozenFactor: 1, soloOk: true },
        { qty: 3, dozenFactor: 1 / 12 },
      ])
    ).toBe(true);
  });

  it("la habilitacion es por producto, no por carrito", () => {
    // La media de cf puede ir sola, pero la de cz no: sumadas llegan a la docena
    // y pasan; la de cz sola contra 3 rellenas sigue sin alcanzar.
    expect(
      halfDozenRuleOk([
        { qty: 0.5, dozenFactor: 1, soloOk: true },
        { qty: 0.5, dozenFactor: 1, soloOk: false },
      ])
    ).toBe(true);
    expect(
      halfDozenRuleOk([
        { qty: 0.5, dozenFactor: 1, soloOk: false },
        { qty: 3, dozenFactor: 1 / 12 },
      ])
    ).toBe(false);
  });
});
