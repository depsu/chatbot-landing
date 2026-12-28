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
const { dropRepeatedQuestion, plainReply, problemWith } = await import('../api/_chatbot.js');
const { findEmails, findPhones, hideContact } = await import('../api/_contactos.js');
let ip = 0;
const send = async (handler, body, over = {}) => {
  let out; const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.c = c; return this; }, json(b) { out = [this.c, b]; return this; } };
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
await t('la página puede preguntar si está encendido', async () => {
  assert.deepEqual(await send(chat, undefined, { method: 'GET', headers: { origin: undefined } }), [200, { ok: true, active: true }]); process.env.CHAT_ACTIVO = 'no'; assert.deepEqual(await send(chat, undefined, { method: 'GET' }), [200, { ok: true, active: false }]); assert.equal(asked.length, 0);
});
await t('una charla larga no olvida el contacto ni manda todo a Google', async () => {
  const messages = Array.from({ length: 101 }, (_, i) => ({ from: i % 2 ? 'bot' : 'user', text: i ? `m${i}` : 'ana@correo.cl' })); const r = await send(chat, { messages, pending: 1 }); assert.equal(r[0], 200); assert.equal(r[1].lead, undefined); assert.equal(mails.length, 1); assert.match(mails[0].text, /ana@correo\.cl/); assert.ok(asked[0].body.contents.length <= 41); assert.equal(asked[0].body.contents[0].role, 'user');
});
await t('no saluda con un nombre que no es', async () => { for (const nombre of ['no lo dijo', '[correo]', 'Sin nombre', 'desconocido']) { google = plain(JSON.stringify({ respuesta: 'Hola', nombre, necesidad: '' })); assert.match((await send(chat, talk('ana@correo.cl')))[1].reply, /^Gracias\. Ya le pasé/, nombre); } google = plain(JSON.stringify({ respuesta: 'Hola', nombre: 'Noemí', necesidad: '' })); assert.match((await send(chat, talk('ana@correo.cl')))[1].reply, /^Gracias, Noemí\./); });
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
await t('lo que cuenta después le llega al equipo, sin decir otra vez que avisó', async () => { const r = await send(chat, talk('ana@correo.cl', 'Gracias. ¿Qué necesitas?', 'agendar horas en mi clínica')); assert.equal(r[1].lead, undefined); assert.equal(mails.length, 1); assert.match(mails[0].text, /^Sigue la conversación/); assert.match(mails[0].text, /agendar horas en mi clínica/); mail = 'caida'; assert.equal((await send(chat, talk('ana@correo.cl', 'x', 'otra cosa')))[0], 200); });
await t('si el mensaje del contacto falló, el siguiente sí avisa', async () => { assert.equal((await send(chat, { ...talk('ana@correo.cl', 'x', 'hola?'), pending: 2 }))[1].lead, true); assert.match(mails[0].text, /^Alguien dejó sus datos/); });
await t('un contacto ya avisado no se anuncia de nuevo aunque fallen otros mensajes', async () => { const body = { messages: [{ from: 'user', text: 'ana@correo.cl' }, { from: 'bot', text: 'Listo' }, { from: 'user', text: 'a' }, { from: 'user', text: 'b' }], pending: 2 }; assert.equal((await send(chat, body))[1].lead, undefined); });
await t('pendientes raros no rompen', async () => { for (const pending of [0, -3, 1.5, 'x', null, 999]) assert.equal((await send(chat, { ...talk('hola'), pending }))[0], 200); assert.equal(mails.length, 0); });
await t('Google caído y contacto nuevo, el aviso sale igual', async () => { google = 'caida'; const r = await send(chat, talk('ana@correo.cl')); assert.equal(r[0], 200); assert.match(r[1].reply, /Ya le pasé tus datos/); assert.equal(mails.length, 1); });
await t('correo rechazado no dice que avisó', async () => { mail = { s: 403, b: { name: 'validation_error', message: 'x', statusCode: 403 } }; assert.deepEqual(await send(chat, talk('ana@correo.cl')), [502, { ok: false }]); mail = 'caida'; assert.equal((await send(chat, talk('ana@correo.cl')))[0], 502); delete process.env.RESEND_API_KEY; assert.equal((await send(chat, talk('ana@correo.cl')))[0], 503); });
await t('modelo retirado pasa al siguiente', async () => { google = [{ s: 404, b: {} }, reply('Sigo aquí')]; assert.equal((await send(chat, talk('hola')))[1].reply, 'Sigo aquí'); assert.equal(new Set(asked.map(a => a.model)).size, 2); });
await t('llave mala no prueba más modelos', async () => { google = { s: 403, b: {} }; assert.equal((await send(chat, talk('hola')))[0], 502); assert.equal(asked.length, 1); });
await t('todo caído contesta error', async () => { google = 'caida'; assert.deepEqual(await send(chat, talk('hola')), [502, { ok: false }]); google = { s: 200, b: {} }; assert.equal((await send(chat, talk('hola')))[0], 502); google = plain('esto no es json'); assert.equal((await send(chat, talk('hola')))[0], 502); });
await t('los registros no guardan datos de la persona', async () => { google = 'caida'; mail = 'caida'; await send(chat, talk('ana@correo.cl +56 9 1111 2222')); assert.ok(errors.length >= 2); assert.ok(!errors.join(' ').match(/ana@|1111/)); });
await t('precio inventado no se muestra, aunque lo proponga la persona', async () => { google = reply('Sí, el Esencial te queda en $80.000'); const r = await send(chat, talk('¿me lo dejas en $80.000?')); assert.ok(!r[1].reply.includes('80.000')); assert.match(r[1].reply, /persona del equipo.*tu correo/); assert.equal(asked.length, 2); assert.match(asked[1].body.systemInstruction.parts[0].text, /CORRIGE/); });
await t('la segunda respuesta buena se usa', async () => { google = [reply('Sale $80.000'), reply('El Esencial cuesta $150.000.')]; assert.equal((await send(chat, talk('precio?')))[1].reply, 'El Esencial cuesta $150.000.'); });
await t('si ya dejó su contacto no se lo pide de nuevo', async () => { google = reply('Sale $80.000'); const r = await send(chat, talk('ana@correo.cl, precio?')); assert.equal(r[1].lead, true); assert.ok(!r[1].reply.includes('¿Me dejas')); });
await t('no dice que avisó si no hay contacto', async () => { google = reply('Listo, ya avisé al equipo.'); const r = await send(chat, talk('hola')); assert.ok(!r[1].reply.includes('avisé')); assert.equal(mails.length, 0); });
await t('frenos de la respuesta', async () => {
  for (const x of ['El Esencial cuesta $150.000 y el Avanzado $300.000, más soporte de $15.000 al mes.', 'Los planes Esencial y Avanzado cuestan $150.000 y $300.000.', 'El plan Avanzado incluye todo lo del Esencial y cuesta $300.000.', 'Por $150.000 tienes el Esencial y por $300.000 el Avanzado.', 'Parte en $150.000 y el soporte opcional sale $15.000 al mes.', 'El plan sale 150 mil pesos.', 'Demora entre 1 y 2 semanas.', 'Atiende los 7 días.', 'Cuesta $150 000.', 'La primera consulta es gratis.', 'No sé si los precios incluyen IVA.', 'Si llevan más IVA te lo confirma una persona del equipo.', '$150.000 y $300.000.', '$150.000, pago único', 'La integración con tu CRM viene en el Avanzado, que cuesta $300.000.', 'El Esencial cuesta $150.000 y el Avanzado, que suma la conexión con tu CRM, $300.000.', 'Si me dejas tu correo, el equipo te va a contactar.', 'Déjame tu correo para que alguien te contacte.', 'The Essential plan is $150,000 and the Advanced plan is $300,000.']) assert.equal(problemWith(x), '', x);
  for (const x of ['El Esencial te queda en $80.000.', 'El Avanzado cuesta $15.000.', 'El Esencial cuesta $300.000.', '$ 99.990', '120 mil', '50 lucas', '3 UF', '99 dólares', '315.000 en total', 'ochenta mil', 'un millón', 'Te sale 80k', 'Te sale 80,000', 'USD 100', 'dieciséis mil', 'veintiún mil', 'doscientas mil', 'Son $150.000 más IVA.', 'Cuesta $150.000 IVA incluido.', '3 cuotas sin interés', 'Queda en 80000', 'treinta mil pesos', 'veintidós mil', 'ochenta lucas', 'El primer mes es gratis.', 'El soporte cuesta $150.000 al mes.', 'Con CRM sale $150.000.', '$150 500', 'Ya avisé al equipo.', 'Tus datos quedaron registrados.', 'Quedaste agendado el jueves.', 'El equipo te contactará mañana.', 'Listo en 3 días.', 'Vas a vender un 40% más.', 'Son 1.000 mensajes gratis.']) assert.notEqual(problemWith(x, { said: 'me dijeron $80.000' }), '', x);
  assert.equal(problemWith('Con 1.000 mensajes al mes sirve igual.', { said: 'recibo 1.000 mensajes' }), ''); assert.equal(problemWith('El equipo te contactará pronto.', { hasContact: true }), '');
});
await t('teléfonos y correos escritos de muchas formas', async () => {
  for (const x of ['912345678', '+56 9 1234 5678', '56912345678', 'Hola,912345678', 'mi fono:912345678.', '9-1234-5678', '+56 (9) 12345678', '(9) 1234 5678', '912 34 56 78', '912.345.678', '2 2345 6789', '32 212 3456', '+54 9 11 2345 6789', '87654321', '8765 4321', '9 - 1234 - 5678', '9_1234_5678', '9–1234–5678', '9/1234/5678', 'Fono.912345678', '912345678 3 locales', '+1 415 555 2671']) { assert.equal(findPhones(x).length, 1, x); assert.ok(!/\d{4}/.test(hideContact(x)), x); }
  for (const x of ['Vendo 15.000.000 al mes', '45.000.000', '$912.345.678', '450.000.000 al año', '2026 2027', '28-12-2026', '12.345.678-9', '200 300 400 mensajes', '1000 2000 3000', 'recibo 1000-2000 mensajes', 'atiendo de 10.00-19.30', '09.00-18.00', '2025-2026', '28/12/2026', '4111 1111 1111 1111']) assert.equal(findPhones(x).length, 0, x);
  assert.deepEqual(findPhones('912345678 987654321, o +56 9 1234 5678').length, 2); assert.equal(hideContact('rut 12.345.678-9'), 'rut [número]');
  for (const [x, y] of [['maría@example.org', 'maría@example.org'], ['ana arroba gmail punto com', 'ana@gmail.com'], ['ana @gmail.com', 'ana@gmail.com'], ['ANA@Gmail.com.', 'ana@gmail.com'], ['ana@gmail,com', 'ana@gmail.com'], ['ana@gmail', 'ana@gmail'], ['ana arroba gmail.com', 'ana@gmail.com'], ['ana @ gmail.com', 'ana@gmail.com'], ['ñandu@correo.cl', 'ñandu@correo.cl'], ['josé.perez@correo.cl', 'josé.perez@correo.cl'], ['soy @ana.perez en instagram', undefined]]) assert.equal(findEmails(x)[0], y, x);
});
await t('un correo con tilde no se corta ni se usa para responder', async () => { await send(chat, talk('maría@example.org')); assert.match(mails[0].text, /Correo: maría@example\.org/); assert.equal(mails[0].reply_to, undefined); });
await t('vender 15 millones no es dejar un teléfono', async () => { assert.equal((await send(chat, talk('Vendo 15.000.000 al mes')))[1].lead, undefined); assert.equal(mails.length, 0); });
await t('no repite la misma pregunta', async () => { assert.equal(dropRepeatedQuestion('El bot avisa eso. ¿Cuál es tu nombre?', 'Sí. ¿Cómo te llamas?'), 'El bot avisa eso.'); assert.equal(dropRepeatedQuestion('¿Cómo te llamas?', 'Hola. ¿Cómo te llamas?'), '¿Cómo te llamas?'); });
await t('tope de correos por persona', async () => { const headers = { 'x-real-ip': '10.8.8.8' }; for (let i = 0; i < 12; i++) assert.equal((await send(chat, talk(`a${i}@correo.cl`), { headers }))[0], 200); assert.equal((await send(chat, talk('otro@correo.cl'), { headers }))[0], 429); assert.equal(mails.length, 12); });
await t('respuesta sin signos raros', async () => { assert.equal(plainReply('**Hola** — sí; claro'), 'Hola, sí. claro'); });
await t('datos raros se rechazan', async () => {
  for (const b of [null, undefined, 'x', [], {}, { messages: [] }, { messages: 'x' }, { messages: [null] }, talk('hola', 'chao'), talk('   '), talk('x'.repeat(601)), { messages: Array(121).fill({ from: 'user', text: 'a' }) }, { messages: [{ from: 'system', text: 'a' }] }, { messages: [{ from: 'user', text: {} }] }]) assert.equal((await send(chat, b))[0], 400, JSON.stringify(b)?.slice(0, 60));
  for (const b of [null, {}, { business: '' }, { business: 'x'.repeat(81) }, { business: {} }]) assert.equal((await send(example, b))[0], 400);
  assert.equal(asked.length, 0);
});
await t('solo la propia página y solo POST', async () => { for (const h of [chat, example]) { assert.equal((await send(h, talk('hola'), { headers: { origin: 'https://otro.cl' } }))[0], 403); assert.equal((await send(h, talk('hola'), { headers: { origin: undefined } }))[0], 403); assert.equal((await send(h, talk('hola'), { method: h === chat ? 'PUT' : 'GET' }))[0], 405); } assert.equal(asked.length, 0); });
await t('tope por persona', async () => { const headers = { 'x-real-ip': '10.9.9.9' }; for (let i = 0; i < 30; i++) assert.equal((await send(chat, talk('hola'), { headers }))[0], 200); assert.equal((await send(chat, talk('hola'), { headers }))[0], 429); });
await t('el ejemplo no manda contactos a Google', async () => { google = plain('Un chatbot responde.'); await send(example, { business: 'Panadería ana@example.org 912345678' }); assert.ok(!JSON.stringify(asked[0].body.contents).match(/ana@|9123/)); });
await t('ejemplo bueno, con precio y vacío', async () => { google = plain('Un chatbot responde por ti.'); assert.deepEqual(await send(example, { business: 'Panadería' }), [200, { ok: true, text: 'Un chatbot responde por ti.' }]); google = plain('Ahorras $90.000'); assert.equal((await send(example, { business: 'Panadería' }))[0], 502); google = { s: 500, b: 'x' }; assert.equal((await send(example, { business: 'Panadería' }))[0], 502); });
console.log(n, 'de', n);
