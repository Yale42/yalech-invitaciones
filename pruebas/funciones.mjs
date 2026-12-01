// Pruebas de funcionamiento: usa formularios y botones como un visitante y revisa el resultado.
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import path from 'node:path';

import { fileURLToPath } from 'node:url';
import os from 'node:os';
// Uso: node pruebas/funciones.mjs   (abre las páginas directo del disco; necesita google-chrome)
// Usa los formularios y botones como un visitante y revisa el resultado. Termina con «N de M pruebas pasaron».
const root = process.argv[2] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = process.argv[3] || os.tmpdir();
const port = 9338;
const chrome = spawn('google-chrome', ['--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`, '--user-data-dir=' + path.join(base, 'yalech-pruebas-invitaciones'), 'about:blank'], { stdio: 'ignore' });
let ws, id = 0; const pending = new Map();
const send = (method, params = {}, sessionId) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });

// Próximas fechas por día de la semana (0=dom), en formato yyyy-mm-dd
const plus = (iso, n) => { const d = new Date(iso + 'T12:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const next = (dow, plusWeeks = 1) => { const d = new Date(); d.setDate(d.getDate() + ((dow - d.getDay() + 7) % 7) + 7 * plusWeeks); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// Helpers que se inyectan en la página
const HELP = `
  window.__opened = [];
  window.open = (u) => { window.__opened.push(decodeURIComponent(u)); return null; };
  window.set = (sel, v) => { const el = document.querySelector(sel); el.value = v; el.dispatchEvent(new Event('input', {bubbles:true})); el.dispatchEvent(new Event('change', {bubbles:true})); };
  window.check = (sel) => { const el = document.querySelector(sel); el.checked = true; el.dispatchEvent(new Event('change', {bubbles:true})); };
  window.submit = (sel) => document.querySelector(sel).requestSubmit();
  window.txt = (sel) => document.querySelector(sel)?.textContent.trim();
  window.vis = (sel) => { const el = document.querySelector(sel); return !!el && el.checkVisibility(); };
`;

const tests = [
  ['boda/index.html?n=Familia%20L%C3%B3pez&p=4', 'Pase personal: nombre en sobre y boleto, 4 lugares', `
    ({ ok: txt('.sobre-para') === 'Familia López' && txt('.ticket-main strong') === 'Familia López' && txt('[data-pases]') === '4' && document.querySelectorAll('[name=lugares] option').length === 4, info: txt('.ticket-main strong') + ' · ' + txt('[data-pases]') + ' lugares' })`],
  ['boda/index.html?p=999', 'Pase alterado (p=999) cae en 2 lugares', `
    ({ ok: txt('[data-pases]') === '2' && document.querySelectorAll('[name=lugares] option').length === 2, info: txt('[data-pases]') })`],
  ['boda/index.html', 'El sello abre el sobre y libera la página', `
    document.querySelector('[data-abrir]').click(); await new Promise(r => setTimeout(r, 2700));
    ({ ok: !document.body.classList.contains('is-locked') && getComputedStyle(document.querySelector('.sobre')).display === 'none', info: document.body.className })`],
  ['boda/index.html', 'Cuenta regresiva corre', `
    const a = txt('[data-u=s]'); await new Promise(r => setTimeout(r, 1100)); const b = txt('[data-u=s]');
    ({ ok: +txt('[data-u=d]') > 0 && a !== b, info: txt('[data-u=d]') + ' días · ' + a + '→' + b })`],
  ['boda/index.html', 'Enlace de Google Calendar con fecha en UTC', `
    const h = document.querySelector('[data-gcal]').href; ({ ok: h.includes('dates=20270417T230000Z/20270418T090000Z'), info: decodeURIComponent(h).slice(60, 140) })`],
  ['boda/index.html', '"No podré ir" oculta lugares y comida', `
    check('[name=asiste][value=no]'); ({ ok: !vis('[name=lugares]') && !vis('[name=comida]'), info: 'ocultos' })`],
  ['boda/index.html', 'Confirmar sin nombre: error y no abre WhatsApp', `
    submit('#rsvp-form'); ({ ok: __opened.length === 0 && vis('.form-error'), info: txt('.form-error') })`],
  ['boda/index.html?n=Familia%20L%C3%B3pez&p=4', 'Confirmación abre WhatsApp con lugares, comida y mensaje', `
    set('[name=lugares]', '3'); set('[name=comida]', 'Uno vegetariano'); set('[name=mensaje]', '¡Felicidades!'); submit('#rsvp-form');
    const m = __opened[0] || ''; ({ ok: m.includes('Somos 3 de 4 lugares') && m.includes('Nombre: Familia López') && m.includes('Comida: Uno vegetariano') && m.includes('¡Felicidades!') && vis('.form-ok'), info: m.split('text=')[1]?.replace(/\\n/g,' | ') })`],
  ['boda/index.html#confirmar', 'Entrar directo a #confirmar no muestra el sobre', `
    ({ ok: document.querySelector('.sobre').classList.contains('is-gone') && !document.body.classList.contains('is-locked'), info: 'sin sobre' })`],
  ['boda/pases.html', 'Generador crea pase con enlace y mensaje de WhatsApp', `
    localStorage.removeItem('boda-pases'); set('[name=nombre]', 'Tía Lupe'); set('#pase-form [name=lugares]', '3'); submit('#pase-form');
    const wa = decodeURIComponent(document.querySelector('.pass a[href*="wa.me"]').href); const ver = document.querySelector('.pass a[aria-label^=Ver]').href;
    const u = new URL(ver); localStorage.removeItem('boda-pases');
    ({ ok: u.searchParams.get('n') === 'Tía Lupe' && u.searchParams.get('p') === '3' && wa.includes('Tienen 3 lugares reservados') && wa.includes('n=T'), info: u.search })`],
  ['xv/index.html?n=Familia%20Ortiz&p=5', 'XV: pase VIP con nombre y 5 lugares', `
    ({ ok: txt('.vip-front strong') === 'Familia Ortiz' && txt('.pass strong') === 'Familia Ortiz' && txt('.pass-num strong') === '5', info: txt('.vip-meta') })`],
  ['xv/index.html', 'XV: el pase gira y libera la página', `
    document.querySelector('button[data-abrir]').click(); await new Promise(r => setTimeout(r, 2200));
    ({ ok: !document.body.classList.contains('is-locked') && getComputedStyle(document.querySelector('[data-intro]')).display === 'none', info: 'abierta' })`],
  ['xv/index.html?n=Tía%20Lupe&p=2', 'XV: confirmación saluda a Valentina en singular', `
    set('[name=mensaje]', '¡Te quiero!'); submit('#rsvp-form'); const m = __opened[0] || '';
    ({ ok: m.includes('Hola Valentina, te confirmo:') && m.includes('Somos 2 de 2 lugares') && m.includes('¡Te quiero!'), info: m.split('text=')[1]?.replace(/\\n/g,' | ') })`],
  ['bautizo/index.html?n=Familia%20Ruiz&p=3', 'Bautizo: nombre en el telón y en el pase', `
    ({ ok: txt('.veil-title span') === 'Familia Ruiz' && txt('.pass strong') === 'Familia Ruiz' && txt('.pass-num') === '3 lugares', info: txt('.veil-title') })`],
  ['bautizo/index.html', 'Bautizo: el telón sube y libera la página', `
    document.querySelector('button[data-abrir]').click(); await new Promise(r => setTimeout(r, 1700));
    ({ ok: !document.body.classList.contains('is-locked') && getComputedStyle(document.querySelector('[data-intro]')).display === 'none', info: 'abierta' })`],
  ['bautizo/index.html', 'Bautizo: calendario con la hora de la ceremonia', `
    const h = document.querySelector('[data-gcal]').href; ({ ok: h.includes('dates=20270313T180000Z/20270314T010000Z'), info: decodeURIComponent(h).slice(60, 130) })`],
  ['cumple/index.html?n=Familia%20Garza&p=4', 'Cumple: boleto de abordaje con nombre y lugares', `
    ({ ok: txt('.boarding-name strong') === 'Familia Garza' && txt('.boarding [data-pases]') === '4', info: txt('.boarding-name strong') })`],
  ['cumple/index.html', 'Cumple: el globo revienta, sale confeti y abre', `
    document.querySelector('button[data-abrir]').click(); const conf = document.querySelectorAll('.confetti i').length; await new Promise(r => setTimeout(r, 1200));
    ({ ok: conf > 50 && !document.body.classList.contains('is-locked') && getComputedStyle(document.querySelector('[data-intro]')).display === 'none' && document.querySelectorAll('[name=lugares] option').length === 3, info: conf + ' piezas de confeti' })`],
  ['cumple/index.html?n=Familia%20Garza&p=4', 'Cumple: confirmación con saludo de la fiesta', `
    check('[name=asiste][value=no]'); submit('#rsvp-form'); const m = __opened[0] || '';
    ({ ok: m.includes('les confirmo para la fiesta de Leo') && m.includes('no podré asistir') && m.includes('Nombre: Familia Garza'), info: m.split('text=')[1]?.replace(/\\n/g,' | ') })`],
  // ---------- Posada ----------
  ['posada/index.html?n=Familia%20L%C3%B3pez&p=4', 'Posada: carta de lotería con nombre y 4 lugares', `
    ({ ok: txt('.loteria-name') === 'Familia López' && txt('.loteria [data-pases]') === '4', info: txt('.loteria-name') + ' · ' + txt('.loteria-seats') })`],
  ['posada/index.html', 'Posada: con 1 golpe no abre; con 3 se rompe, caen dulces y abre', `
    const p = document.querySelector('[data-golpe]'); p.click(); const uno = document.querySelector('[data-intro]').classList.contains('is-open');
    p.click(); p.click(); const marcas = document.querySelectorAll('.golpes .is-on').length; await new Promise(r => setTimeout(r, 1800));
    ({ ok: !uno && marcas === 3 && !document.body.classList.contains('is-locked') && getComputedStyle(document.querySelector('[data-intro]')).display === 'none', info: 'tras 1 golpe abierta=' + uno + ', marcas=' + marcas })`],
  ['posada/index.html?n=Familia%20L%C3%B3pez&p=4', 'Posada: elegir «Buñuelos» lo aparta y llega en la confirmación', `
    document.querySelector('[data-abrir]').click(); document.querySelector('[data-llevo="Buñuelos"]').click(); const sel = document.querySelector('[name=comida]').value;
    submit('#rsvp-form'); const m = __opened[0] || '';
    ({ ok: sel === 'Buñuelos' && document.querySelector('[data-llevo="Buñuelos"]').getAttribute('aria-pressed') === 'true' && m.includes('Llevo: Buñuelos') && m.includes('Somos 4 de 4'), info: m.split('text=')[1]?.replace(/\\n/g,' | ') })`],
  // ---------- Baby shower ----------
  ['baby-shower/index.html', 'Baby shower: raspar con el dedo descubre el nombre y aparece «Ver invitación»', `
    const c = document.querySelector('[data-raspa]'); const r = c.getBoundingClientRect(); let n = 0;
    const ev = (t, x, y) => c.dispatchEvent(new PointerEvent(t, { clientX: x, clientY: y, pointerId: 1, bubbles: true }));
    ev('pointerdown', r.left + 5, r.top + 5);
    for (let y = r.top + 5; y < r.bottom; y += 18) { for (let x = r.left; x <= r.right; x += 12) { ev('pointermove', x, y); n++; } }
    ev('pointerup', r.right, r.bottom);
    ({ ok: c.classList.contains('is-clear') && vis('.scratch-go'), info: n + ' movimientos; revelado=' + c.classList.contains('is-clear') })`],
  ['baby-shower/index.html', 'Baby shower: «Descubrir sin raspar» y luego abrir la invitación', `
    document.querySelector('[data-revelar]').click(); const boton = vis('.scratch-go'); document.querySelector('.scratch-go').click(); await new Promise(r => setTimeout(r, 1200));
    ({ ok: boton && !document.body.classList.contains('is-locked') && getComputedStyle(document.querySelector('[data-intro]')).display === 'none', info: 'botón visible=' + boton })`],
  ['baby-shower/index.html', 'Baby shower: talla de pañales según el apellido (con acentos y Ñ)', `
    const t = a => { set('[data-apellido]', a); return txt('[data-talla]'); };
    const r = [t('Álvarez'), t('López'), t('Ñúñez'), t('zamora'), t('123')];
    ({ ok: r[0].includes('Etapa 1') && r[1].includes('Etapa 2') && r[2].includes('Etapa 3') && r[3].includes('Etapa 4') && !r[4].includes('Etapa'), info: r.join(' / ') })`],
  ['baby-shower/index.html?n=T%C3%ADa%20Lupe&p=3', 'Baby shower: la apuesta (fecha y peso) llega en la confirmación', `
    set('[data-apuesta-dia]', '2027-04-12'); set('[data-apuesta-peso]', '3.2 kg'); submit('#rsvp-form'); const m = __opened[0] || '';
    ({ ok: m.includes('Mi apuesta: 12 de abril, 3.2 kg') && m.includes('Hola Ana y Luis') && m.includes('Somos 3 de 3'), info: m.split('text=')[1]?.replace(/\\n/g,' | ') })`],
  // ---------- Graduación ----------
  ['graduacion/index.html?n=Familia%20L%C3%B3pez&p=4', 'Graduación: pase de honor con nombre y lugares', `
    ({ ok: txt('.honor-name') === 'Familia López' && txt('.honor [data-pases]') === '4', info: txt('.honor-name') })`],
  ['graduacion/index.html', 'Graduación: el diploma se desenrolla y libera la página', `
    document.querySelector('[data-abrir]').click(); await new Promise(r => setTimeout(r, 2400));
    ({ ok: !document.body.classList.contains('is-locked') && getComputedStyle(document.querySelector('[data-intro]')).display === 'none', info: 'abierta' })`],
  ['graduacion/index.html?n=Familia%20L%C3%B3pez&p=4', 'Graduación: «Solo fiesta» llega en la confirmación', `
    check('[name=comida][value="Solo fiesta"]'); set('[name=lugares]', '2'); submit('#rsvp-form'); const m = __opened[0] || '';
    ({ ok: m.includes('Voy a: Solo fiesta') && m.includes('Somos 2 de 4') && m.includes('Hola Andrea, te confirmo'), info: m.split('text=')[1]?.replace(/\\n/g,' | ') })`],
  ['graduacion/index.html', 'Graduación: Google Calendar de la ceremonia a la fiesta (hora UTC)', `
    const h = document.querySelector('[data-gcal]').href;
    ({ ok: h.includes('dates=20270703T160000Z/20270704T080000Z'), info: decodeURIComponent(h).split('dates=')[1]?.split('&')[0] })`],
  // ---------- Bodas de oro ----------
  ['aniversario/index.html', 'Bodas de oro: el disco sale, gira y libera la página', `
    document.querySelector('[data-abrir]').click(); await new Promise(r => setTimeout(r, 2300));
    ({ ok: !document.body.classList.contains('is-locked') && getComputedStyle(document.querySelector('[data-intro]')).display === 'none', info: 'abierta' })`],
  ['aniversario/index.html?n=Familia%20L%C3%B3pez&p=99', 'Bodas de oro: pase alterado (p=99) cae en 2 lugares', `
    ({ ok: txt('.place [data-pases]') === '2' && document.querySelectorAll('[name=lugares] option').length === 2, info: txt('.place-seats') })`],
  ['aniversario/index.html?n=Familia%20L%C3%B3pez&p=4', 'Bodas de oro: la canción pedida llega en la confirmación', `
    set('[name=comida]', 'Bésame mucho'); set('[name=mensaje]', '¡Felicidades!'); submit('#rsvp-form'); const m = __opened[0] || '';
    ({ ok: m.includes('🎵 Canción: Bésame mucho') && m.includes('Hola Rosa y Ernesto') && m.includes('¡Felicidades!'), info: m.split('text=')[1]?.replace(/\\n/g,' | ') })`],
  ['aniversario/index.html?n=Familia%20L%C3%B3pez&p=4', 'Bodas de oro: «No podré» no manda canción', `
    set('[name=comida]', 'Bésame mucho'); check('[name=asiste][value=no]'); submit('#rsvp-form'); const m = __opened[0] || '';
    ({ ok: m.includes('no podré asistir') && !m.includes('Canción'), info: m.split('text=')[1]?.replace(/\\n/g,' | ') })`],

  // ---------- Revelación ----------
  ['revelacion/index.html?n=Familia%20L%C3%B3pez&p=4', 'Revelación: votar «Niña» abre, pinta el pase y marca el voto', `
    document.querySelector('[data-equipo="Niña"]').click(); await new Promise(r => setTimeout(r, 1200));
    const marcado = document.querySelector('[name=comida]:checked')?.value;
    ({ ok: !document.body.classList.contains('is-locked') && document.body.dataset.equipo === 'girl' && txt('[data-team-txt]') === 'Team Niña' && marcado === 'Niña', info: txt('[data-team-txt]') + ' · voto=' + marcado })`],
  ['revelacion/index.html?n=Familia%20L%C3%B3pez&p=4', 'Revelación: cambiar el voto al confirmar actualiza el pase y llega en el mensaje', `
    document.querySelector('[data-equipo="Niña"]').click(); check('[name=comida][value="Niño"]'); submit('#rsvp-form'); const m = __opened[0] || '';
    ({ ok: txt('[data-team-txt]') === 'Team Niño' && m.includes('Mi voto: Niño') && m.includes('Hola Mariana y Óscar'), info: m.split('text=')[1]?.replace(/\\n/g,' | ') })`],
  // ---------- Primera comunión ----------
  ['comunion/index.html?n=Familia%20L%C3%B3pez&p=4', 'Comunión: estampita con nombre y lugares', `
    ({ ok: txt('.card-name') === 'Familia López' && txt('.card [data-pases]') === '4', info: txt('.card-name') })`],
  ['comunion/index.html', 'Comunión: el vitral se abre y libera la página', `
    document.querySelector('[data-abrir]').click(); await new Promise(r => setTimeout(r, 2200));
    ({ ok: !document.body.classList.contains('is-locked') && getComputedStyle(document.querySelector('[data-intro]')).display === 'none', info: 'abierta' })`],
  ['comunion/index.html?n=Familia%20L%C3%B3pez&p=4', 'Comunión: las alergias llegan en la confirmación', `
    set('[name=comida]', 'Un niño alérgico al cacahuate'); submit('#rsvp-form'); const m = __opened[0] || '';
    ({ ok: m.includes('Alergias: Un niño alérgico al cacahuate') && m.includes('Primera Comunión de Santiago'), info: m.split('text=')[1]?.replace(/\\n/g,' | ') })`],
  // ---------- Despedida ----------
  ['despedida/index.html?n=Sof%C3%ADa%20Garc%C3%ADa&p=1', 'Despedida: pase de la squad en singular («1 lugar»)', `
    ({ ok: txt('.squad-name') === 'Sofía García' && txt('.squad-seats').startsWith('1 lugar'), info: txt('.squad-seats') })`],
  ['despedida/index.html', 'Despedida: la botella se descorcha, salen burbujas y abre', `
    document.querySelector('[data-abrir]').click(); const b = document.querySelectorAll('.bubbles i').length; await new Promise(r => setTimeout(r, 1700));
    ({ ok: b > 40 && !document.body.classList.contains('is-locked') && getComputedStyle(document.querySelector('[data-intro]')).display === 'none', info: b + ' burbujas' })`],
  ['despedida/index.html', 'Despedida: quiz con 2 de 3 bien, marca correctas e incorrectas y no deja cambiar', `
    const q = [...document.querySelectorAll('.q')];
    q[0].querySelector('[data-r=b]').click(); q[1].querySelector('[data-r=a]').click(); q[1].querySelector('[data-r=c]').click(); q[2].querySelector('[data-r=a]').click();
    const t = txt('[data-score]');
    ({ ok: t.startsWith('2 de 3') && q[1].dataset.respuesta === 'a' && !!q[1].querySelector('.is-bad') && !!q[1].querySelector('[data-r=c].is-ok'), info: t })`],
  ['despedida/index.html?n=Sof%C3%ADa%20Garc%C3%ADa&p=1', 'Despedida: la talla de playera llega a la dama de honor', `
    check('[name=comida][value=G]'); submit('#rsvp-form'); const m = __opened[0] || '';
    ({ ok: m.includes('Hola Sofía, te confirmo para la despedida de Vale') && m.includes('Talla de playera: G') && m.includes('Somos 1 de 1 lugar'), info: m.split('text=')[1]?.replace(/\\n/g,' | ') })`],
  ['despedida/index.html', 'Despedida: copiar la CLABE', `
    const b = document.querySelector('[data-copy]'); b.click(); await new Promise(r => setTimeout(r, 300));
    ({ ok: b.textContent.includes('Copiado') || b.textContent.includes('Mantén'), info: b.textContent.trim() })`],
  // ---------- Portada ----------
  ['index.html', 'Portada: 11 invitaciones en 2 carruseles con contador', `
    const n = document.querySelectorAll('.item').length; const c = [...document.querySelectorAll('.rail-count')].map(e => e.textContent);
    ({ ok: n === 11 && c.join() === '1 de 5,1 de 6', info: n + ' tarjetas; ' + c.join(', ') })`],
  ['index.html', 'Portada: «La quiero» en Posada abre el cotizador y manda el ejemplo', `
    document.querySelector('[data-ejemplo="Posada"]').click(); const abierto = vis('.cz'); document.querySelector('[data-cz-next]').click(); set('.cz [name=nombre]', 'Laura'); submit('.cz form'); const m = __opened[0] || '';
    ({ ok: abierto && m.includes('Invitación') && m.includes('Posada') && m.includes('Laura'), info: m.split('text=')[1]?.replace(/\\n/g,' | ') })`],
];

try {
  let info;
  for (let t = 0; t < 40; t++) { try { info = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); break; } catch { await sleep(250); } }
  ws = new WebSocket(info.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r));
  ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result ?? m); pending.delete(m.id); } });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Page.enable', {}, sessionId); await send('Runtime.enable', {}, sessionId);
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }, sessionId);

  let pass = 0;
  const lista = process.env.ONLY ? tests.filter(t => t[0].includes(process.env.ONLY)) : tests;
  for (const [page, name, code] of lista) {
    const [file, q] = page.split('?');
    await send('Page.navigate', { url: 'file://' + path.join(root, file) + (q ? '?' + q : '') }, sessionId);
    await sleep(1500);
    await send('Runtime.evaluate', { expression: HELP }, sessionId);
    const r = await send('Runtime.evaluate', { expression: `(async () => { ${code.trim().replace(/;?\s*\(\{/, ';return ({')} })()`, returnByValue: true, awaitPromise: true }, sessionId);
    const v = r.result?.value || { ok: false, info: r.exceptionDetails?.exception?.description || JSON.stringify(r).slice(0, 200) };
    if (v.ok) pass++;
    console.log(`${v.ok ? '✓' : '✗'} ${name}\n    ${v.info}`);
  }
  console.log(`\n${pass} de ${lista.length} pruebas pasaron`);
} finally { ws?.close(); chrome.kill(); }
