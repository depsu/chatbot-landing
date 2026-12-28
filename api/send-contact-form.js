import { cleanText, sendToTeam } from './_correo.js';

const limits = { name: 120, email: 254, phone: 50 };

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

  const status = await sendToTeam({
    label: 'send-contact-form',
    senderName: 'Formulario AutomatizaWeb',
    replyTo: fields.email,
    subject: inquirySubject(fields),
    text: inquiryText(fields)
  });
  return response.status(status).json({ ok: status === 200 });
}
