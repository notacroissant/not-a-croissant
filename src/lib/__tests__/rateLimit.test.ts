import { describe, expect, it, vi } from "vitest";

// rateLimit.ts trae el Admin SDK; clientIp() no lo toca, pero el import sí.
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => ({}) }));

import { clientIp, bloqueDeIp } from "../rateLimit";

const req = (headers: Record<string, string>) => new Request("https://x.test/", { headers });

describe("clientIp", () => {
  it("prefiere las cabeceras que escribe el proxy", () => {
    expect(clientIp(req({ "x-vercel-forwarded-for": "9.9.9.9", "x-forwarded-for": "1.1.1.1" }))).toBe("9.9.9.9");
    expect(clientIp(req({ "x-real-ip": "9.9.9.9", "x-forwarded-for": "1.1.1.1" }))).toBe("9.9.9.9");
  });

  it("no usa el primer elemento de x-forwarded-for, que lo elige quien llama", () => {
    // Este era el agujero: mandando una IP distinta cada vez, todos los límites
    // por IP (cupones, newsletter, pre-pedidos, invitaciones) eran infinitos.
    const ip = clientIp(req({ "x-forwarded-for": "1.2.3.4, 203.0.113.7" }));
    expect(ip).not.toBe("1.2.3.4");
    expect(ip).toBe("203.0.113.7");
  });

  it("aguanta espacios y elementos vacíos", () => {
    expect(clientIp(req({ "x-forwarded-for": " 1.2.3.4 ,  , 203.0.113.7 " }))).toBe("203.0.113.7");
  });

  it("da una clave estable cuando no hay ninguna cabecera", () => {
    expect(clientIp(req({}))).toBe("unknown");
  });
});

describe("la IP que se usa como clave", () => {
  it("una IPv4 es una máquina: se usa tal cual", () => {
    expect(bloqueDeIp("203.0.113.7")).toBe("203.0.113.7");
  });

  it("una IPv6 se agrupa por /64", () => {
    // A un servidor le dan un /64 entero —18 trillones de direcciones— y
    // `curl --interface` usa una distinta en cada petición: limitando por IP
    // exacta, ninguna llegaba nunca al tope.
    const a = bloqueDeIp("2001:db8:1234:5678:aaaa:bbbb:cccc:dddd");
    const b = bloqueDeIp("2001:db8:1234:5678:1111:2222:3333:4444");
    expect(a).toBe(b);
  });

  it("dos bloques distintos siguen siendo distintos", () => {
    expect(bloqueDeIp("2001:db8:1234:5678::1")).not.toBe(bloqueDeIp("2001:db8:1234:9999::1"));
  });
});
