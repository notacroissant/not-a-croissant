import type { Metadata } from "next";
import LegalPage, { LH, LP } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Términos y condiciones · Not a Croissant",
  description: "Términos y condiciones de uso y compra en Not a Croissant.",
};

export default function TermsPage() {
  return (
    <LegalPage title="Términos y condiciones" updated="21 de julio de 2026">
      <LP>
        Bienvenido a Not a Croissant. Estos términos regulan el uso de nuestro sitio y la compra de
        nuestros productos. Al hacer un pedido aceptás estas condiciones. Si no estás de acuerdo, por
        favor no realices pedidos.
      </LP>

      <LH>Quiénes somos</LH>
      <LP>
        Not a Croissant es un obrador artesanal de medialunas y otros productos de panadería con base
        en la ciudad de Nueva York. Elaboramos por encargo, en tandas limitadas y a mano, con un
        proceso que puede tardar hasta 72 horas.
      </LP>

      <LH>Pedidos</LH>
      <LP>
        Para pedir necesitás una cuenta con un email válido. Cada pedido recibe un número único (por
        ejemplo, <em>NAC-XXXXXX</em>) que usamos para identificarlo. Los pedidos requieren una
        anticipación mínima de 24 horas, ya que todo se hornea por encargo. La fecha que elegís es una
        <strong> fecha preferida</strong>: la fecha final se coordina con vos y te la confirmamos antes
        de completar el pedido.
      </LP>
      <LP>
        Nos reservamos el derecho de aceptar, rechazar o cancelar un pedido —por ejemplo, si superamos
        la capacidad de horneado del día, si detectamos un uso indebido, o si no podemos cumplir con la
        fecha o la zona de entrega.
      </LP>

      <LH>Precios y pagos</LH>
      <LP>
        Todos los precios se muestran en dólares estadounidenses (USD). El total de tu pedido se calcula
        y se confirma en nuestro servidor al momento de ordenar; ese total es el que rige. Aceptamos dos
        formas de pago:
      </LP>
      <LP>
        <strong>Tarjeta:</strong> procesada de forma segura por Stripe. No almacenamos los datos de tu
        tarjeta.
        <br />
        <strong>Zelle:</strong> transferís al destinatario que indicamos y subís una foto del
        comprobante. Verificamos el pago manualmente antes de dar por confirmado el pedido.
      </LP>

      <LH>Retiro (pickup) y entrega (delivery)</LH>
      <LP>
        <strong>Pickup:</strong> el pago se realiza al momento de ordenar. Coordinamos el punto y el
        horario de retiro.
        <br />
        <strong>Delivery:</strong> como el día exacto se coordina, tu pedido queda <strong>reservado sin
        cobro</strong>. Una vez que confirmamos la fecha de entrega, te enviamos el enlace para pagar
        (con tarjeta o Zelle). El pedido se prepara una vez confirmado el pago.
      </LP>

      <LH>Cancelaciones</LH>
      <LP>
        Podés cancelar tu pedido sin costo mientras todavía no hayamos confirmado la fecha ni empezado a
        hornear. Una vez que la producción comenzó, por tratarse de un alimento perecedero fresco, es
        posible que la cancelación no sea reembolsable. Consultá nuestra{" "}
        <a href="/refunds" style={{ color: "var(--terracotta)", fontWeight: 700 }}>
          política de reembolsos
        </a>{" "}
        para más detalle.
      </LP>

      <LH>Alérgenos e información alimentaria</LH>
      <LP>
        Nuestros productos se elaboran en una cocina donde se manipulan <strong>gluten (trigo), lácteos,
        huevo</strong> y pueden entrar en contacto con <strong>frutos secos</strong> y otros alérgenos.
        No podemos garantizar la ausencia de trazas. Si tenés alergias o condiciones alimentarias,
        avisanos antes de ordenar y, ante la duda, no consumas el producto. Los productos deben
        conservarse y consumirse según nuestras indicaciones.
      </LP>

      <LH>Uso del sitio</LH>
      <LP>
        Te comprometés a usar el sitio de buena fe y a no intentar manipular precios, números de pedido,
        capacidad de producción ni el sistema de pagos. Podemos suspender cuentas que hagan un uso
        abusivo o fraudulento.
      </LP>

      <LH>Responsabilidad</LH>
      <LP>
        Hacemos nuestro mejor esfuerzo para que la información del sitio sea correcta, pero puede haber
        errores u omisiones. En la medida permitida por la ley, nuestra responsabilidad se limita al
        valor del pedido afectado. No respondemos por demoras o incumplimientos causados por hechos fuera
        de nuestro control razonable.
      </LP>

      <LH>Cambios</LH>
      <LP>
        Podemos actualizar estos términos en cualquier momento. La versión vigente es la publicada en
        esta página, con su fecha de última actualización.
      </LP>

      <LH>Contacto</LH>
      <LP>
        Cualquier consulta escribinos por Instagram{" "}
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
