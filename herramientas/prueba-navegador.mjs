// PRUEBA EN NAVEGADOR (opcional, para técnicos): recorre el sistema en Microsoft Edge sin ventana,
// con una base de datos temporal (NO toca los datos reales). Guarda capturas en prueba-tmp\.
//
// Cómo ejecutarla (PowerShell, en la carpeta del sistema, con el sistema real CERRADO o en otro puerto):
//   $env:HOTEL_DB='D:\hotel\prueba-tmp\h.db'; $env:PUERTO='3999'; $env:HOTEL_RESPALDOS_LOCAL='D:\hotel\prueba-tmp\resp-nav'
//   Start-Process node\node.exe servidor.js -WindowStyle Hidden
//   Start-Process 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe' '--headless=new','--remote-debugging-port=9333','--user-data-dir=D:\hotel\prueba-tmp\edge','about:blank'
//   node\node.exe herramientas\prueba-navegador.mjs
// (La base temporal debe ser nueva: borre prueba-tmp antes de cada ejecución.)
import fs from 'node:fs';

const PUERTO_CDP = 9333;
const BASE = 'http://localhost:3999';
const SALIDA = new URL('../prueba-tmp', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
fs.mkdirSync(SALIDA, { recursive: true });
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

let lista;
for (let i = 0; i < 40; i++) {
  try { lista = await (await fetch(`http://127.0.0.1:${PUERTO_CDP}/json/list`)).json(); if (lista.find((x) => x.type === 'page')) break; } catch {}
  await esperar(250);
}
const pagina = lista.find((x) => x.type === 'page');
const ws = new WebSocket(pagina.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));

let n = 0;
const pendientes = new Map();
const errores = [];
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pendientes.has(m.id)) { pendientes.get(m.id)(m); pendientes.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errores.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errores.push(m.params.args.map((a) => a.value || a.description).join(' '));
});
const cmd = (method, params = {}) => new Promise((r) => { const id = ++n; pendientes.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
async function ev(expr) {
  const r = await cmd('Runtime.evaluate', { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true });
  if (r.result.exceptionDetails) throw new Error(`Falló en la página: ${r.result.exceptionDetails.exception?.description}\n${expr}`);
  return r.result.result.value;
}
async function foto(nombre) {
  const r = await cmd('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${SALIDA}/${nombre}.png`, Buffer.from(r.result.data, 'base64'));
}
async function esperarA(cond, desc) {
  for (let i = 0; i < 40; i++) { if (await ev(`return !!(${cond})`)) return; await esperar(150); }
  await foto('error');
  const texto = await ev(`return document.body.innerText.slice(0, 1500)`);
  console.log('TEXTO DE LA PÁGINA:\n', texto, '\nERRORES:', errores);
  throw new Error(`No ocurrió: ${desc}`);
}

// Ayudas dentro de la página
const AYUDA = `
  window.__poner = (el, v) => { el.value = v; el.dispatchEvent(new Event('input', {bubbles:true})); el.dispatchEvent(new Event('change', {bubbles:true})); };
  window.__boton = (texto, raiz = document) => [...raiz.querySelectorAll('button')].find(b => b.textContent.trim().startsWith(texto));
`;

await cmd('Runtime.enable');
await cmd('Page.enable');
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
await cmd('Page.navigate', { url: BASE });
await esperarA(`document.querySelector('input[name=usuario]')`, 'pantalla de login');
await ev(AYUDA);
await foto('0-login');

// Login + cambio de contraseña obligatorio
await ev(`__poner(document.querySelector('input[name=usuario]'), 'admin'); __poner(document.querySelector('input[name=clave]'), 'admin'); __boton('Ingresar').click();`);
await esperarA(`document.querySelectorAll('input[type=password]').length === 3`, 'pantalla de cambio de contraseña');
await ev(`const p = document.querySelectorAll('input[type=password]'); __poner(p[0], 'admin'); __poner(p[1], 'clave123'); __poner(p[2], 'clave123'); __boton('Cambiar contraseña', document.querySelector('form')).click();`);
// v1.1: pantalla obligatoria del código de recuperación
await esperarA(`__boton('Crear mi código')`, 'pantalla del código de recuperación');
await ev(`__boton('Crear mi código').click();`);
await esperarA(`document.querySelector('.codigo-rec-valor')`, 'código mostrado');
const codigoRec = await ev(`return document.querySelector('.codigo-rec-valor').textContent`);
await foto('0b-codigo-recuperacion');
await ev(`const c = document.querySelector('.codigo-rec input[type=checkbox]'); c.click();`);
await ev(`__boton('Continuar').click();`);
console.log('CÓDIGO DE RECUPERACIÓN MOSTRADO:', codigoRec);
await esperarA(`document.querySelectorAll('button.hab').length === 22`, 'tablero con 22 habitaciones');
await foto('1-tablero');

// Check-in desde el tablero: clic en 101 -> "Hacer check-in"
await ev(`[...document.querySelectorAll('button.hab')].find(b => b.querySelector('.hab-num').textContent === '113').click();`);
await esperarA(`document.querySelector('dialog[open]')`, 'ventana de la habitación');
await ev(`__boton('Hacer check-in', document.querySelector('dialog[open]')).click();`);
await esperarA(`document.querySelector('.checkin') && document.querySelector('.hab.elegida')`, 'pantalla de check-in con habitación elegida');
await ev(AYUDA);

// Buscar un documento inexistente y presionar Enter -> pasa al formulario
await ev(`const b = document.querySelector('input.buscador'); __poner(b, '12345678'); b.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', bubbles:true}));`);
await esperarA(`document.querySelector('.form-huesped input').value === '12345678'`, 'documento pasado al formulario');
await ev(`
  const ins = document.querySelectorAll('.form-huesped input');
  __poner(ins[1], 'Juan Prueba Navegador');
  __poner(ins[3], '987654321');
  __poner(ins[4], 'Arequipa'); // orden: documento, nombre, nacionalidad, teléfono, procedencia, correo
  // 2 personas, 2 noches
  __boton('+', document.querySelectorAll('.contador')[0]).click();
  __boton('+', document.querySelectorAll('.contador')[1]).click();
`);
await esperarA(`document.querySelectorAll('.contador-valor')[0].textContent === '2'`, 'contador de personas');
// Agregar acompañante y adelanto
await ev(`__boton('+ Agregar acompañante').click();`);
await esperarA(`document.querySelectorAll('.form-huesped').length === 2`, 'formulario de acompañante');
await ev(`
  const f = document.querySelectorAll('.form-huesped')[1].querySelectorAll('input');
  __poner(f[0], '87654321'); __poner(f[1], 'María Acompañante');
  const ad = [...document.querySelectorAll('input[type=number]')].find(i => i.placeholder === '0.00');
  __poner(ad, '50');
`);
await esperar(300);
await ev(`window.scrollTo(0, 0)`);
await foto('2a-checkin-titular');
// Misma pantalla en un monitor grande (1920×1080) y en uno chico (1024×768)
await cmd('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
await esperar(300);
await foto('2c-checkin-1920');
await cmd('Emulation.setDeviceMetricsOverride', { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false });
await esperar(300);
await foto('2d-checkin-1024');
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
await esperar(200);
await ev(`window.scrollTo(0, document.body.scrollHeight)`);
await esperar(200);
await foto('2-checkin');
const resumen = await ev(`return document.querySelector('.res-cuerpo').textContent`);
await ev(`window.print = () => {};`); // en la prueba no se abre el diálogo de impresión real
await ev(`__boton('Registrar check-in').click();`);
await esperarA(`location.hash === '#/tablero' && document.querySelectorAll('button.hab.ocupada').length === 1`, 'check-in registrado y habitación ocupada');
// v1.1: se muestra el ticket numerado del check-in
await esperarA(`document.querySelector('dialog[open] .tk-vista')`, 'ticket de check-in');
const ticketIngreso = await ev(`return document.querySelector('.tk-numero').textContent`);
await foto('3b-ticket-checkin');
// Vista de impresión en 80 mm
await ev(`__boton('Imprimir otra vez', document.querySelector('dialog[open]')).click();`);
await cmd('Emulation.setEmulatedMedia', { media: 'print' });
await cmd('Emulation.setDeviceMetricsOverride', { width: 420, height: 900, deviceScaleFactor: 1, mobile: false });
await esperar(200);
await foto('3c-ticket-impreso-80mm');
await cmd('Emulation.setEmulatedMedia', { media: '' });
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
await esperar(1600);
await ev(`__boton('Cerrar', document.querySelector('dialog[open]')).click();`);
await esperarA(`!document.querySelector('dialog[open]')`, 'ticket cerrado');
console.log('TICKET DE INGRESO:', ticketIngreso);
await esperar(300);
await foto('3-tablero-ocupada');

// Abrir la ficha, registrar un pago parcial por Yape (S/ 20)
await ev(`document.querySelector('button.hab.ocupada').click();`);
await esperarA(`document.querySelector('dialog[open]') && __boton('Registrar pago', document.querySelector('dialog[open]'))`, 'ficha de la estadía');
await foto('4-ficha');
await ev(`__boton('Registrar pago', document.querySelector('dialog[open]')).click();`);
await esperarA(`document.querySelectorAll('dialog[open]').length === 2`, 'ventana de pago');
await ev(`const d = [...document.querySelectorAll('dialog[open]')].pop(); __poner(d.querySelector('input[type=number]'), '20'); __poner(d.querySelector('select'), 'yape'); __boton('Registrar pago', d.querySelector('.dlg-pie')).click();`);
await esperarA(`document.querySelectorAll('dialog[open]').length === 1 && document.querySelector('dialog[open]').textContent.includes('S/ 70.00')`, 'ficha reabierta con S/ 70 pagados');
await foto('4b-ficha-con-pago');

// Check-out
await ev(`__boton('Check-out', document.querySelector('dialog[open]')).click();`);
await esperarA(`document.querySelectorAll('dialog[open]').length === 2 && document.querySelector('.desglose')`, 'ventana de check-out');
await foto('5-checkout');
const saldo = await ev(`return document.querySelector('.saldo').textContent`);
await ev(`const d = [...document.querySelectorAll('dialog[open]')].pop(); __boton('Confirmar check-out', d).click();`);
// v1.1: ticket de salida
await esperarA(`document.querySelector('dialog[open] .tk-vista')`, 'ticket de check-out');
await esperar(200);
await foto('5b-ticket-checkout');
const ticketSalida = await ev(`return document.querySelector('.tk-numero').textContent`);
console.log('TICKET DE SALIDA:', ticketSalida);
await ev(`__boton('Cerrar', document.querySelector('dialog[open]')).click();`);
await esperarA(`document.querySelectorAll('dialog[open]').length === 0 && document.querySelectorAll('button.hab.limpieza').length === 1`, 'check-out hecho y habitación en limpieza');

// Pantalla de huéspedes
await ev(`location.hash = '#/huespedes'`);
await esperarA(`document.querySelectorAll('tr.clic').length >= 2`, 'lista de huéspedes');
await foto('6-huespedes');
await ev(`document.querySelector('tr.clic').click();`);
await esperarA(`document.querySelector('dialog[open] .form-huesped')`, 'ficha del huésped');
await esperar(200);
await foto('6b-ficha-huesped');
await ev(`document.querySelectorAll('dialog').forEach(d => d.remove());`);

// Caja: efectivo 50 (adelanto) + 20 (check-out) = 70, Yape 20, total 90. Cerrar contando S/ 70.
await ev(`location.hash = '#/caja'`);
await esperarA(`document.querySelector('table.totales-caja')`, 'pantalla de caja');
await ev(AYUDA);
const totalCaja = await ev(`return document.querySelector('table.totales-caja tr.total').textContent`);
await foto('7-caja');
await ev(`__poner([...document.querySelectorAll('.cierre-form input')][0], '70'); __boton('Cerrar caja', document.querySelector('.cierre-form')).click();`);
await esperarA(`document.querySelector('dialog[open]')`, 'confirmación de cierre');
await ev(`__boton('Sí, cerrar caja', document.querySelector('dialog[open]')).click();`);
await esperarA(`document.querySelector('dialog[open] .doc-cierre')`, 'detalle del cierre');
await esperar(300);
await foto('8-cierre');
const cierre = await ev(`return document.querySelector('dialog[open] .doc-cierre').innerText.slice(0, 600)`);
console.log('TOTAL CAJA:', totalCaja, '\nCIERRE:\n', cierre);

// Simular la impresión: se reemplaza window.print y se muestra la página "como impresa"
await ev(`window.print = () => {}; __boton('Imprimir', document.querySelector('dialog[open]')).click();`);
await cmd('Emulation.setEmulatedMedia', { media: 'print' });
await esperar(300);
await foto('9-impresion');
await cmd('Emulation.setEmulatedMedia', { media: '' });

// Reportes: resumen de hoy, ocupación, ingresos y descarga de Excel
await ev(`document.querySelectorAll('dialog').forEach(d => d.remove()); location.hash = '#/reportes'`);
await esperarA(`document.querySelector('.kpis') && document.querySelector('.subtitulo-rep')`, 'pantalla de reportes');
await ev(AYUDA);
await foto('10-reportes-ocupacion');
await ev(`__boton('Ingresos', document.querySelector('.pestanas')).click();`);
await esperarA(`document.querySelector('.subtitulo-rep') && document.querySelector('.subtitulo-rep').textContent.includes('pago')`, 'reporte de ingresos');
await esperar(200);
await foto('11-reportes-ingresos');
fs.mkdirSync(`${SALIDA}/descargas`, { recursive: true });
await cmd('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: `${SALIDA.replace(/\//g, '\\')}\\descargas` });
await ev(`__boton('Exportar a Excel').click();`);
for (let i = 0; i < 30 && !fs.readdirSync(`${SALIDA}/descargas`).some((f) => f.endsWith('.xlsx')); i++) await esperar(200);
console.log('DESCARGAS:', fs.readdirSync(`${SALIDA}/descargas`));
const kpis = await ev(`return document.querySelector('.kpis').innerText.replace(/\\n/g, ' | ')`);
console.log('KPIS:', kpis);

// Configuración: Respaldar ahora
await ev(`location.hash = '#/config'`);
await esperarA(`document.querySelector('.config') && __boton('Respaldar ahora')`, 'pantalla de configuración');
await ev(AYUDA);
await ev(`__boton('Respaldar ahora').click();`);
await esperarA(`document.querySelector('.config details summary') && /\\(1\\)/.test(document.querySelector('.config details summary').textContent)`, 'respaldo creado y listado');
await esperar(300);
await foto('12-config');
await ev(`window.scrollTo(0, document.body.scrollHeight)`);
await esperar(200);
await foto('13-config-red');

// Bitácora con nombres en español
await ev(`location.hash = '#/bitacora'`);
await esperarA(`document.querySelectorAll('tbody tr').length > 5`, 'bitácora');
const acciones = await ev(`return [...new Set([...document.querySelectorAll('tbody tr td:nth-child(3)')].map(td => td.textContent))].join(', ')`);
console.log('ACCIONES EN BITÁCORA:', acciones);

console.log(JSON.stringify({ resumen, saldo, errores }, null, 2));
ws.close();
process.exit(errores.length ? 1 : 0);
