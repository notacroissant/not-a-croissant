import type { Locale } from "./index";
import { orderItemName } from "../catalog";
import { deliveryAreaMessage } from "../deliveryArea";

// Legacy API errors are Spanish. Keep their actions in the customer's language
// without changing API contracts, retry flags or order/payment business rules.
const messages: Record<string, string> = {
  [deliveryAreaMessage("DELIVERY_OUTSIDE_AREA", "es").replace(/\.$/, "")]: deliveryAreaMessage("DELIVERY_OUTSIDE_AREA", "en"),
  [deliveryAreaMessage("DELIVERY_OUTSIDE_NY", "es").replace(/\.$/, "")]: deliveryAreaMessage("DELIVERY_OUTSIDE_NY", "en"),
  [deliveryAreaMessage("DELIVERY_AREA_UNVERIFIED", "es").replace(/\.$/, "")]: deliveryAreaMessage("DELIVERY_AREA_UNVERIFIED", "en"),
  "Selecciona una fecha válida": "Choose a valid date.",
  "Franja inválida": "Choose a valid time window.",
  "No autenticado": "Your session expired. Please sign in again.",
  "Sin permiso": "You don't have access to this order. Please check which account is signed in.",
  "Pedido no encontrado": "We couldn't find this order. Please reopen your order link.",
  "El carrito está vacío": "Your cart is empty.",
  "Revisa los productos y cantidades del carrito": "Please check the products and quantities in your cart.",
  "Elige una fecha con al menos 24 horas antes del inicio del día en Nueva York": "Choose a date at least 24 hours before that day begins in New York.",
  "Elige una fecha de hoy o posterior según el calendario de Nueva York": "Choose today or a later date using the New York calendar.",
  "Para delivery necesitamos calle, ciudad y código postal": "For delivery, please enter the street, city and ZIP code.",
  "Para delivery necesitamos un teléfono de contacto": "For delivery, please enter a contact phone number.",
  "No pudimos confirmar esa dirección. Revísala y elige una de las sugerencias": "We couldn't confirm that address. Please check it and select one of the suggestions.",
  "No pudimos confirmar esa dirección": "We couldn't confirm that address. Please check it and try again.",
  "No hay productos válidos en el carrito": "These products are no longer available. Please update your cart.",
  "Media docena no se vende sola: suma hasta completar una docena (por ejemplo ½ de clásicas + ½ de rellenas)": "A half dozen isn't sold on its own. Combine varieties to make a full dozen, such as half classic and half filled.",
  "La tienda está cerrada por el momento": "The store is temporarily closed. Please try again later.",
  "Estamos cerrados por el momento. Volvemos pronto — gracias por tu paciencia. 🥐": "We're temporarily closed. We'll be back soon — thank you for your patience. 🥐",
  "No hay reparto para esa fecha. Elige un día habilitado para delivery o selecciona retiro": "Delivery isn't available on that date. Please choose a delivery day or select pickup.",
  "Tienes pedidos pendientes de pago. Paga o cancela alguno antes de encargar más": "You have unpaid orders. Please pay or cancel one before placing another.",
  "No se pudo preparar el pedido. Inténtalo de nuevo": "We couldn't prepare your order. Please try again.",
  "No se pudo iniciar el pago": "We couldn't start the payment. Please try again.",
  "No se pudo guardar el pedido. Inténtalo de nuevo": "We couldn't save your order. Please try again.",
  "No se pudo completar el pedido": "We couldn't complete your order. Please try again.",
  "Tu pedido se está procesando. Vuelve a intentarlo en unos segundos": "Your order is being processed. Please try again in a few seconds.",
  "El pedido ya se está procesando. Inténtalo de nuevo en unos segundos": "Your order is already being processed. Please try again in a few seconds.",
  "Este intento corresponde a otro pedido. Actualiza el formulario": "This attempt belongs to another order. Please refresh the form.",
  "No pudimos confirmar el resultado. Reintenta este mismo pedido": "We couldn't confirm the result. Please retry this same order.",
  "El intento anterior caducó sin crear el pedido. Puedes iniciar uno nuevo": "The previous attempt expired without creating an order. You can start a new one.",
  "Esa fecha no vale. Elige un día del calendario": "Please choose a valid date from the calendar.",
  "Ese día el obrador no hornea. Elige otro, por favor": "The bakery is closed on that date. Please choose another day.",
  "Ese día ya está completo. Prueba con otro": "That date is fully booked. Please choose another day.",
  "Ese día ya está completo": "That date is fully booked. Please choose another day.",
  "Este pedido se paga por Zelle": "Please pay this order using Zelle.",
  "Este pedido fue cancelado": "This order was cancelled. Please do not send a payment.",
  "Este pedido fue reembolsado": "This order was refunded. Please do not send a payment.",
  "Este pedido se paga desde su factura de Stripe": "Please pay this order through its invoice link.",
  "Este pedido todavía no está habilitado para pagar": "Payment isn't available for this order yet. Please wait for confirmation.",
  "Hay un pago en curso. Actualiza el pedido para comprobarlo antes de volver a pagar": "A payment is in progress. Refresh your order to check its status before paying again.",
  "El pedido cambió. Actualízalo antes de volver a pagar": "Your order changed. Please refresh it before paying again.",
  "Ingresa un código": "Please enter a code.",
  "Código de cupón inválido": "Please check the code and try again.",
  "Cupón inválido": "Please check the code and try again.",
  "Ese cupón no existe": "We couldn't find that code. Please check it and try again.",
  "Ese cupón no está disponible": "That code isn't available.",
  "Ese cupón todavía no está vigente": "That code isn't active yet.",
  "Ese cupón venció": "That code has expired.",
  "Ese cupón ya no tiene usos": "That code has reached its usage limit.",
  "Esta promoción es para pickup": "This promotion is for pickup orders.",
  "Esta promoción es para delivery": "This promotion is for delivery orders.",
  "Uno de los regalos de esta promoción ya no está disponible": "One of the gifts in this promotion is no longer available.",
  "Para recibir el regalo de primera compra, inicia sesión y verifica tu correo": "To claim your first-order gift, please sign in and verify your email.",
  "Para esta promoción, inicia sesión con una cuenta y verifica tu correo": "To use this promotion, please sign in and verify your email.",
  "Para usar un referido, inicia sesión con una cuenta y verifica tu correo": "To use a referral code, please sign in and verify your email.",
  "Para esta promoción de primera compra, inicia sesión con una cuenta y verifica tu correo": "To use this first-order promotion, please sign in and verify your email.",
  "No puedes usar tu propio código. Compártelo con un amigo": "You can't use your own referral code. Share it with a friend.",
  "Esta promoción está reservada en tus pedidos pendientes. Paga o cancela alguno antes de usarla otra vez": "This promotion is reserved in your pending orders. Please pay or cancel one before using it again.",
  "Ya utilizaste las veces disponibles de esta promoción": "You've reached the usage limit for this promotion.",
  "Una reserva de esta promoción necesita revisión. Contacta al obrador para recuperarla": "A reservation for this promotion needs review. Please contact us for help.",
  "No pudimos confirmar la reserva de esta promoción": "We couldn't confirm the reservation for this promotion. Please try again.",
  "La reserva de esta promoción cambió. Reintenta el mismo pedido": "The promotion reservation changed. Please retry the same order.",
  "No pudimos confirmar la reserva del descuento. Reintenta el mismo pedido": "We couldn't confirm your discount reservation. Please retry the same order.",
  "La reserva de bienvenida cambió. Revisa tu pedido pendiente": "Your welcome discount reservation changed. Please check your pending order.",
  "El descuento de bienvenida solo está disponible antes de tu primer pago confirmado": "The welcome discount is only available before your first confirmed payment.",
  "Tu descuento de bienvenida está reservado en un pedido pendiente. Retoma ese pedido para utilizarlo": "Your welcome discount is reserved in a pending order. Reopen that order to use it.",
  "Tu descuento de bienvenida está reservado en un pedido anterior. Accede a la cuenta de ese pedido o contacta al obrador para retomarlo": "Your welcome discount is reserved in an earlier order. Sign in to that order's account or contact us to reopen it.",
  "La reserva de tu descuento necesita revisión. Contacta al obrador para recuperarla": "Your discount reservation needs review. Please contact us for help.",
  "Tu descuento de bienvenida está reservado en un pedido que se está preparando. Reintenta ese mismo pedido en unos segundos": "Your welcome discount is reserved in an order being processed. Please retry that same order in a few seconds.",
  "Actualiza el carrito y vuelve a aplicar la promoción": "Please refresh your cart and apply the promotion again.",
  "Actualiza la página para aplicar esta promoción a sus productos": "Please refresh the page to apply this promotion to its products.",
  "Este cupón necesita un pedido con delivery": "This code requires a delivery order.",
  "Este cupón no aplica al carrito actual": "This code doesn't apply to your current cart.",
  "Revisa tu nombre, correo y teléfono": "Please check your name, email and phone number.",
  "Ya tienes una sesión iniciada. Continúa con tu cuenta": "You're already signed in. Please continue with your account.",
  "No se pudo iniciar tu compra. Inténtalo de nuevo": "We couldn't start your checkout. Please try again.",
  "No se pudo iniciar la compra": "We couldn't start your checkout. Please try again.",
  "Enlace inválido": "This link isn't valid. Please open the link in your order email.",
  "El enlace no es válido o ha caducado": "This link is invalid or has expired. Please open your latest order email.",
  "El pedido ya no está disponible": "This order is no longer available.",
  "Este pedido pertenece a otra cuenta": "This order belongs to another account. Please sign in to that account.",
  "Este pedido ya está vinculado a una cuenta. Inicia sesión con ella": "This order is already linked to an account. Please sign in to that account.",
  "Esta sesión ya no está disponible. Inicia sesión con tu cuenta": "This session is no longer available. Please sign in to your account.",
  "No se pudo abrir el pedido. Inténtalo de nuevo": "We couldn't open your order. Please try again.",
  "Comprobante inválido": "Please upload a valid payment receipt.",
  "Este pedido no es de Zelle": "This order doesn't use Zelle. Please check its payment details.",
  "Este pedido está cerrado": "This order is closed. Please contact us if you need help.",
  "Primero debemos confirmar la entrega. Todavía no envíes el pago": "We need to confirm delivery first. Please do not send a payment yet.",
  "Este pedido ya está verificado. Si hay algo que corregir, escríbenos": "This order is already verified. Please contact us if anything needs correcting.",
  "No se pudo registrar el comprobante": "We couldn't record your receipt. Please try again.",
  "Sube una imagen (foto o captura)": "Please upload an image (a photo or screenshot).",
  "Sesión expirada, inicia sesión de nuevo": "Your session expired. Please sign in again.",
  "No pudimos achicar esta imagen lo suficiente. Prueba con otra foto": "This image is too large. Please try another photo.",
  "No se pudo guardar el comprobante. Actualiza el pedido e intenta de nuevo; si continúa, escríbenos": "We couldn't save your receipt. Refresh your order and try again; if it continues, contact us.",
  "Sesión expirada. Inicia sesión de nuevo e intenta otra vez": "Your session expired. Please sign in and try again.",
  "No se pudo subir el comprobante. Revisa tu conexión e intenta de nuevo": "We couldn't upload your receipt. Check your connection and try again.",
  "El almacenamiento está lleno. Avísanos por favor": "We can't accept receipt uploads right now. Please contact us for help.",
  "No se pudo subir el comprobante. Intenta de nuevo": "We couldn't upload your receipt. Please try again."
};

export function customerErrorMessage(value: unknown, locale: Locale, fallback: string): string {
  if (typeof value !== "string" || !value.trim()) return fallback;
  const source = value.trim();
  if (locale === "es") return source;
  const key = source.replace(/\.$/, "");
  if (Object.hasOwn(messages, key)) return messages[key];
  let match: RegExpMatchArray | null;
  if (key.startsWith("Pide con al menos 24 horas antes del inicio de la franja de delivery:")) return "Order at least 24 hours before the delivery window starts. Check the available dates above.";
  if (key.startsWith("Pide con al menos 24 horas antes del inicio del día elegido")) return "Order at least 24 hours before the selected day starts in New York.";
  if (key.startsWith("El delivery se realiza únicamente de")) return "Choose the delivery window shown above. Other time slots are not available for delivery.";
  if ((match = key.match(/^Necesitas un mínimo de \$(\d+(?:\.\d+)?) para ese cupón$/))) return `Your order must total at least $${match[1]} to use this code.`;
  if ((match = key.match(/^Tienes ([\d.]+) docenas pedidas y sin pagar\. Paga o cancela alguna antes de encargar más$/))) return `You have ${match[1]} dozen in unpaid orders. Please pay or cancel an order before placing another.`;
  if ((match = key.match(/^Ese día ya casi no queda sitio: caben ([\d.]+) docenas? más\. Prueba con otro día o baja la cantidad$/))) return `There is room for ${match[1]} more dozen on that date. Please choose another day or reduce the quantity.`;
  if ((match = key.match(/^"(.+)" (ya no está disponible|está agotado)$/))) return `"${orderItemName({ name: match[1] }, "en")}" ${match[2] === "está agotado" ? "is sold out" : "is no longer available"}.`;
  if ((match = key.match(/^Solo quedan ([\d.]+) de "(.+)"\. Ajusta la cantidad$/))) return `Only ${match[1]} of "${orderItemName({ name: match[2] }, "en")}" remain. Please adjust the quantity.`;
  if ((match = key.match(/^El pedido mínimo de (.+) es ([\d½]+) (u|doc)$/))) return `The minimum order for ${orderItemName({ name: match[1] }, "en")} is ${match[2]} ${match[3] === "doc" ? "dozen" : "units"}.`;
  if ((match = key.match(/^Para delivery necesitas al menos 12 medialunas en total\. Te faltan? (\d+) medialunas?; puedes combinar variedades\. También puedes elegir pickup$/))) return `Delivery requires at least 12 medialunas. Add ${match[1]} more; you can mix varieties. You can also choose pickup.`;
  return fallback;
}
