import { askModel, benefitsInstructions, chatEnabled, fromOurPage, plainReply, problemWith, tooMany } from './_chatbot.js';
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
    const text = await askModel({
      instructions: benefitsInstructions,
      contents: [{ role: 'user', parts: [{ text: `Rubro: ${hideContact(business)}` }] }],
      maxOutputTokens: 400
    });
    const reply = plainReply(text);
    if (!reply || /\[(?:correo|teléfono|número)\]/.test(reply) || problemWith(reply)) throw new Error('bad_reply');
    return response.status(200).json({ ok: true, text: reply });
  } catch (error) {
    console.error('benefits failed:', error?.name === 'Error' ? error.message : error?.name || 'unknown');
    return response.status(502).json({ ok: false });
  }
}
