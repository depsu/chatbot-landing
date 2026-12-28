// La portada en Chromium y WebKit, con la API simulada. Corre en el PC, nunca en el Mac.
// Uso, PC_SOLO=1 pc-correr "node pruebas/formulario-pagina.mjs"
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium, webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || path.join(os.homedir(), '.npm/_npx/6bcb61ec6d5aea22/node_modules/playwright-core'));
const root = path.resolve(import.meta.dirname, '../public');
const shots = path.resolve(import.meta.dirname, 'capturas'); fs.mkdirSync(shots, { recursive: true });
let form = { s: 200, b: { ok: true } }; const down = { s: 500, b: { message: 'x' } }; let chat = down; let received = []; let status = null; const on = { s: 200, b: { ok: true, active: true } };
const server = http.createServer((q, r) => {
  const url = q.url.split('?')[0];
  if (url.startsWith('/api/')) {
    // Al abrir, la página pregunta si el chat está encendido.
    if (q.method === 'GET') { if (status === 'cuelga') return; r.writeHead(status.s, { 'content-type': 'application/json' }); return r.end(typeof status.b === 'string' ? status.b : JSON.stringify(status.b)); }
    let raw = ''; q.on('data', c => raw += c).on('end', () => {
      received.push([url, raw]);
      const a = url === '/api/send-contact-form' ? form : chat;
      if (a === 'cuelga') return;
      setTimeout(() => { r.writeHead(a.s, { 'content-type': 'application/json' }); r.end(typeof a.b === 'string' ? a.b : JSON.stringify(a.b)); }, a.wait || 0);
    }); return;
  }
  const f = path.join(root, url === '/' ? 'index.html' : path.extname(url) ? url : url + '.html');
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
}).listen(0);
await new Promise(r => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
let ok = 0, bad = 0;
async function run(engine, name, size) {
  const browser = await engine.launch({ headless: true });
  const t = async (label, f, start = on) => {
    const ctx = await browser.newContext({ viewport: size, serviceWorkers: 'block' });
    await ctx.route(u => !u.href.startsWith(base), x => x.abort());
    // Las esperas de 15 segundos y de 2 minutos se acortan para no alargar la prueba.
    await ctx.addInitScript(() => { const real = window.setTimeout; window.setTimeout = (f, ms, ...a) => real(f, ms === 15000 ? 1200 : ms === 120000 ? 1500 : ms, ...a); });
    const page = await ctx.newPage(); page.setDefaultTimeout(6000); received = []; chat = down; status = start;
    try { await page.goto(base, { waitUntil: 'domcontentloaded' }); await f(page); ok++; console.log('✅', name, label); }
    catch (e) { bad++; console.log('❌', name, label, String(e.message).split('\n')[0]); await page.screenshot({ path: `${shots}/falla-${name}-${bad}.png` }).catch(() => {}); }
    await ctx.close();
  };
  const fill = async p => { await p.click('#open-modal-btn'); await p.fill('#name', 'Ana Pérez'); await p.fill('#email', 'ana@correo.cl'); await p.fill('#phone', '+56 9 1111 2222'); };
  const failed = async (p, shot) => {
    await p.click('#contact-form button[type=submit]');
    await p.waitForSelector('#contact-failure:not([hidden])', { timeout: 17000 });
    assert.ok(!p.url().includes('gracias'), 'no va a gracias');
    assert.equal(await p.inputValue('#email'), 'ana@correo.cl');
    assert.ok(await p.isEnabled('#contact-form button[type=submit]'));
    const wa = p.locator('#contact-whatsapp'); await wa.scrollIntoViewIfNeeded(); await p.waitForTimeout(350);
    // Lo que está encima del botón de verdad es el botón, no el círculo del chat.
    assert.ok(await wa.evaluate(e => { const b = e.getBoundingClientRect(); return b.bottom <= innerHeight && document.elementFromPoint(b.right - 12, b.bottom - 8) === e; }), 'el botón de WhatsApp se puede tocar');
    if (shot) await p.screenshot({ path: `${shots}/${name}-${shot}.png` });
    await wa.evaluate(e => { e.addEventListener('click', x => x.preventDefault()); }); await wa.click();
    const text = new URL(await wa.getAttribute('href')).searchParams.get('text');
    for (const x of ['Ana Pérez', 'ana@correo.cl', '+56 9 1111 2222', 'automatizaweb.cl']) assert.ok(text.includes(x), x);
  };
  await t('envía y va a gracias', async p => { form = { s: 200, b: { ok: true } }; await fill(p); await p.click('#contact-form button[type=submit]'); await p.waitForURL('**/gracias'); assert.deepEqual(JSON.parse(received[0][1]), { name: 'Ana Pérez', email: 'ana@correo.cl', phone: '+56 9 1111 2222' }); });
  await t('el correo rebota', async p => { form = { s: 502, b: { ok: false } }; await fill(p); await failed(p, 'rebota'); });
  await t('200 sin confirmar', async p => { form = { s: 200, b: { message: 'Correo enviado exitosamente.' } }; await fill(p); await failed(p); });
  await t('200 con una página de error', async p => { form = { s: 200, b: '<html>' }; await fill(p); await failed(p); });
  await t('falla y al segundo intento sale', async p => { form = { s: 502, b: { ok: false } }; await fill(p); await failed(p); form = { s: 200, b: { ok: true } }; await p.click('#contact-form button[type=submit]'); await p.waitForURL('**/gracias'); });
  await t('el servidor no contesta', async p => { form = 'cuelga'; await fill(p); await failed(p); });
  await t('chat caído lleva al formulario', async p => { await p.click('.chat-cta >> nth=0'); await p.fill('#user-input', 'Ana'); await p.click('#send-button'); const b = p.locator('#chat-messages .contact-shortcut'); await b.waitFor(); await p.waitForTimeout(350); await p.screenshot({ path: `${shots}/${name}-chat.png` }); await b.click(); await p.waitForTimeout(350); await p.fill('#name', 'Ana'); await p.click('#name'); await p.fill('#user-input', 'otra').catch(() => {}); assert.equal(await p.locator('.contact-shortcut').count(), 1); });
  for (const [label, start] of [['apagado', { s: 200, b: { ok: true, active: false } }], ['sin responder', 'cuelga'], ['con error', { s: 405, b: { message: 'x' } }], ['con una página', { s: 200, b: '<html>' }]])
    await t(`chat ${label}, sus botones abren el formulario`, async p => {
      for (const opener of ['.chat-cta >> nth=0', '.chat-cta >> nth=1', '#chat-opener']) {
        await p.click(opener); await p.waitForSelector('#contact-modal', { state: 'visible' }); await p.waitForTimeout(350); await p.fill('#name', 'Ana');
        assert.equal(await p.locator('.chat-window.open').count(), 0); await p.keyboard.press('Escape'); await p.waitForSelector('#contact-modal', { state: 'hidden' });
        assert.ok(await p.locator(opener).evaluate(e => document.activeElement === e), 'vuelve al botón');
      }
    }, start);
  await t('si ya abrió y cerró el formulario, no se vuelve a abrir solo', async p => { await p.click('.chat-cta >> nth=0'); await p.click('#open-modal-btn'); await p.waitForTimeout(350); await p.keyboard.press('Escape'); await p.waitForSelector('#contact-modal', { state: 'hidden' }); await p.waitForTimeout(3300); assert.ok(await p.isHidden('#contact-modal')); }, 'cuelga');
  await t('el botón del chat se abre con el teclado', async p => { await p.focus('#chat-opener'); await p.keyboard.press('Enter'); await p.waitForSelector('.chat-window.open'); await p.waitForTimeout(400); await p.click('#chat-close-btn'); await p.waitForFunction(() => !document.querySelector('.chat-window.open')); await p.waitForTimeout(400); await p.screenshot({ path: `${shots}/${name}-boton-chat.png` }); });
  await t('ejemplo caído lleva al formulario', async p => { await p.fill('#business-type', 'Panadería'); await p.click('#generate-description'); const b = p.locator('#feature-content .contact-shortcut'); await b.waitFor(); await b.click(); await p.waitForTimeout(350); await p.click('#name'); });
  await t('cierra mientras envía y falla', async p => { form = { s: 502, b: { ok: false }, wait: 1900 }; await fill(p); await p.click('#contact-form button[type=submit]'); await p.waitForTimeout(300); await p.click('#close-modal-btn'); await p.waitForTimeout(400); assert.ok(await p.isHidden('#contact-modal'), 'se cerró'); await p.waitForSelector('#contact-failure:not([hidden])'); await p.waitForTimeout(400); assert.ok(await p.isVisible('#contact-whatsapp')); });
  await t('no se cambia lo escrito mientras envía', async p => { form = { s: 502, b: { ok: false }, wait: 500 }; await fill(p); await p.click('#contact-form button[type=submit]'); assert.equal(await p.locator('#email').evaluate(e => e.readOnly), true); await p.waitForSelector('#contact-failure:not([hidden])'); await p.fill('#email', 'otra@correo.cl'); });
  await t('nombre en blanco no se envía', async p => { await fill(p); await p.fill('#name', '   '); await p.click('#contact-form button[type=submit]'); await p.waitForTimeout(200); assert.equal(received.length, 0); });
  await t('teclado y doble clic', async p => { chat = down; await p.fill('#business-type', 'Panadería'); await p.click('#generate-description'); const b = p.locator('#feature-content .contact-shortcut'); await b.dblclick(); await p.waitForTimeout(400); assert.ok(await p.isVisible('#name')); for (let i = 0; i < 9; i++) { await p.keyboard.press('Tab'); assert.ok(await p.evaluate(() => document.activeElement === document.body || document.querySelector('#contact-modal').contains(document.activeElement)), 'el teclado sigue en el formulario'); } await p.keyboard.press('Escape'); await p.waitForSelector('#contact-modal', { state: 'hidden' }); assert.ok(await b.evaluate(e => document.activeElement === e), 'vuelve al botón'); });
  await t('chat y ejemplo sin respuesta', async p => { chat = 'cuelga'; await p.fill('#business-type', 'Panadería'); await p.click('#generate-description'); await p.locator('#feature-content .contact-shortcut').waitFor(); chat = { s: 200, b: { candidates: [] } }; await p.click('.chat-cta >> nth=0'); await p.fill('#user-input', 'Ana'); await p.click('#send-button'); await p.locator('#chat-messages .contact-shortcut').waitFor(); });
  // El chat encendido, con respuestas simuladas.
  const say = async (p, text) => { await p.fill('#user-input', text); await p.click('#send-button'); };
  const bubbles = p => p.locator('#chat-messages .bot-bubble').allTextContents();
  await t('chat contesta y manda la conversación entera', async p => {
    chat = { s: 200, b: { ok: true, reply: 'Hola Ana.\n\n¿A qué se dedica <b>tu</b> negocio?' } }; await p.click('.chat-cta >> nth=0'); await say(p, 'Ana'); await p.waitForFunction(() => document.querySelectorAll('.bot-bubble').length === 2);
    assert.equal((await bubbles(p))[1], 'Hola Ana.\n\n¿A qué se dedica <b>tu</b> negocio?'); assert.equal(await p.locator('#chat-messages b').count(), 0);
    chat = { s: 200, b: { ok: true, lead: true, reply: 'Gracias, Ana. Ya le pasé tus datos al equipo y te van a contactar.' } }; await say(p, 'ana@correo.cl'); await p.waitForFunction(() => document.querySelectorAll('.bot-bubble').length === 3);
    const last = JSON.parse(received.at(-1)[1]); assert.deepEqual(last.messages.map(m => m.from), ['bot', 'user', 'bot', 'user']); assert.equal(last.pending, 1); assert.equal(last.messages[3].text, 'ana@correo.cl');
    await p.waitForTimeout(350); await p.screenshot({ path: `${shots}/${name}-chat-bien.png` });
    assert.ok(await p.locator('#send-button').evaluate(e => { const b = e.getBoundingClientRect(); return b.bottom <= innerHeight && b.right <= innerWidth; }), 'el botón de enviar se ve entero');
  });
  await t('lo que cuenta después de dejar su contacto sale en un solo correo', async p => {
    const later = () => received.map(([, raw]) => JSON.parse(raw)).filter(b => b.followUp); const until = async n => { for (let i = 0; i < 40 && later().length < n; i++) await p.waitForTimeout(100); };
    const talk = async (text, n) => { await say(p, text); await p.waitForFunction(n => document.querySelectorAll('.bot-bubble').length === n, n); };
    chat = { s: 200, b: { ok: true, lead: true, reply: 'Gracias.' } }; await p.click('.chat-cta >> nth=0'); await talk('ana@correo.cl', 2); await p.waitForTimeout(1900); assert.equal(later().length, 0, 'el aviso ya llevaba todo');
    chat = { s: 200, b: { ok: true, reply: 'Entiendo' } }; await talk('tengo una clínica', 3); await talk('quiero agendar horas', 4); await until(1); assert.equal(later().length, 1); assert.equal(later()[0].messages.at(-1).text, 'Entiendo'); await p.waitForTimeout(1700); assert.equal(later().length, 1);
    await talk('y recordatorios', 5); await p.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true }); document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('pagehide')); }); await until(2); await p.waitForTimeout(1700); assert.equal(later().length, 2); assert.equal(later()[1].messages.at(-2).text, 'y recordatorios');
    await talk('otro dato', 6); chat = { s: 502, b: { ok: false } }; await until(3); await p.waitForTimeout(400); chat = { s: 200, b: { ok: true } }; await p.evaluate(() => window.dispatchEvent(new Event('pagehide'))); await until(4); assert.equal(later().length, 4, 'si el correo no salió, se intenta al salir'); assert.equal(later()[3].messages.at(-2).text, 'otro dato');
  });
  await t('chat falla y al volver cuenta los mensajes sin respuesta', async p => {
    await p.click('.chat-cta >> nth=0'); await say(p, 'ana@correo.cl'); await p.locator('#chat-messages .contact-shortcut').waitFor();
    chat = { s: 200, b: { ok: true, reply: 'Listo' } }; await say(p, 'hola?'); await p.waitForFunction(() => !document.querySelector('#chat-messages .contact-shortcut')); assert.equal(JSON.parse(received.at(-1)[1]).pending, 2);
    await say(p, 'gracias'); await p.waitForFunction(() => document.querySelectorAll('.user-bubble').length === 3 && !document.querySelector('#send-button').disabled); assert.equal(JSON.parse(received.at(-1)[1]).pending, 1);
  });
  await t('ejemplo se muestra como texto', async p => { chat = { s: 200, b: { ok: true, text: 'Un <img src=x onerror=alert(1)> chatbot ayuda.' } }; await p.fill('#business-type', 'Panadería'); await p.click('#generate-description'); await p.locator('#feature-content p', { hasText: 'chatbot ayuda' }).waitFor(); assert.equal(await p.locator('#feature-content img').count(), 0); assert.deepEqual(JSON.parse(received[0][1]), { business: 'Panadería' }); });
  await browser.close();
}
const only = process.argv[2];
const jobs = [[chromium, 'chromium-celular', { width: 390, height: 664 }], [webkit, 'webkit-celular', { width: 390, height: 664 }], [chromium, 'chromium-escritorio', { width: 1280, height: 800 }], [chromium, 'chromium-chico', { width: 320, height: 520 }]];
// La API simulada guarda una sola respuesta a la vez, por eso van de a uno.
for (const j of jobs) if (!only || j[1] === only) await run(...j);
server.close(); server.closeAllConnections();
console.log(`${ok} bien, ${bad} mal`); process.exit(bad ? 1 : 0);
