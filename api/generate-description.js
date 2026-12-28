import { askModel, benefitsInstructions, chatEnabled, fixNote, fromOurPage, newDeadline, plainReply, problemWith, tooMany } from './_chatbot.js';
import { hideContact } from './_contactos.js';
import { cleanText } from './_correo.js';

export default async function handler(request, response) {
  if (request.method !== 'POST') return response.status(405).json({ ok: false });
  if (!chatEnabled()) return response.status(503).json({ ok: false });
  if (!fromOurPage(request)) return response.status(403).json({ ok: false });
  if (tooMany(request)) return response.status(429).json({ ok: false });

  let business = '';
  try {
    const value = request.body?.business;
    if (typeof value === 'string' && value.length <= 80) business = cleanText(value);
  } catch {
    business = '';
  }
  if (!business) return response.status(400).json({ ok: false });

  try {
    const deadline = newDeadline();
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const reply = plainReply(await askModel({
        instructions: benefitsInstructions + (attempt ? fixNote : ''),
        contents: [{ role: 'user', parts: [{ text: `Rubro: ${hideContact(business)}` }] }],
        maxOutputTokens: 400,
        deadline
      }));
      // Aquí "la hora queda agendada" cuenta lo que haría el chatbot, no es algo que diga haber hecho.
      const problem = reply && !/\[(?:correo|teléfono|número)\]/.test(reply) ? problemWith(reply) : 'vacía';
      if (!problem || problem === 'promesa') return response.status(200).json({ ok: true, text: reply });
      console.error('benefits reply held:', problem);
    }
    throw new Error('bad_reply');
  } catch (error) {
    console.error('benefits failed:', error?.name === 'Error' ? error.message : error?.name || 'unknown');
    return response.status(502).json({ ok: false });
  }
}
