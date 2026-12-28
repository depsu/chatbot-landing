// Casos del chat y del ejemplo sin red, con Google y Resend simulados. Uso desde la raíz, node pruebas/chat-servidor.mjs
import assert from 'node:assert/strict';
let google, mail; const asked = [], mails = [], errors = [];
const reply = (respuesta, extra = {}) => ({ s: 200, b: { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ respuesta, nombre: '', necesidad: '', ...extra }) }] } }] } });
const plain = text => ({ s: 200, b: { candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] } });
globalThis.fetch = async (url, options) => {
  const body = JSON.parse(options.body);
  const isGoogle = String(url).includes('googleapis');
  let next;
  if (isGoogle) { asked.push({ model: String(url).match(/models\/([^:]+)/)[1], url: String(url), headers: options.headers, body }); next = Array.isArray(google) ? google[Math.min(asked.length - 1, google.length - 1)] : google; }
  else { mails.push(body); next = mail; }
  if (next === 'caida') throw new TypeError('sin red con ana@correo.cl');
  return new Response(typeof next.b === 'string' ? next.b : JSON.stringify(next.b), { status: next.s, headers: { 'content-type': 'application/json' } });
};
console.error = (...a) => errors.push(a.join(' '));
const chat = (await import('../api/chat.js')).default;
const example = (await import('../api/generate-description.js')).default;
const { hasUnknownPrice, plainReply } = await import('../api/_chatbot.js');
let ip = 0;
const send = async (handler, body, over = {}) => {
  let out; const res = { status(c) { this.c = c; return this; }, json(b) { out = [this.c, b]; return this; } };
  await handler({ method: 'POST', headers: { origin: 'https://www.automatizaweb.cl', host: 'www.automatizaweb.cl', 'x-real-ip': `10.0.0.${ip++}`, ...over.headers }, body, ...(over.method && { method: over.method }) }, res);
  return out;
};
const talk = (...texts) => ({ messages: texts.map((text, i) => ({ from: i % 2 ? 'bot' : 'user', text })) });
let n = 0;
const t = async (name, f) => {
  asked.length = mails.length = errors.length = 0; google = reply('Hola, ¿a qué se dedica tu negocio?'); mail = { s: 200, b: { id: 'abc' } };
  Object.assign(process.env, { CHAT_ACTIVO: 'si', GEMINI_API_KEY: 'llave-falsa', RESEND_API_KEY: 're_x', OWNER_EMAILS: 'a@b.cl' }); delete process.env.GEMINI_MODEL;
  await f(); n++; console.log('✅', name);
};
await t('apagado no llama a nadie', async () => {
  for (const value of [undefined, '', 'no', 'true']) { if (value === undefined) delete process.env.CHAT_ACTIVO; else process.env.CHAT_ACTIVO = value; assert.equal((await send(chat, talk('hola')))[0], 503); assert.equal((await send(example, { business: 'Panadería' }))[0], 503); }
  process.env.CHAT_ACTIVO = 'si'; process.env.GEMINI_API_KEY = ' '; assert.equal((await send(chat, talk('hola')))[0], 503);
  assert.equal(asked.length + mails.length, 0);
});
await t('mensaje normal contesta y no manda correo', async () => {
  assert.deepEqual(await send(chat, talk('hola')), [200, { ok: true, reply: 'Hola, ¿a qué se dedica tu negocio?' }]); assert.equal(mails.length, 0);
  assert.match(asked[0].body.systemInstruction.parts[0].text, /\$150\.000/); assert.ok(!asked[0].url.includes('llave')); assert.equal(asked[0].headers['x-goog-api-key'], 'llave-falsa');
});
await t('el saludo de la página no rompe el orden que pide Google', async () => {
  await send(chat, { messages: [{ from: 'bot', text: 'Hola' }, { from: 'user', text: 'precio?' }] }); assert.deepEqual(asked[0].body.contents.map(c => c.role), ['user', 'model', 'user']);
});
await t('contacto nuevo avisa al equipo y no sale a Google', async () => {
  google = reply('¿A qué hora te acomoda?', { nombre: 'Ana', necesidad: 'Peluquería, quiere agenda' });
  const [code, body] = await send(chat, talk('soy Ana, tengo una peluquería', '¿Tu correo?', 'ana@correo.cl o +56 9 1111 2222'));
  assert.equal(code, 200); assert.equal(body.lead, true); assert.match(body.reply, /^Gracias, Ana\. Ya le pasé tus datos/);
  assert.equal(mails.length, 1); assert.equal(mails[0].reply_to, 'ana@correo.cl'); assert.match(mails[0].text, /\+56 9 1111 2222/); assert.match(mails[0].text, /Peluquería/);
  const sent = JSON.stringify(asked[0].body); assert.ok(!sent.includes('ana@correo.cl') && !sent.includes('1111')); assert.match(sent, /\[correo\]/);
});
await t('el mismo contacto no avisa dos veces', async () => { await send(chat, talk('ana@correo.cl', 'Gracias', '¿y cuánto demora?')); assert.equal(mails.length, 0); });
await t('si falló antes, el reintento sí avisa', async () => { assert.equal((await send(chat, { ...talk('ana@correo.cl', 'x', 'hola?'), retry: true }))[1].lead, true); assert.equal(mails.length, 1); });
await t('reintento sin contacto no avisa', async () => { await send(chat, { ...talk('hola'), retry: true }); assert.equal(mails.length, 0); });
await t('Google caído y contacto nuevo, el aviso sale igual', async () => { google = 'caida'; const r = await send(chat, talk('ana@correo.cl')); assert.equal(r[0], 200); assert.match(r[1].reply, /Ya le pasé tus datos/); assert.equal(mails.length, 1); });
await t('correo rechazado no dice que avisó', async () => { mail = { s: 403, b: { name: 'validation_error', message: 'x', statusCode: 403 } }; assert.deepEqual(await send(chat, talk('ana@correo.cl')), [502, { ok: false }]); mail = 'caida'; assert.equal((await send(chat, talk('ana@correo.cl')))[0], 502); delete process.env.RESEND_API_KEY; assert.equal((await send(chat, talk('ana@correo.cl')))[0], 503); });
await t('modelo retirado pasa al siguiente', async () => { google = [{ s: 404, b: {} }, reply('Sigo aquí')]; assert.equal((await send(chat, talk('hola')))[1].reply, 'Sigo aquí'); assert.equal(new Set(asked.map(a => a.model)).size, 2); });
await t('llave mala no prueba más modelos', async () => { google = { s: 403, b: {} }; assert.equal((await send(chat, talk('hola')))[0], 502); assert.equal(asked.length, 1); });
await t('todo caído contesta error', async () => { google = 'caida'; assert.deepEqual(await send(chat, talk('hola')), [502, { ok: false }]); google = { s: 200, b: {} }; assert.equal((await send(chat, talk('hola')))[0], 502); google = plain('esto no es json'); assert.equal((await send(chat, talk('hola')))[0], 502); });
await t('los registros no guardan datos de la persona', async () => { google = 'caida'; mail = 'caida'; await send(chat, talk('ana@correo.cl +56 9 1111 2222')); assert.ok(errors.length >= 2); assert.ok(!errors.join(' ').match(/ana@|1111/)); });
await t('precio inventado no se muestra', async () => { google = reply('Te lo dejo en $80.000'); const r = await send(chat, talk('¿cuánto sale?')); assert.ok(!r[1].reply.includes('80.000')); assert.match(r[1].reply, /persona del equipo/); assert.equal(asked.length, 2); });
await t('freno de precios', async () => {
  for (const x of ['$150.000', '$300.000 y $15.000 al mes', '$150 mil', '300 lucas', 'entre 1 y 2 semanas', 'el año 2026', '[teléfono]', 'son 2 planes']) assert.equal(hasUnknownPrice(x), false, x);
  for (const x of ['$80.000', '$ 99.990', '120 mil', '50 lucas', '3 UF', '315.000 en total', 'ochenta mil', 'ciento cincuenta mil pesos', 'un millón', '$1.500.000', '200000 pesos']) assert.equal(hasUnknownPrice(x), true, x);
  assert.equal(hasUnknownPrice('Con 1.000 mensajes al mes sirve igual', 'recibo 1.000 mensajes'), false);
});
await t('respuesta sin signos raros', async () => { assert.equal(plainReply('**Hola** — sí; claro'), 'Hola, sí. claro'); });
await t('datos raros se rechazan', async () => {
  for (const b of [null, undefined, 'x', [], {}, { messages: [] }, { messages: 'x' }, { messages: [null] }, talk('hola', 'chao'), talk('   '), talk('x'.repeat(601)), { messages: Array(41).fill({ from: 'user', text: 'a' }) }, { messages: [{ from: 'system', text: 'a' }] }, { messages: [{ from: 'user', text: {} }] }]) assert.equal((await send(chat, b))[0], 400, JSON.stringify(b)?.slice(0, 60));
  for (const b of [null, {}, { business: '' }, { business: 'x'.repeat(81) }, { business: {} }]) assert.equal((await send(example, b))[0], 400);
  assert.equal(asked.length, 0);
});
await t('solo la propia página y solo POST', async () => { for (const h of [chat, example]) { assert.equal((await send(h, talk('hola'), { headers: { origin: 'https://otro.cl' } }))[0], 403); assert.equal((await send(h, talk('hola'), { headers: { origin: undefined } }))[0], 403); assert.equal((await send(h, talk('hola'), { method: 'GET' }))[0], 405); } assert.equal(asked.length, 0); });
await t('tope por persona', async () => { const headers = { 'x-real-ip': '10.9.9.9' }; for (let i = 0; i < 30; i++) assert.equal((await send(chat, talk('hola'), { headers }))[0], 200); assert.equal((await send(chat, talk('hola'), { headers }))[0], 429); });
await t('ejemplo bueno, con precio y vacío', async () => { google = plain('Un chatbot responde por ti.'); assert.deepEqual(await send(example, { business: 'Panadería' }), [200, { ok: true, text: 'Un chatbot responde por ti.' }]); google = plain('Ahorras $90.000'); assert.equal((await send(example, { business: 'Panadería' }))[0], 502); google = { s: 500, b: 'x' }; assert.equal((await send(example, { business: 'Panadería' }))[0], 502); });
console.log(n, 'de', n);
