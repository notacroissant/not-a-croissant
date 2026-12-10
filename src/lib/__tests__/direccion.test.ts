import { describe, expect, it } from "vitest";
import { resolverDireccion, sirveParaRepartir, type ResultadoGoogle } from "../direccion";
import { deliveryAreaIssue } from "../deliveryArea";

/** Una respuesta de Google como las de verdad, con lo que se le pida cambiado. */
function google(cambios: Partial<ResultadoGoogle> = {}, comps?: ResultadoGoogle["address_components"]): ResultadoGoogle {
  return {
    formatted_address: "123 Grand St, Brooklyn, NY 11211, USA",
    geometry: { location: { lat: 40.7143, lng: -73.9613 }, location_type: "ROOFTOP" },
    address_components: comps ?? [
      { long_name: "123", short_name: "123", types: ["street_number"] },
      { long_name: "Grand Street", short_name: "Grand St", types: ["route"] },
      { long_name: "Brooklyn", short_name: "Brooklyn", types: ["sublocality"] },
      { long_name: "Kings County", short_name: "Kings County", types: ["administrative_area_level_2"] },
      { long_name: "New York", short_name: "NY", types: ["administrative_area_level_1"] },
      { long_name: "11211", short_name: "11211", types: ["postal_code"] },
    ],
    ...cambios,
  };
}

describe("una dirección exacta", () => {
  it("se arma con el número, la calle, la ciudad y el código postal", () => {
    const d = resolverDireccion(google());
    expect(d.precision).toBe("exacta");
    expect(d.line1).toBe("123 Grand Street");
    expect(d.city).toBe("Brooklyn");
    expect(d.state).toBe("NY");
    expect(d.borough).toBe("Brooklyn");
    expect(d.county).toBe("Kings County");
    expect(d.zip).toBe("11211");
    expect(d.lat).toBeCloseTo(40.7143);
    expect(d.problema).toBe("");
    expect(sirveParaRepartir(d)).toBe(true);
  });

  it("un número interpolado también sirve: cae en el tramo correcto de la cuadra", () => {
    const d = resolverDireccion(google({ geometry: { location: { lat: 40.7, lng: -73.9 }, location_type: "RANGE_INTERPOLATED" } }));
    expect(d.precision).toBe("exacta");
  });
  it("keeps locality, borough and county separate even when locality is New York", () => {
    const components = google().address_components!;
    const d = resolverDireccion(google({}, components.filter(c => !c.types?.includes("sublocality")).concat([
      { long_name: "New York", types: ["locality"] },
      { long_name: "Brooklyn", types: ["sublocality_level_1"] },
    ])));
    expect(d).toMatchObject({ city: "New York", borough: "Brooklyn", county: "Kings County" });
  });
});

describe("centro de un edificio con dirección completa", () => {
  // Public building and the metadata observed from Google. The coordinate pair
  // is a synthetic fixture; no apartment or customer data is needed here.
  function edificio(changes: Partial<ResultadoGoogle> = {}): ResultadoGoogle {
    return {
      formatted_address: "100 Barclay St, New York, NY 10007, USA",
      types: ["premise", "street_address"],
      partial_match: false,
      geometry: { location: { lat: 40.71, lng: -74.01 }, location_type: "GEOMETRIC_CENTER" },
      address_components: [
        { long_name: "100", types: ["street_number"] },
        { long_name: "Barclay Street", types: ["route"] },
        { long_name: "New York", types: ["locality"] },
        { long_name: "Manhattan", types: ["sublocality_level_1", "sublocality"] },
        { long_name: "New York County", types: ["administrative_area_level_2"] },
        { long_name: "New York", short_name: "NY", types: ["administrative_area_level_1"] },
        { long_name: "10007", types: ["postal_code"] },
      ],
      ...changes,
    };
  }

  it("accepts the observed 100 Barclay building shape without changing Manhattan coverage", () => {
    const address = resolverDireccion(edificio());
    expect(address).toMatchObject({ precision: "exacta", line1: "100 Barclay Street", city: "New York",
      state: "NY", zip: "10007", borough: "Manhattan", county: "New York County", problema: "" });
    expect(sirveParaRepartir(address)).toBe(true);
    expect(deliveryAreaIssue(address)).toBeNull();
  });

  it.each(["premise", "subpremise"])("accepts a complete %s without an additional street_address tag", type => {
    expect(resolverDireccion(edificio({ types: [type] })).precision).toBe("exacta");
  });

  it.each(["route", "locality", "postal_code", "street_address", "establishment", "point_of_interest"])("still rejects a %s center even with address-like components", type => {
    expect(resolverDireccion(edificio({ types: [type] })).precision).toBe("aproximada");
  });

  it("does not accept an untyped center or an approximate building", () => {
    expect(resolverDireccion(edificio({ types: undefined })).precision).toBe("aproximada");
    expect(resolverDireccion(edificio({ geometry: { location: { lat: 40.71, lng: -74.01 }, location_type: "APPROXIMATE" } })).precision).toBe("aproximada");
  });

  it("does not bypass a partial match for a building", () => {
    const address = resolverDireccion(edificio({ partial_match: true }));
    expect(address.precision).toBe("aproximada");
    expect(address.problema).toMatch(/parecida/);
  });

  it.each(["street_number", "route", "postal_code", "administrative_area_level_1"])("requires the building's %s component", missing => {
    const address_components = edificio().address_components!.filter(component => !component.types?.includes(missing));
    expect(resolverDireccion(edificio({ address_components })).precision).toBe("aproximada");
  });

  it("requires a city or borough component as well as the county", () => {
    const address_components = edificio().address_components!.filter(component =>
      !component.types?.some(type => ["locality", "sublocality_level_1", "sublocality", "postal_town"].includes(type)));
    expect(resolverDireccion(edificio({ address_components })).precision).toBe("aproximada");
  });

  it("does not turn building precision into geographic authorization", () => {
    const address = resolverDireccion(edificio());
    expect(deliveryAreaIssue({ ...address, borough: "Queens", county: "Queens County" })).toBe("DELIVERY_OUTSIDE_AREA");
    expect(deliveryAreaIssue({ ...address, state: "NJ" })).toBe("DELIVERY_OUTSIDE_NY");
  });
});

describe("lo que NO sirve para salir a repartir", () => {
  it("sin resultado, no se ha encontrado", () => {
    expect(resolverDireccion(null).precision).toBe("no-encontrada");
    expect(resolverDireccion(undefined).problema).toMatch(/no encuentra/i);
  });

  it("sin número de calle sólo se sabe la cuadra, y lo dice así", () => {
    const d = resolverDireccion(
      google({}, [
        { long_name: "Grand Street", short_name: "Grand St", types: ["route"] },
        { long_name: "Brooklyn", short_name: "Brooklyn", types: ["sublocality"] },
        { long_name: "11211", short_name: "11211", types: ["postal_code"] },
      ])
    );
    expect(d.precision).toBe("aproximada");
    expect(d.problema).toMatch(/número/i);
    expect(sirveParaRepartir(d)).toBe(false);
  });

  it("el centro de una calle no es un portal", () => {
    const d = resolverDireccion(google({ geometry: { location: { lat: 40.7, lng: -73.9 }, location_type: "GEOMETRIC_CENTER" } }));
    expect(d.precision).toBe("aproximada");
  });

  it("el centro de un barrio, tampoco", () => {
    const d = resolverDireccion(google({ geometry: { location: { lat: 40.7, lng: -73.9 }, location_type: "APPROXIMATE" } }));
    expect(d.precision).toBe("aproximada");
  });

  it("una coincidencia parcial se avisa aunque Google la ubique en un portal", () => {
    const d = resolverDireccion(google({ partial_match: true }));
    expect(d.precision).toBe("aproximada");
    expect(d.problema).toMatch(/parecida/i);
  });

  it("sin código postal no vale", () => {
    const d = resolverDireccion(
      google({}, [
        { long_name: "123", short_name: "123", types: ["street_number"] },
        { long_name: "Grand Street", short_name: "Grand St", types: ["route"] },
        { long_name: "Brooklyn", short_name: "Brooklyn", types: ["sublocality"] },
      ])
    );
    expect(d.precision).toBe("aproximada");
    expect(d.problema).toMatch(/código postal/i);
  });

  it("el punto 0,0 del Atlántico no es una dirección", () => {
    const d = resolverDireccion(google({ geometry: { location: { lat: 0, lng: 0 }, location_type: "ROOFTOP" } }));
    expect(d.precision).toBe("no-encontrada");
  });

  it("coordenadas fuera del mundo tampoco", () => {
    expect(resolverDireccion(google({ geometry: { location: { lat: 999, lng: 0 } } })).precision).toBe("no-encontrada");
  });
});

describe("qué problema se cuenta cuando hay varios", () => {
  it("se dice el más concreto: falta el número, no «es poco precisa»", () => {
    const d = resolverDireccion(
      google({ partial_match: true, geometry: { location: { lat: 40.7, lng: -73.9 }, location_type: "APPROXIMATE" } }, [
        { long_name: "Grand Street", short_name: "Grand St", types: ["route"] },
        { long_name: "11211", short_name: "11211", types: ["postal_code"] },
      ])
    );
    expect(d.problema).toMatch(/número/i);
  });
});
