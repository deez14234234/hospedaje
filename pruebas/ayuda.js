// Ayudas para las pruebas: levanta el sistema con una base de datos en memoria (no toca la real).
const { abrir } = require('../src/db');
const { crearApp } = require('../src/app');

async function levantar() {
  const db = abrir(':memory:');
  const servidor = crearApp(db).listen(0, '127.0.0.1');
  await new Promise((r) => servidor.once('listening', r));
  const base = `http://127.0.0.1:${servidor.address().port}`;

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
      const tipo = r.headers.get('content-type') || '';
      return { estado: r.status, cuerpo: tipo.includes('json') ? await r.json() : await r.arrayBuffer() };
    };
  }

  /** Admin listo para usar (ya cambió su contraseña). */
  async function admin() {
    const c = cliente();
    await c('POST', '/api/auth/login', { usuario: 'admin', clave: 'admin' });
    await c('POST', '/api/auth/cambiar-clave', { actual: 'admin', nueva: 'admin123' });
    return c;
  }

  /** Crea una recepcionista y devuelve su cliente listo para usar. */
  async function recepcionista(adminC, usuario = 'recep') {
    await adminC('POST', '/api/usuarios', { usuario, nombre: `Recepción ${usuario}`, rol: 'recepcion', clave: 'temporal1' });
    const c = cliente();
    await c('POST', '/api/auth/login', { usuario, clave: 'temporal1' });
    await c('POST', '/api/auth/cambiar-clave', { actual: 'temporal1', nueva: 'clave12345' });
    return c;
  }

  return { db, servidor, cliente, admin, recepcionista, cerrar: () => servidor.close() };
}

module.exports = { levantar };
