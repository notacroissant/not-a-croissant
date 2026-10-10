"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import AppHeader from "@/components/ui/AppHeader";
import TabBar from "@/components/portal/TabBar";
import InstalarApp from "@/components/portal/InstalarApp";
import { isRouteWithin, loginUrl } from "@/lib/nav";
import "./workspace.css";
import "./storefront.css";

// Screens where the CUSTOMER tab bar is hidden. The admin panel is on the list
// because it carries its own bottom bar — two of them would be one too many.
const NO_TABS = ["/app/order", "/app/checkout", "/app/confirm", "/app/pay", "/app/admin", "/app/obrador"];

/**
 * Las pantallas que se pueden ver SIN cuenta. Hoy, la tienda.
 *
 * Antes todo /app pedía cuenta, así que tocar "Ordenar online" en la portada
 * llevaba derecho a una pantalla de login: a alguien que sólo quería ver qué
 * venden y a cuánto se le pedía el correo antes de enseñarle nada. Se mira
 * primero y se entra al pagar, que es cuando hace falta saber quién eres —
 * para mandarte el pedido y avisarte cuando esté.
 *
 * El resto sigue cerrado: los pedidos, la cuenta, el pago y el panel.
 */
const PUBLICAS = ["/app", "/app/checkout", "/app/order"];

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  const esPublica = PUBLICAS.includes(pathname.replace(/\/+$/, "") || "/app");

  /**
   * La tienda no espera para siempre a saber si hay sesión.
   *
   * Comprobar la sesión necesita a Firebase, y Firebase necesita red. Si tarda
   * —o no contesta— la pantalla se quedaba con la ruedita girando, y en una
   * pantalla que ahora es PÚBLICA eso es la tienda entera escondida detrás de
   * una comprobación que al visitante no le importa: viene a ver el pan. A los
   * dos segundos y medio se pinta igual; si luego resulta que había sesión, lo
   * único que cambia es la barra de abajo.
   */
  const [seCansoDeEsperar, setSeCansoDeEsperar] = useState(false);
  useEffect(() => {
    if (!esPublica || !loading) return;
    const t = setTimeout(() => setSeCansoDeEsperar(true), 2500);
    return () => clearTimeout(t);
  }, [esPublica, loading]);

  useEffect(() => {
    if (!loading && !user && !esPublica) {
      router.replace(loginUrl(pathname, window.location.search, window.location.hash));
    }
  }, [loading, user, router, pathname, esPublica]);

  const storefront = !["/app/admin", "/app/obrador", "/app/driver", "/app/ayuda"].some(p => pathname.startsWith(p));
  const showTabs = !NO_TABS.some((p) => isRouteWithin(pathname, p));
  // La tienda se pinta aunque no haya sesión; lo demás espera a saber quién es.
  const puedePintar = esPublica ? !loading || seCansoDeEsperar : !loading && !!user;

  return (
    <div className={`portal-shell${pathname.startsWith("/app/obrador") ? " portal-kitchen" : pathname.startsWith("/app/admin") ? " portal-admin" : storefront ? ` portal-storefront${pathname.replace(/\/+$/, "") === "/app" ? " portal-storefront-catalog" : ""}` : ""}`}>
      <div className="portal-frame">
        {!puedePintar ? (
          <div style={{ flex: 1, display: "grid", placeItems: "center" }}>
            <div className="spinner" />
          </div>
        ) : (
          <>
            {storefront && pathname.replace(/\/+$/, "") !== "/app" && <AppHeader tone="brand" center={showTabs ? <TabBar placement="header" /> : undefined} />}
            <div className="portal-content">{children}</div>
            {/* Entre el contenido y la barra: así el aviso de instalar nunca
                tapa el botón de pedir. Aparece solo donde hay barra — en el
                checkout y en el pago no se interrumpe a quien está pagando. */}
            {showTabs && <InstalarApp />}
            {showTabs && <TabBar />}
          </>
        )}
      </div>
    </div>
  );
}
