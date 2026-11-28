// Pruebas de v1.1 Fase 1: descuentos con autorización, mantenimiento solo admin, código de recuperación,
// herramientas .bat protegidas, alertas, respaldo antes de actualizar la base y caja solo de ingresos.
const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { levantar } = require('./ayuda');
const { fijarReloj } = require('../src/tiempo');
const { abrir, VERSION_ACTUAL } = require('../src/db');
const rec = require('../src/recuperacion');

const TMP = path.join(__dirname, '..', 'prueba-tmp', `seguridad-${process.pid}`);
let s, admin, recep, habs;
const hab = (n) => habs.find((x) => x.numero === n);
const alertas = (tipo) => s.db.prepare('SELECT * FROM alertas WHERE tipo = ? ORDER BY id').all(tipo);

async function checkin(numero, doc, extra = {}) {
  const r = await recep('POST', '/api/estadias', {
    huesped: { nombre: `Huésped ${doc}`, tipo_doc: 'DNI', num_doc: doc }, personas: 1, habitacion_id: hab(numero).id,
    salida_prevista: '2026-03-12', ...extra,
  });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  return r.cuerpo.id;
}

before(async () => {
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(TMP, { recursive: true });
  s = await levantar();
  admin = await s.admin();
  recep = await s.recepcionista(admin);
  habs = (await recep('GET', '/api/habitaciones')).cuerpo;
});
after(() => { fijarReloj(null); s.cerrar(); fs.rmSync(TMP, { recursive: true, force: true }); });

test('bajar el total en el check-out necesita la autorización del admin', async () => {
  fijarReloj('2026-03-10 15:00:00');
  const id = await checkin('101', '50000001');
  fijarReloj('2026-03-12 11:00:00'); // 2 noches = S/ 120
  const base = { total_visto: 12000, total: 100, motivo_ajuste: 'Cliente frecuente', pagos: [{ metodo: 'efectivo', monto: 100 }] };

  let r = await recep('POST', `/api/estadias/${id}/checkout`, base);
  assert.strictEqual(r.estado, 403);
  assert.strictEqual(r.cuerpo.requiereAutorizacion, true);

  r = await recep('POST', `/api/estadias/${id}/checkout`, { ...base, autorizacion: { usuario: 'admin', clave: 'mala' } });
  assert.strictEqual(r.estado, 403, 'contraseña incorrecta');

  r = await recep('POST', `/api/estadias/${id}/checkout`, { ...base, autorizacion: { usuario: 'recep', clave: 'clave12345' } });
  assert.strictEqual(r.estado, 403, 'una recepcionista no puede autorizar');

  r = await recep('POST', `/api/estadias/${id}/checkout`, { ...base, autorizacion: { usuario: 'admin', clave: 'admin123' } });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));

  const e = (await admin('GET', `/api/estadias/${id}`)).cuerpo;
  assert.strictEqual(e.total, 10000);
  assert.strictEqual(e.autorizado_por, 1, 'queda quién autorizó');
  const bit = (await admin('GET', '/api/bitacora?texto=autorizado por')).cuerpo;
  assert.match(bit[0].detalle, /autorizado por Administrador/);
  const a = alertas('descuento');
  assert.strictEqual(a.length, 1);
  assert.strictEqual(a[0].gravedad, 'alta');
  assert.strictEqual(alertas('autorizacion_fallida').length, 0, 'los intentos fallidos van a la bitácora');
  assert.ok((await admin('GET', '/api/bitacora?texto=Intento de autorización')).cuerpo.length >= 2);
});

test('subir el total solo necesita motivo (y queda como alerta leve)', async () => {
  fijarReloj('2026-03-10 15:00:00');
  const id = await checkin('102', '50000002');
  fijarReloj('2026-03-12 11:00:00');
  const r = await recep('POST', `/api/estadias/${id}/checkout`, {
    total_visto: 12000, total: 130, motivo_ajuste: 'Consumo de frigobar', pagos: [{ metodo: 'efectivo', monto: 130 }],
  });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  assert.strictEqual(alertas('recargo')[0].gravedad, 'baja');
});

test('el admin puede bajar el total sin escribir su clave de nuevo', async () => {
  fijarReloj('2026-03-10 15:00:00');
  const id = await checkin('103', '50000003');
  fijarReloj('2026-03-12 11:00:00');
  const r = await admin('POST', `/api/estadias/${id}/checkout`, {
    total_visto: 12000, total: 110, motivo_ajuste: 'Cortesía del dueño', pagos: [{ metodo: 'efectivo', monto: 110 }],
  });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
});

test('alerta de check-out mucho antes de la salida prevista', async () => {
  fijarReloj('2026-03-10 15:00:00');
  const id = await checkin('104', '50000004', { salida_prevista: '2026-03-15' });
  fijarReloj('2026-03-11 10:00:00'); // sale 4 días antes
  const r = await recep('POST', `/api/estadias/${id}/checkout`, { total_visto: 6000, pagos: [{ metodo: 'efectivo', monto: 60 }] });
  assert.strictEqual(r.estado, 200);
  const a = alertas('checkout_anticipado');
  assert.strictEqual(a.length, 1);
  assert.match(a[0].detalle, /4 día\(s\) antes/);
  assert.strictEqual(a[0].estadia_id, id);
});

test('cambio de habitación: la recepcionista no puede mantener una tarifa más barata', async () => {
  fijarReloj('2026-03-20 15:00:00');
  const r0 = await recep('POST', '/api/estadias', {
    huesped: { nombre: 'Pareja Cambio', tipo_doc: 'DNI', num_doc: '50000005' }, personas: 2, habitacion_id: hab('121').id, salida_prevista: '2026-03-22',
  });
  const id = r0.cuerpo.id;
  let r = await recep('POST', `/api/estadias/${id}/cambiar-habitacion`, { habitacion_id: hab('113').id, tarifa: 'mantener' });
  assert.strictEqual(r.estado, 403);
  r = await recep('POST', `/api/estadias/${id}/cambiar-habitacion`, { habitacion_id: hab('113').id });
  assert.strictEqual(r.estado, 200, 'sin elegir nada, se cobra la tarifa nueva');
  const e = (await recep('GET', `/api/estadias/${id}`)).cuerpo;
  assert.strictEqual(e.tarifa_actual, 9000);
  // El admin sí puede mantener la tarifa
  r = await admin('POST', `/api/estadias/${id}/cambiar-habitacion`, { habitacion_id: hab('122').id, tarifa: 'mantener' });
  assert.strictEqual(r.estado, 200);
  assert.strictEqual((await admin('GET', `/api/estadias/${id}`)).cuerpo.tarifa_actual, 9000);
});

test('mantenimiento: la recepcionista solicita y el admin aprueba o rechaza', async () => {
  const x = hab('105');
  let r = await recep('POST', `/api/habitaciones/${x.id}/estado`, { estado: 'mantenimiento', nota: 'Fuga' });
  assert.strictEqual(r.estado, 403);

  r = await recep('POST', `/api/habitaciones/${x.id}/solicitar-mantenimiento`, {});
  assert.strictEqual(r.estado, 400, 'exige motivo');
  r = await recep('POST', `/api/habitaciones/${x.id}/solicitar-mantenimiento`, { motivo: 'No hay agua caliente' });
  assert.strictEqual(r.estado, 200);
  r = await recep('POST', `/api/habitaciones/${x.id}/solicitar-mantenimiento`, { motivo: 'Otra vez' });
  assert.strictEqual(r.estado, 400, 'no se repite mientras está pendiente');

  const tablero = (await recep('GET', '/api/habitaciones')).cuerpo.find((y) => y.id === x.id);
  assert.strictEqual(tablero.solicitud_mantenimiento, 'No hay agua caliente');
  assert.strictEqual(alertas('mantenimiento_solicitado').length, 1);

  const pend = (await admin('GET', '/api/habitaciones/solicitudes?estado=pendiente')).cuerpo;
  r = await recep('POST', `/api/habitaciones/solicitudes/${pend[0].id}/aprobar`, {});
  assert.strictEqual(r.estado, 403);
  r = await admin('POST', `/api/habitaciones/solicitudes/${pend[0].id}/aprobar`, { comentario: 'Viene el gasfitero' });
  assert.strictEqual(r.estado, 200);
  let h105 = (await recep('GET', '/api/habitaciones')).cuerpo.find((y) => y.id === x.id);
  assert.strictEqual(h105.estado, 'mantenimiento');
  assert.strictEqual(h105.nota_estado, 'No hay agua caliente');

  // Solo el admin la quita de mantenimiento
  r = await recep('POST', `/api/habitaciones/${x.id}/estado`, { estado: 'disponible' });
  assert.strictEqual(r.estado, 403);
  r = await admin('POST', `/api/habitaciones/${x.id}/estado`, { estado: 'disponible' });
  assert.strictEqual(r.estado, 200);

  // Rechazo
  await recep('POST', `/api/habitaciones/${x.id}/solicitar-mantenimiento`, { motivo: 'Ruido raro' });
  const p2 = (await admin('GET', '/api/habitaciones/solicitudes')).cuerpo[0];
  r = await admin('POST', `/api/habitaciones/solicitudes/${p2.id}/rechazar`, { comentario: 'Es el vecino' });
  assert.strictEqual(r.estado, 200);
  h105 = (await recep('GET', '/api/habitaciones')).cuerpo.find((y) => y.id === x.id);
  assert.strictEqual(h105.estado, 'disponible');
  assert.strictEqual(h105.solicitud_mantenimiento, null);
});

test('alertas de anulaciones, diferencia de caja y contraseña restablecida', async () => {
  fijarReloj('2026-04-01 15:00:00');
  // Pago anulado
  const id = await checkin('106', '50000006', { salida_prevista: '2026-04-03', adelanto: { monto: 60, metodo: 'efectivo' } });
  const extra = await recep('POST', `/api/estadias/${id}/pagos`, { metodo: 'yape', monto: 20 });
  await admin('POST', `/api/pagos/${extra.cuerpo.id}/anular`, { motivo: 'Duplicado' });
  assert.strictEqual(alertas('pago_anulado').length, 1);
  // Check-in anulado
  await admin('POST', `/api/estadias/${id}/anular`, { motivo: 'Error de registro' });
  assert.strictEqual(alertas('checkin_anulado').length, 1);
  // Diferencia de caja (faltante = gravedad alta)
  await checkin('107', '50000007', { salida_prevista: '2026-04-03', adelanto: { monto: 50, metodo: 'efectivo' } });
  const caja = (await recep('GET', '/api/caja/actual')).cuerpo;
  const r = await recep('POST', '/api/caja/cerrar', { efectivo_contado: (caja.efectivo_esperado / 100) - 10, observacion: 'No sé' });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  const a = alertas('caja_diferencia');
  assert.strictEqual(a.length, 1);
  assert.strictEqual(a[0].gravedad, 'alta');
  // Contraseña restablecida desde el sistema
  await admin('POST', '/api/usuarios/2/clave', { clave: 'nueva123' });
  assert.strictEqual(alertas('clave_restablecida').length, 1);
});

test('caja solo de ingresos: no se puede registrar una salida de dinero', async () => {
  fijarReloj('2026-04-05 15:00:00');
  const c = s.cliente();
  await c('POST', '/api/auth/login', { usuario: 'recep', clave: 'nueva123' });
  await c('POST', '/api/auth/cambiar-clave', { actual: 'nueva123', nueva: 'clave67890' });
  const id = await (async () => {
    const r = await c('POST', '/api/estadias', { huesped: { nombre: 'Caja Ingresos', tipo_doc: 'DNI', num_doc: '50000008' }, personas: 1, habitacion_id: hab('108').id, salida_prevista: '2026-04-06' });
    return r.cuerpo.id;
  })();
  for (const monto of [-50, '-10', 0]) {
    const r = await c('POST', `/api/estadias/${id}/pagos`, { metodo: 'efectivo', monto });
    assert.strictEqual(r.estado, 400, `monto ${monto} no permitido`);
  }
  // No existe ninguna ruta para "gastos" o "retiros"
  for (const ruta of ['/api/caja/retiro', '/api/caja/gasto', '/api/caja/egreso']) {
    const r = await c('POST', ruta, { monto: 10 });
    assert.strictEqual(r.estado, 404, ruta);
  }
  recep = c;
});

test('código de recuperación: se genera una vez y para uno nuevo se pide la contraseña', async () => {
  let r = await admin('GET', '/api/auth/yo');
  assert.strictEqual(r.cuerpo.codigo_pendiente, true);
  r = await recep('POST', '/api/recuperacion/generar', {});
  assert.strictEqual(r.estado, 403, 'solo el admin');

  r = await admin('POST', '/api/recuperacion/generar', {});
  assert.strictEqual(r.estado, 200);
  const codigo = r.cuerpo.codigo;
  assert.match(codigo, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.strictEqual((await admin('GET', '/api/auth/yo')).cuerpo.codigo_pendiente, false);
  assert.ok(!('codigo_recuperacion_hash' in (await admin('GET', '/api/config')).cuerpo), 'nunca se envía el cifrado');

  const hash = rec.hashGuardado(s.db);
  assert.ok(rec.verificarCodigo(codigo, hash));
  assert.ok(rec.verificarCodigo(codigo.toLowerCase().replace(/-/g, ' '), hash), 'acepta minúsculas y espacios');

  r = await admin('POST', '/api/recuperacion/generar', {});
  assert.strictEqual(r.estado, 403, 'para uno nuevo pide la contraseña');
  r = await admin('POST', '/api/recuperacion/generar', { clave: 'admin123' });
  assert.strictEqual(r.estado, 200);
  assert.ok(!rec.verificarCodigo(codigo, rec.hashGuardado(s.db)), 'el código anterior ya no sirve');
  assert.ok(rec.verificarCodigo(r.cuerpo.codigo, rec.hashGuardado(s.db)));
});

// --------- Herramientas .bat (se ejecutan de verdad, con una base temporal) ---------
function ejecutar(script, entrada, ruta, extraEnv = {}) {
  return spawnSync(process.execPath, [path.join(__dirname, '..', 'herramientas', script), ...(extraEnv.args || [])], {
    input: entrada, encoding: 'utf8', env: { ...process.env, HOTEL_DB: ruta, PUERTO: '3997', HOTEL_RESPALDOS_LOCAL: path.join(TMP, 'resp'), ...extraEnv.env },
  });
}

test('restablecer-clave.bat no hace nada sin el código de recuperación', () => {
  const ruta = path.join(TMP, 'clave.db');
  let db = abrir(ruta);
  db.close();
  let r = ejecutar('restablecer-clave.js', 'admin\n', ruta);
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stdout, /todavía no generó su código/);

  const codigo = rec.generarCodigo();
  db = abrir(ruta);
  db.prepare("UPDATE config SET valor = ? WHERE clave = 'codigo_recuperacion_hash'").run(rec.hashCodigo(codigo));
  const hashAntes = db.prepare("SELECT clave_hash FROM usuarios WHERE usuario = 'admin'").get().clave_hash;
  db.close();

  r = ejecutar('restablecer-clave.js', 'AAAA-BBBB-CCCC-DDDD\nXXXX\nYYYY\nadmin\n', ruta);
  assert.notStrictEqual(r.status, 0);
  db = abrir(ruta);
  assert.strictEqual(db.prepare("SELECT clave_hash FROM usuarios WHERE usuario = 'admin'").get().clave_hash, hashAntes, 'no cambió nada');
  assert.strictEqual(db.prepare("SELECT COUNT(*) n FROM alertas WHERE tipo = 'codigo_recuperacion_fallido'").get().n, 1);
  db.close();

  r = ejecutar('restablecer-clave.js', `${codigo}\nadmin\n`, ruta);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Contraseña temporal:\s+\d{6}/);
  db = abrir(ruta);
  assert.notStrictEqual(db.prepare("SELECT clave_hash FROM usuarios WHERE usuario = 'admin'").get().clave_hash, hashAntes);
  assert.strictEqual(db.prepare("SELECT COUNT(*) n FROM alertas WHERE tipo = 'codigo_recuperacion_usado'").get().n, 1);
  db.close();
});

test('restaurar.bat pide el código de recuperación', () => {
  const ruta = path.join(TMP, 'restaurar.db');
  const respaldo = path.join(TMP, 'hotel_2026-01-01_100000.db');
  const codigo = rec.generarCodigo();
  let db = abrir(ruta);
  db.prepare("UPDATE config SET valor = ? WHERE clave = 'codigo_recuperacion_hash'").run(rec.hashCodigo(codigo));
  db.exec(`VACUUM INTO '${respaldo.replace(/'/g, "''")}'`);
  db.prepare("INSERT INTO usuarios (usuario, nombre, clave_hash, rol, creado) VALUES ('nuevo', 'Nuevo', 'x', 'recepcion', '2026-01-01')").run();
  db.close();

  let r = ejecutar('restaurar.js', 'MAL1-MAL2-MAL3-MAL4\nno\nno\n', ruta, { args: [respaldo] });
  assert.notStrictEqual(r.status, 0);
  db = abrir(ruta);
  assert.ok(db.prepare("SELECT 1 FROM usuarios WHERE usuario = 'nuevo'").get(), 'no se restauró');
  db.close();

  r = ejecutar('restaurar.js', `${codigo}\nSI\n`, ruta, { args: [respaldo] });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  db = abrir(ruta);
  assert.ok(!db.prepare("SELECT 1 FROM usuarios WHERE usuario = 'nuevo'").get(), 'se restauró el respaldo');
  assert.strictEqual(db.prepare("SELECT COUNT(*) n FROM alertas WHERE tipo = 'respaldo_restaurado'").get().n, 1);
  db.close();
});

test('antes de actualizar la base de datos se hace un respaldo automático', () => {
  const ruta = path.join(TMP, 'migrar', 'hotel.db');
  let db = abrir(ruta, { hastaVersion: 5 }); // simula una instalación de la versión anterior
  db.prepare("INSERT INTO usuarios (usuario, nombre, clave_hash, rol, creado) VALUES ('dato', 'Dato real', 'x', 'recepcion', '2026-01-01')").run();
  db.close();
  db = abrir(ruta); // al abrir con la versión nueva, se actualiza
  assert.strictEqual(db.prepare('PRAGMA user_version').get().user_version, VERSION_ACTUAL);
  assert.ok(db.prepare("SELECT 1 FROM usuarios WHERE usuario = 'dato'").get(), 'no se pierden datos');
  db.close();
  const copias = fs.readdirSync(path.dirname(ruta)).filter((f) => f.startsWith('antes-de-actualizar_v5_'));
  assert.strictEqual(copias.length, 1);
  const copia = abrir(path.join(path.dirname(ruta), copias[0]), { hastaVersion: 5 });
  assert.strictEqual(copia.prepare('PRAGMA user_version').get().user_version, 5, 'la copia es de antes de actualizar');
  copia.close();
});
