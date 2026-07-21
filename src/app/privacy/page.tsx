import type { Metadata } from "next";
import LegalPage, { LH, LP } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Política de privacidad · Not a Croissant",
  description: "Cómo Not a Croissant recopila, usa y protege tus datos.",
};

export default function PrivacyPage() {
  return (
    <LegalPage title="Política de privacidad" updated="21 de julio de 2026">
      <LP>
        En Not a Croissant cuidamos tus datos. Esta política explica qué información recopilamos, para
        qué la usamos, con quién la compartimos y qué derechos tenés.
      </LP>

      <LH>Qué datos recopilamos</LH>
      <LP>
        <strong>De tu cuenta:</strong> nombre, email y (si iniciás sesión con Google o Apple) el
        identificador que ese proveedor nos comparte.
        <br />
        <strong>De tus pedidos:</strong> productos, cantidades, fecha preferida, notas, número de pedido
        y estado.
        <br />
        <strong>De entrega:</strong> si elegís delivery, tu dirección, teléfono y, opcionalmente, las
        coordenadas para ubicar el punto de entrega.
        <br />
        <strong>De pago:</strong> el método elegido y, en el caso de Zelle, la foto del comprobante que
        subís. Los datos de tu tarjeta los procesa Stripe directamente; nosotros no los vemos ni los
        guardamos.
      </LP>

      <LH>Para qué usamos tus datos</LH>
      <LP>
        Usamos tu información para procesar y coordinar tus pedidos, confirmar fechas, gestionar pagos,
        comunicarnos con vos (email y, si lo activás, notificaciones push), mejorar el servicio y cumplir
        obligaciones legales. Si te suscribís a nuestro newsletter, usamos tu email para enviarte
        novedades; podés darte de baja cuando quieras.
      </LP>

      <LH>Con quién compartimos datos</LH>
      <LP>
        No vendemos tus datos. Los compartimos únicamente con los proveedores que hacen funcionar el
        servicio:
      </LP>
      <LP>
        <strong>Firebase (Google):</strong> autenticación, base de datos, almacenamiento de archivos y
        notificaciones push.
        <br />
        <strong>Stripe:</strong> procesamiento de pagos con tarjeta.
        <br />
        <strong>Resend:</strong> envío de emails transaccionales.
        <br />
        <strong>Vercel:</strong> alojamiento del sitio.
      </LP>
      <LP>
        Cada uno trata los datos según sus propias políticas y solo en la medida necesaria para prestar
        su servicio.
      </LP>

      <LH>Cuánto tiempo los guardamos</LH>
      <LP>
        Conservamos los datos de tu cuenta y tus pedidos mientras tu cuenta esté activa y durante el
        tiempo necesario para cumplir obligaciones legales y contables. Los comprobantes de Zelle se
        guardan como respaldo del pago. Podés pedir la eliminación de tu cuenta y tus datos (ver más
        abajo).
      </LP>

      <LH>Seguridad</LH>
      <LP>
        Aplicamos medidas razonables para proteger tu información: acceso restringido, reglas de
        seguridad en la base de datos y el almacenamiento, y procesamiento de pagos con tarjeta a través
        de Stripe. Ningún sistema es 100% infalible, pero trabajamos para minimizar los riesgos.
      </LP>

      <LH>Tus derechos</LH>
      <LP>
        Podés pedirnos acceder, corregir o eliminar tus datos, así como oponerte a ciertos usos o darte
        de baja de las comunicaciones. Para ejercerlos, escribinos y verificaremos tu identidad antes de
        actuar.
      </LP>

      <LH>Menores</LH>
      <LP>
        El servicio está dirigido a personas mayores de edad. No recopilamos deliberadamente datos de
        menores.
      </LP>

      <LH>Contacto</LH>
      <LP>
        Para consultas sobre privacidad escribinos por Instagram{" "}
        <a href="https://instagram.com/notacroissantnyc" style={{ color: "var(--terracotta)", fontWeight: 700 }}>
          @notacroissantnyc
        </a>{" "}
        o a{" "}
        <a href="mailto:hola@notacroissant.com" style={{ color: "var(--terracotta)", fontWeight: 700 }}>
          hola@notacroissant.com
        </a>
        .
      </LP>
    </LegalPage>
  );
}
