import { askModel, chatEnabled, chatInstructions, fromOurPage, hasUnknownPrice, leadNote, newDeadline, plainReply, tooMany } from './_chatbot.js';
import { cleanText, sendToTeam } from './_correo.js';

const limits = { messages: 40, user: 600, bot: 3000 };

const replySchema = {
  type: 'OBJECT',
  properties: { respuesta: { type: 'STRING' }, nombre: { type: 'STRING' }, necesidad: { type: 'STRING' } },
  required: ['respuesta', 'nombre', 'necesidad'],
  propertyOrdering: ['respuesta', 'nombre', 'necesidad']
};

// El contacto lo encuentra el código y no el modelo, así no se puede inventar ni cambiar un número.
const emailPattern = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi;
const phonePattern = /(?<![\d$.,])\+?\d(?:[\s().-]{0,2}\d){7,14}(?![\d])/g;

const findEmails = text => (text.match(emailPattern) || []).map(item => item.toLowerCase());
const findPhones = text => (text.replace(emailPattern, ' ').match(phonePattern) || []).map(item => item.trim());

// Google no recibe los correos ni los teléfonos de las personas.
const hideContact = text => text.replace(emailPattern, '[correo]').replace(phonePattern, '[teléfono]');

function readConversation(body) {
  const list = body?.messages;
  if (!Array.isArray(list) || !list.length || list.length > limits.messages) return null;
  const messages = [];
  for (const item of list) {
    const from = item?.from;
    if ((from !== 'user' && from !== 'bot') || typeof item.text !== 'string' || item.text.length > limits[from]) return null;
    const text = cleanText(item.text);
    if (text) messages.push({ from, text });
  }
  return messages.at(-1)?.from === 'user' ? messages : null;
}

function leadText({ name, emails, phones, need, messages }) {
  return [
    'Alguien dejó sus datos en el chat de automatizaweb.cl',
    '',
    `Nombre: ${name || 'no lo dijo'}`,
    `Correo: ${emails.join(', ') || 'no lo dejó'}`,
    `WhatsApp o teléfono: ${phones.join(', ') || 'no lo dejó'}`,
    `Qué busca: ${need || 'no quedó claro, revisa la conversación'}`,
    '',
    'Conversación',
    ...messages.map(item => `${item.from === 'user' ? 'Persona' : 'Chat'}: ${item.text}`)
  ].join('\n');
}

const shorten = (value, limit) => Array.from(cleanText(typeof value === 'string' ? value : '')).slice(0, limit).join('').trim();

async function answer(messages, said, isLead) {
  // Google exige que la conversación parta con la persona, y el primer mensaje es el saludo de la página.
  const contents = [];
  for (const item of messages) {
    const role = item.from === 'user' ? 'user' : 'model';
    if (!contents.length && role === 'model') contents.push({ role: 'user', parts: [{ text: '(abrió el chat)' }] });
    contents.push({ role, parts: [{ text: hideContact(item.text) }] });
  }
  const deadline = newDeadline();
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const text = await askModel({ instructions: chatInstructions + (isLead ? leadNote : ''), contents, schema: replySchema, maxOutputTokens: 600, deadline });
    const parsed = JSON.parse(text);
    const reply = plainReply(typeof parsed.respuesta === 'string' ? parsed.respuesta : '').replace(/\[(?:correo|teléfono)\]/g, '').trim();
    if (reply && !hasUnknownPrice(reply, said)) {
      return { reply, name: hideContact(shorten(parsed.nombre, 60)), need: shorten(parsed.necesidad, 300) };
    }
  }
  return { reply: 'Eso prefiero que te lo confirme una persona del equipo. ¿Me dejas tu correo o tu WhatsApp?', name: '', need: '' };
}

export default async function handler(request, response) {
  if (request.method !== 'POST') return response.status(405).json({ ok: false });
  if (!chatEnabled()) return response.status(503).json({ ok: false });
  if (!fromOurPage(request)) return response.status(403).json({ ok: false });
  if (tooMany(request)) return response.status(429).json({ ok: false });

  let messages = null;
  let retry = false;
  try {
    // Con un JSON mal escrito, Vercel lanza el error al leer request.body.
    messages = readConversation(request.body);
    retry = request.body?.retry === true;
  } catch {
    messages = null;
  }
  if (!messages) return response.status(400).json({ ok: false });

  const said = messages.filter(item => item.from === 'user').map(item => item.text);
  const emails = [...new Set(findEmails(said.join('\n')))];
  const phones = [...new Set(findPhones(said.join('\n')))];
  const before = said.slice(0, -1).join('\n');
  // El aviso sale cuando el último mensaje trae un contacto que antes no estaba, o si el intento anterior falló.
  const isLead = (retry && emails.length + phones.length > 0) || emails.length > new Set(findEmails(before)).size || phones.length > new Set(findPhones(before)).size;

  let result = null;
  try {
    result = await answer(messages, said.join('\n'), isLead);
  } catch (error) {
    // El mensaje de error no trae lo que escribió la persona.
    console.error('chat failed:', error?.name === 'Error' ? error.message : error?.name || 'unknown');
  }

  if (!isLead) {
    if (!result) return response.status(502).json({ ok: false });
    return response.status(200).json({ ok: true, reply: result.reply });
  }

  // Si el modelo falla justo cuando la persona deja su contacto, el aviso sale igual.
  const name = result?.name || '';
  const status = await sendToTeam({
    label: 'chat lead',
    senderName: 'Chat AutomatizaWeb',
    replyTo: emails.at(-1),
    subject: `Nuevo interesado en el chat de AutomatizaWeb${name ? `, ${name}` : ''}`,
    text: leadText({ name, emails, phones, need: result?.need, messages })
  });
  if (status !== 200) return response.status(status).json({ ok: false });

  const notice = `${name ? `Gracias, ${name}. ` : 'Gracias. '}Ya le pasé tus datos al equipo y te van a contactar.`;
  return response.status(200).json({ ok: true, lead: true, reply: result ? `${notice}\n\n${result.reply}` : notice });
}
