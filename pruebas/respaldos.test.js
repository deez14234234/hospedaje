// Pruebas de la Fase 6: respaldos manuales, automáticos, limpieza y carpeta no disponible.
const path = require('path');
const fs = require('fs');
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { DatabaseSync } = require('node:sqlite');

// Carpetas temporales dentro del proyecto (no se toca la carpeta real de respaldos)
const TMP = path.join(__dirname, '..', 'prueba-tmp', `respaldos-test-${process.pid}`);
const LOCAL = path.join(TMP, 'local');
const USB = path.join(TMP, 'usb');
process.env.HOTEL_RESPALDOS_LOCAL = LOCAL;

const { levantar } = require('./ayuda');
const { fijarReloj } = require('../src/tiempo');
const respaldos = require('../src/respaldos');

let s, admin, recep;

before(async () => {
  fs.rmSync(TMP, { recursive: true, force: true });
  s = await levantar();
  admin = await s.admin();
  recep = await s.recepcionista(admin);
});
after(() => {
  fijarReloj(null);
  s.cerrar();
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('"Respaldar ahora" crea una copia válida (solo el admin)', async () => {
  fijarReloj('2026-05-01 09:00:00');
  let r = await recep('POST', '/api/config/respaldos', {});
  assert.strictEqual(r.estado, 403);
  r = await admin('POST', '/api/config/respaldos', {});
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  assert.strictEqual(path.dirname(r.cuerpo.archivo), LOCAL, 'sin carpeta configurada, usa la local');
  assert.strictEqual(path.basename(r.cuerpo.archivo), 'hotel_2026-05-01_090000.db');

  const copia = new DatabaseSync(r.cuerpo.archivo, { readOnly: true });
  assert.strictEqual(copia.prepare('SELECT COUNT(*) n FROM usuarios').get().n, 2);
  assert.strictEqual(copia.prepare('SELECT COUNT(*) n FROM habitaciones').get().n, 22);
  copia.close();

  r = await admin('GET', '/api/config/respaldos');
  assert.strictEqual(r.cuerpo.lista.length, 1);
  assert.strictEqual(r.cuerpo.ultimo, '2026-05-01 09:00:00');
  assert.strictEqual(r.cuerpo.error, '');
});

test('carpeta configurada (USB) y se guardan solo los últimos N', async () => {
  let r = await admin('PUT', '/api/config', { carpeta_respaldos: 'respaldos' });
  assert.strictEqual(r.estado, 400, 'debe ser una ruta completa');
  r = await admin('PUT', '/api/config', { carpeta_respaldos: USB, respaldos_a_guardar: 3 });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));

  for (let i = 1; i <= 5; i++) {
    fijarReloj(`2026-05-0${i + 1} 23:00:00`);
    r = await admin('POST', '/api/config/respaldos', {});
    assert.strictEqual(path.dirname(r.cuerpo.archivo), USB);
  }
  const archivos = fs.readdirSync(USB).sort();
  assert.deepStrictEqual(archivos, ['hotel_2026-05-04_230000.db', 'hotel_2026-05-05_230000.db', 'hotel_2026-05-06_230000.db']);
});

test('si el USB no está conectado, guarda en la carpeta local y avisa', async () => {
  fs.rmSync(USB, { recursive: true, force: true });
  fs.writeFileSync(USB, 'esto no es una carpeta'); // simula que la carpeta no se puede usar
  fijarReloj('2026-05-07 10:00:00');
  let r = await admin('POST', '/api/config/respaldos', {});
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  assert.strictEqual(path.dirname(r.cuerpo.archivo), LOCAL);
  assert.match(r.cuerpo.aviso, /no está disponible/);
  r = await admin('GET', '/api/config/respaldos');
  assert.match(r.cuerpo.error, /no está disponible/, 'el aviso queda visible en Configuración');
  fs.rmSync(USB, { force: true });
  await admin('PUT', '/api/config', { carpeta_respaldos: '' });
});

test('respaldo automático: una vez al día a la hora indicada', async () => {
  const db = s.db;
  await admin('PUT', '/api/config', { hora_respaldo: '23:00' });
  db.prepare("UPDATE config SET valor = '2026-06-01 09:00:00' WHERE clave = 'ultimo_respaldo'").run();
  db.prepare("UPDATE config SET valor = '' WHERE clave = 'ultimo_respaldo_auto'").run();

  fijarReloj('2026-06-01 22:59:00');
  assert.strictEqual(respaldos.revisarAutomatico(db), null, 'todavía no es la hora');
  fijarReloj('2026-06-01 23:00:00');
  const r = respaldos.revisarAutomatico(db);
  assert.ok(r && r.archivo, 'a las 23:00 se respalda');
  fijarReloj('2026-06-01 23:30:00');
  assert.strictEqual(respaldos.revisarAutomatico(db), null, 'solo una vez por día');
  fijarReloj('2026-06-02 12:00:00');
  assert.strictEqual(respaldos.revisarAutomatico(db), null, 'al día siguiente espera a las 23:00');
  fijarReloj('2026-06-02 23:05:00');
  assert.ok(respaldos.revisarAutomatico(db).archivo);
});

test('si la PC estuvo apagada a la hora del respaldo, se respalda al encender', async () => {
  const db = s.db;
  fijarReloj('2026-06-05 08:00:00'); // último respaldo: 02/06 23:05 (más de 24 h)
  const r = respaldos.revisarAutomatico(db);
  assert.ok(r && r.archivo);
  fijarReloj('2026-06-05 08:01:00');
  assert.strictEqual(respaldos.revisarAutomatico(db), null);
});

test('limpieza: nunca borra archivos que no son respaldos del sistema', () => {
  const c = path.join(TMP, 'limpieza');
  fs.mkdirSync(c, { recursive: true });
  for (const f of ['hotel_2026-01-01_100000.db', 'hotel_2026-01-02_100000.db', 'hotel_2026-01-03_100000.db', 'fotos.zip', 'hotel.db']) fs.writeFileSync(path.join(c, f), 'x');
  assert.strictEqual(respaldos.limpiarAntiguos(c, 1), 2);
  assert.deepStrictEqual(fs.readdirSync(c).sort(), ['fotos.zip', 'hotel.db', 'hotel_2026-01-03_100000.db']);
});
