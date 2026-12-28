import { Resend } from 'resend';

// La cuenta de envío es la de DIXDY, con dixdy.cl verificado. Con onboarding@resend.dev, Resend solo entrega
// al dueño de la cuenta y rechaza a cualquier otro destinatario.
const senderAddress = 'contacto@dixdy.cl';

// Solo una dirección simple sirve para responder directo. Sin nombre, comas, comillas ni signos < >.
const replyAddress = /^[a-z0-9_%+-]+(?:\.[a-z0-9_%+-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i;

// Un texto pegado desde Word o un PDF puede traer signos que no se ven. Se limpian y la consulta sale igual.
export function cleanText(value) {
  return value.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim();
}

// Manda un aviso al equipo. Devuelve 200 solo si el correo salió de verdad, 502 si lo rechazaron y 503 si falta configurar.
// Con waitMs no se espera más que eso, y si no alcanzó a confirmar cuenta como no enviado.
export async function sendToTeam({ label, senderName, replyTo, subject, text, waitMs }) {
  const recipientList = (process.env.OWNER_EMAILS || '').split(',').map(item => item.trim()).filter(Boolean);
  if (!process.env.RESEND_API_KEY?.trim() || !recipientList.length) {
    console.error(`${label} not configured`);
    return 503;
  }
  try {
    const resend = new Resend(process.env.RESEND_API_KEY);
    const sending = resend.emails.send({
      from: `${senderName} <${senderAddress}>`,
      to: recipientList,
      // Si el correo no calza, la consulta sale igual y solo falta el botón Responder directo.
      ...(replyTo && replyAddress.test(replyTo) && { replyTo }),
      subject,
      text
    });
    let timer;
    const late = waitMs && new Promise(resolve => { timer = setTimeout(resolve, waitMs, { error: { name: 'too_slow' } }); });
    const { data, error } = await (late ? Promise.race([sending, late]) : sending).finally(() => clearTimeout(timer));
    // El servicio puede rechazar el envío sin lanzar una excepción.
    if (error || typeof data?.id !== 'string' || !data.id.trim()) {
      // El mensaje del proveedor puede traer correos, por eso solo se anota el tipo de falla.
      console.error(`${label} rejected:`, error?.name || 'no_id');
      return 502;
    }
    return 200;
  } catch (error) {
    console.error(`${label} failed:`, error?.name || 'unknown');
    return 502;
  }
}
