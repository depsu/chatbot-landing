import { askModel, chatEnabled, chatInstructions, dropRepeatedQuestion, fixNote, fromOurPage, knownNote, leadNote, newDeadline, plainReply, problemWith, tooMany } from './_chatbot.js';
import { countDoubtful, findEmails, findPhones, hideContact, joinMessages } from './_contactos.js';
import { cleanText, sendToTeam } from './_correo.js';

const limits = { messages: 120, user: 600, bot: 3000 };
// El modelo lee solo el final. Los contactos se buscan en toda la conversación, así una charla larga no los olvida.
const modelMessages = 40;
const mailWait = 4000;
const mailWindow = 60 * 60 * 1000;

const replySchema = {
  type: 'OBJECT',
  properties: { respuesta: { type: 'STRING' }, nombre: { type: 'STRING' }, necesidad: { type: 'STRING' } },
  required: ['respuesta', 'nombre', 'necesidad'],
  propertyOrdering: ['respuesta', 'nombre', 'necesidad']
};

function readConversation(body, isFollowUp) {
  const list = body?.messages;
  if (!Array.isArray(list) || !list.length || list.length > limits.messages) return null;
  const messages = [];
  for (const item of list) {
    const from = item?.from;
    if ((from !== 'user' && from !== 'bot') || typeof item.text !== 'string' || item.text.length > limits[from]) return null;
    const text = cleanText(item.text);
    if (text) messages.push({ from, text });
  }
  return messages.at(-1)?.from === 'user' || (isFollowUp && messages.length) ? messages : null;
}

// Cuántos mensajes de la persona no han tenido respuesta. Es 1, o más si los anteriores fallaron.
const readPending = value => (Number.isInteger(value) && value > 0 ? value : 1);

function readContacts(said) {
  const text = joinMessages(said);
  return { emails: findEmails(text), phones: findPhones(text) };
}
const countContacts = said => { const { emails, phones } = readContacts(said); return emails.length + phones.length; };

function teamText({ intro, name, emails, phones, need, messages }) {
  return [
    intro,
    '',
    ...(name === undefined ? [] : [`Nombre: ${name || 'no lo dijo'}`]),
    `Correo: ${emails.join(', ') || 'no lo dejó'}`,
    `WhatsApp o teléfono: ${phones.join(', ') || 'no lo dejó'}`,
    ...(need === undefined ? [] : [`Qué busca: ${need || 'no quedó claro, revisa la conversación'}`]),
    '',
    'Conversación',
    ...messages.map(item => `${item.from === 'user' ? 'Persona' : 'Chat'}: ${item.text}`)
  ].join('\n');
}

const shorten = (value, limit) => Array.from(cleanText(typeof value === 'string' ? value : '')).slice(0, limit).join('').trim();
// A veces el modelo escribe que no sabe el nombre en vez de dejarlo vacío.
const noName = /^(?:(?:no|sin|null|la persona|persona|usuario|cliente)(?!\p{L})|ningun|vac[ií]o|descon|n\/a)/iu;
const marks = /\s?\[(?:correo|teléfono|número)\]/g;

async function answer(messages, said, { isLead, hasContact }) {
  // Google exige que la conversación parta con la persona, y el primer mensaje es el saludo de la página.
  const contents = [];
  for (const item of messages.slice(-modelMessages)) {
    const role = item.from === 'user' ? 'user' : 'model';
    if (!contents.length && role === 'model') contents.push({ role: 'user', parts: [{ text: '(abrió el chat)' }] });
    contents.push({ role, parts: [{ text: hideContact(item.text) }] });
  }
  const previous = messages.findLast(item => item.from === 'bot')?.text;
  const deadline = newDeadline();
  let name = '';
  let need = '';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const text = await askModel({
      instructions: chatInstructions + (isLead ? leadNote : hasContact ? knownNote : '') + (attempt ? fixNote : ''),
      contents,
      schema: replySchema,
      maxOutputTokens: 600,
      deadline
    });
    const parsed = JSON.parse(text);
    name = shorten(shorten(parsed.nombre, 60).replace(marks, ''), 60);
    if (noName.test(name)) name = '';
    need = shorten(parsed.necesidad, 300);
    const reply = dropRepeatedQuestion(plainReply(typeof parsed.respuesta === 'string' ? parsed.respuesta : '').replace(marks, '').trim(), previous);
    const problem = reply ? problemWith(reply, { said, hasContact }) : 'vacía';
    if (!problem) return { reply, name, need };
    console.error('chat reply held:', problem);
  }
  return { reply: `Eso prefiero que te lo confirme una persona del equipo.${hasContact ? '' : ' ¿Me dejas tu correo o tu WhatsApp?'}`, name, need };
}

export default async function handler(request, response) {
  // La página pregunta al abrir si el chat está encendido. Si no, sus botones llevan directo al formulario.
  if (request.method === 'GET') {
    response.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60');
    return response.status(200).json({ ok: true, active: chatEnabled() });
  }
  if (request.method !== 'POST') return response.status(405).json({ ok: false });
  if (!chatEnabled()) return response.status(503).json({ ok: false });
  if (!fromOurPage(request)) return response.status(403).json({ ok: false });
  if (tooMany(request)) return response.status(429).json({ ok: false });

  let messages = null;
  let pending = 1;
  let isFollowUp = false;
  try {
    // Con un JSON mal escrito, Vercel lanza el error al leer request.body.
    isFollowUp = request.body?.followUp === true;
    messages = readConversation(request.body, isFollowUp);
    pending = readPending(request.body?.pending);
  } catch {
    messages = null;
  }
  if (!messages) return response.status(400).json({ ok: false });

  const said = messages.filter(item => item.from === 'user').map(item => item.text);
  const { emails, phones } = readContacts(said);
  const hasContact = emails.length + phones.length > 0;
  // El aviso sale cuando los mensajes sin respuesta traen un contacto que antes no estaba.
  const isLead = emails.length + phones.length > countContacts(said.slice(0, -pending));
  const mail = { label: 'chat lead', senderName: 'Chat AutomatizaWeb', replyTo: emails.at(-1), waitMs: mailWait };

  // Lo que cuenta después de dejar su contacto también le sirve al equipo. La página lo manda junto, cuando la charla se detiene.
  if (isFollowUp) {
    if (!hasContact) return response.status(400).json({ ok: false });
    if (tooMany(request, { kind: 'seguimiento', limit: 12, windowMs: mailWindow })) return response.status(429).json({ ok: false });
    const status = await sendToTeam({
      ...mail,
      subject: `Sigue la conversación con ${emails.at(-1) || phones.at(-1)} en el chat de AutomatizaWeb`,
      text: teamText({ intro: 'Sigue la conversación con alguien que ya dejó sus datos en el chat de automatizaweb.cl', emails, phones, messages })
    });
    return response.status(status).json({ ok: status === 200 });
  }

  let result = null;
  try {
    result = await answer(messages, said.join('\n'), { isLead, hasContact });
  } catch (error) {
    // El mensaje de error no trae lo que escribió la persona.
    console.error('chat failed:', error?.name === 'Error' ? error.message : error?.name || 'unknown');
  }

  if (!isLead) {
    // Un número que no se sabe si es un teléfono, o un "@tienda", también se le manda al equipo. Lleva su propio tope para no gastar el del aviso de verdad. A la persona no se le dice que se avisó.
    const isDoubtful = !hasContact && countDoubtful(joinMessages(said)) > countDoubtful(joinMessages(said.slice(0, -pending)));
    if (isDoubtful && !tooMany(request, { kind: 'posible', limit: 2, windowMs: mailWindow })) {
      await sendToTeam({
        ...mail,
        subject: 'Posible interesado en el chat de AutomatizaWeb',
        text: teamText({ intro: 'Alguien escribió en el chat de automatizaweb.cl algo que puede ser un contacto. Revísalo, porque no se le dijo que lo van a llamar.', emails, phones, messages })
      });
    }
    if (!result) return response.status(502).json({ ok: false });
    return response.status(200).json({ ok: true, reply: result.reply });
  }

  // Si el modelo falla justo cuando la persona deja su contacto, el aviso sale igual.
  if (tooMany(request, { kind: 'aviso', limit: 8, windowMs: mailWindow })) return response.status(429).json({ ok: false });
  const name = result?.name || '';
  const status = await sendToTeam({
    ...mail,
    subject: `Nuevo interesado en el chat de AutomatizaWeb${name ? `, ${name}` : ''}`,
    text: teamText({ intro: 'Alguien dejó sus datos en el chat de automatizaweb.cl', name, emails, phones, need: result?.need || '', messages })
  });
  if (status !== 200) return response.status(status).json({ ok: false });

  const notice = `${name ? `Gracias, ${name}. ` : 'Gracias. '}Ya le pasé tus datos al equipo y te van a contactar.`;
  return response.status(200).json({ ok: true, lead: true, reply: result ? `${notice}\n\n${result.reply}` : notice });
}
