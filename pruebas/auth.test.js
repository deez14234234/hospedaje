// Pruebas de la Fase 1: login, cambio de contraseña obligatorio, permisos y bitácora.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { abrir } = require('../src/db');
const { crearApp } = require('../src/app');

let servidor;
let base;

before(async () => {
  const db = abrir(':memory:');
  servidor = crearApp(db).listen(0, '127.0.0.1');
  await new Promise((r) => servidor.once('listening', r));
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(() => servidor.close());

/** Cliente que recuerda la cookie de sesión, como un navegador. */
function cliente() {
  let cookie = '';
  return async (metodo, url, datos) => {
    const op = { method: metodo, headers: {} };
    if (cookie) op.headers.Cookie = cookie;
    if (metodo !== 'GET') { op.headers['Content-Type'] = 'application/json'; op.body = JSON.stringify(datos || {}); }
    const r = await fetch(base + url, op);
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { estado: r.status, cuerpo: await r.json() };
  };
}

test('flujo completo del administrador por defecto', async () => {
  const c = cliente();

  let r = await c('GET', '/api/usuarios');
  assert.strictEqual(r.estado, 401, 'sin sesión no se puede entrar');

  r = await c('POST', '/api/auth/login', { usuario: 'admin', clave: 'mala' });
  assert.strictEqual(r.estado, 401);

  r = await c('POST', '/api/auth/login', { usuario: 'admin', clave: 'admin' });
  assert.strictEqual(r.estado, 200);
  assert.strictEqual(r.cuerpo.debe_cambiar_clave, true);

  r = await c('GET', '/api/usuarios');
  assert.strictEqual(r.estado, 403, 'debe cambiar la contraseña antes de usar el sistema');

  r = await c('POST', '/api/auth/cambiar-clave', { actual: 'admin', nueva: '123' });
  assert.strictEqual(r.estado, 400, 'contraseña muy corta');

  r = await c('POST', '/api/auth/cambiar-clave', { actual: 'admin', nueva: 'NuevaClave1' });
  assert.strictEqual(r.estado, 200);

  r = await c('GET', '/api/usuarios');
  assert.strictEqual(r.estado, 200);
  assert.strictEqual(r.cuerpo.length, 1);

  // Crear recepcionista
  r = await c('POST', '/api/usuarios', { usuario: 'maria', nombre: 'María López', rol: 'recepcion', clave: 'temporal1' });
  assert.strictEqual(r.estado, 200);
  r = await c('POST', '/api/usuarios', { usuario: 'MARIA', nombre: 'Otra', rol: 'recepcion', clave: 'temporal1' });
  assert.strictEqual(r.estado, 400, 'no se repiten usuarios (sin importar mayúsculas)');

  // No puede desactivarse a sí mismo
  r = await c('PUT', '/api/usuarios/1', { nombre: 'Administrador', rol: 'admin', activo: false });
  assert.strictEqual(r.estado, 400);

  // La bitácora registra lo ocurrido
  r = await c('GET', '/api/bitacora');
  const acciones = r.cuerpo.map((f) => f.accion);
  for (const a of ['login_fallido', 'login', 'cambiar_clave', 'usuario_crear']) {
    assert.ok(acciones.includes(a), `la bitácora debe incluir "${a}"`);
  }
});

test('la recepcionista no puede gestionar usuarios ni ver la bitácora', async () => {
  const c = cliente();
  let r = await c('POST', '/api/auth/login', { usuario: 'maria', clave: 'temporal1' });
  assert.strictEqual(r.estado, 200);
  r = await c('POST', '/api/auth/cambiar-clave', { actual: 'temporal1', nueva: 'maria2026' });
  assert.strictEqual(r.estado, 200);

  r = await c('GET', '/api/usuarios');
  assert.strictEqual(r.estado, 403);
  r = await c('GET', '/api/bitacora');
  assert.strictEqual(r.estado, 403);
  r = await c('GET', '/api/auth/yo');
  assert.strictEqual(r.cuerpo.usuario.rol, 'recepcion');
});

test('un usuario desactivado no puede ingresar', async () => {
  const admin = cliente();
  await admin('POST', '/api/auth/login', { usuario: 'admin', clave: 'NuevaClave1' });
  const lista = (await admin('GET', '/api/usuarios')).cuerpo;
  const maria = lista.find((u) => u.usuario === 'maria');
  let r = await admin('PUT', `/api/usuarios/${maria.id}`, { nombre: maria.nombre, rol: 'recepcion', activo: false, motivo: 'Ya no trabaja aquí' });
  assert.strictEqual(r.estado, 200);

  const c = cliente();
  r = await c('POST', '/api/auth/login', { usuario: 'maria', clave: 'maria2026' });
  assert.strictEqual(r.estado, 403);
});
