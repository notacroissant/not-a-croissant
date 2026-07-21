import type { Metadata } from "next";
import LegalPage, { LH, LP } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Política de reembolsos · Not a Croissant",
  description: "Política de cancelaciones y reembolsos de Not a Croissant.",
};

export default function RefundsPage() {
  return (
    <LegalPage title="Política de reembolsos" updated="21 de julio de 2026">
      <LP>
        Elaboramos alimentos frescos y perecederos, por encargo y en tandas limitadas. Por eso nuestra
        política de reembolsos busca ser justa tanto con vos como con el trabajo artesanal que implica
        cada tanda.
      </LP>

      <LH>Cancelaciones antes de hornear</LH>
      <LP>
        Podés cancelar tu pedido <strong>sin costo</strong> mientras todavía no hayamos confirmado la
        fecha ni empezado la producción. Si ya pagaste, te devolvemos el importe completo por el mismo
        medio de pago.
      </LP>

      <LH>Cancelaciones una vez confirmada la fecha</LH>
      <LP>
        Una vez que confirmamos la fecha y comenzamos a preparar tu pedido, por tratarse de un producto
        fresco hecho a medida, es posible que la cancelación <strong>no sea reembolsable</strong> total o
        parcialmente. Si necesitás cancelar, avisanos lo antes posible: siempre intentamos encontrar una
        solución (por ejemplo, reprogramar la fecha).
      </LP>

      <LH>Reservas de delivery</LH>
      <LP>
        En los pedidos de delivery no cobramos hasta que confirmamos la fecha. Si cancelás antes de pagar,
        simplemente no se genera ningún cobro. Si ya pagaste y cancelás dentro del plazo, te reembolsamos
        según los puntos anteriores.
      </LP>

      <LH>Problemas con tu pedido</LH>
      <LP>
        Si algo no está bien con tu pedido —faltó un producto, llegó dañado o hubo un error de nuestra
        parte— escribinos <strong>dentro de las 24 horas</strong> de recibirlo, con tu número de pedido y,
        si podés, una foto. Evaluaremos cada caso y, según corresponda, te ofreceremos un reemplazo, un
        crédito o un reembolso.
      </LP>

      <LH>Cómo se procesan los reembolsos</LH>
      <LP>
        Los reembolsos se hacen por el mismo medio de pago original:
        <br />
        <strong>Tarjeta:</strong> a través de Stripe; puede tardar algunos días hábiles en reflejarse
        según tu banco.
        <br />
        <strong>Zelle:</strong> devolvemos por transferencia a la cuenta desde la que pagaste.
      </LP>

      <LH>No reembolsable</LH>
      <LP>
        No corresponden reembolsos por cuestiones de gusto personal una vez entregado el producto en buen
        estado, ni por no retirar/recibir el pedido en la fecha coordinada sin avisar con anticipación.
      </LP>

      <LH>Contacto</LH>
      <LP>
        Para gestionar una cancelación o un reembolso escribinos por Instagram{" "}
        <a href="https://instagram.com/notacroissantnyc" style={{ color: "var(--terracotta)", fontWeight: 700 }}>
          @notacroissantnyc
        </a>{" "}
        o a{" "}
        <a href="mailto:hola@notacroissant.com" style={{ color: "var(--terracotta)", fontWeight: 700 }}>
          hola@notacroissant.com
        </a>{" "}
        con tu número de pedido.
      </LP>
    </LegalPage>
  );
}
