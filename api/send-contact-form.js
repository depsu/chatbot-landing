import { Resend } from 'resend';

const limits = { name: 120, email: 254, phone: 50 };

// La cuenta de envío es la de DIXDY, con dixdy.cl verificado. Con onboarding@resend.dev, Resend solo entrega
// al dueño de la cuenta y rechaza a cualquier otro destinatario.
const sender = 'Formulario AutomatizaWeb <contacto@dixdy.cl>';

// Solo una dirección simple sirve para responder directo. Sin nombre, comas, comillas ni signos < >.
const replyAddress = /^[a-z0-9_%+-]+(?:\.[a-z0-9_%+-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i;

// Un texto pegado desde Word o un PDF puede traer signos que no se ven. Se limpian y la consulta sale igual.
function cleanText(value) {
  return value.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim();
}

function readInquiry(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const fields = {};
  for (const [key, limit] of Object.entries(limits)) {
    const value = Object.hasOwn(body, key) ? body[key] : '';
    if (typeof value !== 'string' || value.length > limit) return null;
    fields[key] = cleanText(value);
  }
  if (!fields.name || !/^[^\s@]+@[^\s@]+$/.test(fields.email)) return null;
  return fields;
}

function inquiryText(fields) {
  return [
    'Alguien pidió una llamada en automatizaweb.cl',
    '',
    `Nombre: ${fields.name}`,
    `Correo: ${fields.email}`,
    `Teléfono: ${fields.phone || 'no lo dejó'}`
  ].join('\n');
}

// Con el nombre en el asunto, Gmail no junta consultas de personas distintas en una sola conversación.
function inquirySubject(fields) {
  const name = Array.from(fields.name).slice(0, 60).join('').trim();
  return `Nueva consulta de ${name} en AutomatizaWeb`;
}

export default async function handler(request, response) {
  if (request.method !== 'POST') return response.status(405).json({ ok: false });

  const contentType = request.headers?.['content-type']?.split(';')[0]?.trim().toLowerCase();
  if (contentType !== 'application/json') return response.status(415).json({ ok: false });

  let fields = null;
  try {
    // Con un JSON mal escrito, Vercel lanza el error al leer request.body.
    fields = readInquiry(request.body);
  } catch {
    fields = null;
  }
  if (!fields) return response.status(400).json({ ok: false });

  const recipientList = (process.env.OWNER_EMAILS || '').split(',').map(item => item.trim()).filter(Boolean);
  if (!process.env.RESEND_API_KEY?.trim() || !recipientList.length) {
    console.error('send-contact-form not configured');
    return response.status(503).json({ ok: false });
  }

  try {
    const resend = new Resend(process.env.RESEND_API_KEY);
    const { data, error } = await resend.emails.send({
      from: sender,
      to: recipientList,
      // Si el correo no calza, la consulta sale igual y solo falta el botón Responder directo.
      ...(replyAddress.test(fields.email) && { replyTo: fields.email }),
      subject: inquirySubject(fields),
      text: inquiryText(fields)
    });
    // El servicio puede rechazar el envío sin lanzar una excepción.
    if (error || typeof data?.id !== 'string' || !data.id.trim()) {
      // El mensaje del proveedor puede traer correos, por eso solo se anota el tipo de falla.
      console.error('send-contact-form rejected:', error?.name || 'no_id');
      return response.status(502).json({ ok: false });
    }
    return response.status(200).json({ ok: true });
  } catch (error) {
    console.error('send-contact-form failed:', error?.name || 'unknown');
    return response.status(502).json({ ok: false });
  }
}
