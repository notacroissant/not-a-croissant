import { describe, expect, it } from "vitest";
import { resolverDireccion, sirveParaRepartir, type ResultadoGoogle } from "../direccion";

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
