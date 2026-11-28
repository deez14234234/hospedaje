// Pruebas de v1.1 Fase 4: rol limpieza, alerta de limpieza sin estadía, ronda de control,
// revisiones automáticas (demoras, respaldo), fuera de horario y panel de alertas.
const path = require('path');
const fs = require('fs');
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { levantar } = require('./ayuda');
const { fijarReloj } = require('../src/tiempo');
const { abrir } = require('../src/db');
const vigilancia = require('../src/vigilancia');
const { fueraDeHorario } = require('../src/bitacora');

let s, admin, recep, limp, habs;
const hab = (n) => habs.find((x) => x.numero === n);
const alertas = (tipo) => s.db.prepare('SELECT * FROM alertas WHERE tipo = ? ORDER BY id').all(tipo);

before(async () => {
  s = await levantar();
  admin = await s.admin();
  recep = await s.recepcionista(admin);
  // Usuario de limpieza
  let r = await admin('POST', '/api/usuarios', { usuario: 'lucia', nombre: 'Lucía Limpieza', rol: 'limpieza', clave: 'temporal1' });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  limp = s.cliente();
  await limp('POST', '/api/auth/login', { usuario: 'lucia', clave: 'temporal1' });
  await limp('POST', '/api/auth/cambiar-clave', { actual: 'temporal1', nueva: 'lucia12345' });
  habs = (await recep('GET', '/api/habitaciones')).cuerpo;
});
after(() => { fijarReloj(null); s.cerrar(); });

test('rol limpieza: solo ve habitaciones (sin datos de huéspedes) y marca limpiezas', async () => {
  let r = await limp('GET', '/api/habitaciones');
  assert.strictEqual(r.estado, 200);
  assert.ok(!('huesped' in r.cuerpo[0]) && !('precio' in r.cuerpo[0]), 'no ve huéspedes ni precios');
  for (const [m, u] of [['GET', '/api/huespedes'], ['GET', '/api/caja/actual'], ['GET', '/api/estadias/activas'], ['POST', '/api/ventas'], ['GET', '/api/productos']]) {
    r = await limp(m, u, {});
    assert.strictEqual(r.estado, 403, `${m} ${u}`);
  }
  r = await limp('GET', '/api/auth/yo');
  assert.strictEqual(r.cuerpo.usuario.rol, 'limpieza');
});

test('limpiar después de un check-out: pasa a Disponible y NO genera alerta', async () => {
  fijarReloj('2026-07-01 15:00:00');
  const id = (await recep('POST', '/api/estadias', { huesped: { nombre: 'Huésped Limpio', tipo_doc: 'DNI', num_doc: '90000001' }, personas: 1, habitacion_id: hab('101').id, salida_prevista: '2026-07-02' })).cuerpo.id;
  fijarReloj('2026-07-02 10:00:00');
  await recep('POST', `/api/estadias/${id}/checkout`, { total_visto: 6000, pagos: [{ metodo: 'efectivo', monto: 60 }] });
  fijarReloj('2026-07-02 11:00:00');
  const r = await limp('POST', `/api/habitaciones/${hab('101').id}/limpia`, {});
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  assert.strictEqual(r.cuerpo.alerta, false);
  assert.strictEqual(r.cuerpo.nuevoEstado, 'disponible');
  assert.strictEqual(alertas('limpieza_sin_estadia').length, 0);
});

test('ALERTA: limpiar una habitación sin check-out ni cambio desde la última limpieza', async () => {
  fijarReloj('2026-07-02 18:00:00');
  // La recepcionista la pasa a limpieza a mano (sin estadía) y limpieza la limpia
  await recep('POST', `/api/habitaciones/${hab('101').id}/estado`, { estado: 'limpieza' });
  const r = await limp('POST', `/api/habitaciones/${hab('101').id}/limpia`, {});
  assert.strictEqual(r.cuerpo.alerta, true);
  const a = alertas('limpieza_sin_estadia');
  assert.strictEqual(a.length, 1);
  assert.strictEqual(a[0].gravedad, 'alta');
  assert.strictEqual(a[0].habitacion_id, hab('101').id);
  assert.match(a[0].detalle, /Lucía Limpieza/);
});

test('la misma revisión aplica cuando la recepcionista marca "limpieza terminada"', async () => {
  fijarReloj('2026-07-03 09:00:00');
  await recep('POST', `/api/habitaciones/${hab('102').id}/limpia`, {}); // primera limpieza registrada de la 102 (nunca tuvo estadía)
  assert.strictEqual(alertas('limpieza_sin_estadia').length, 2, 'la 102 nunca tuvo una estadía');
  await recep('POST', `/api/habitaciones/${hab('102').id}/estado`, { estado: 'limpieza' });
  const r = await recep('POST', `/api/habitaciones/${hab('102').id}/estado`, { estado: 'disponible' });
  assert.strictEqual(r.cuerpo.alerta, true);
  assert.strictEqual(alertas('limpieza_sin_estadia').length, 3);
});

test('cambio de habitación cuenta como salida; limpiar una habitación ocupada (servicio diario) no alerta', async () => {
  fijarReloj('2026-07-04 15:00:00');
  const id = (await recep('POST', '/api/estadias', { huesped: { nombre: 'Se Cambia', tipo_doc: 'DNI', num_doc: '90000002' }, personas: 1, habitacion_id: hab('103').id, salida_prevista: '2026-07-06' })).cuerpo.id;
  await limp('POST', `/api/habitaciones/${hab('103').id}/limpia`, {}); // ocupada: servicio diario
  fijarReloj('2026-07-05 10:00:00');
  await recep('POST', `/api/estadias/${id}/cambiar-habitacion`, { habitacion_id: hab('104').id });
  const r = await limp('POST', `/api/habitaciones/${hab('103').id}/limpia`, {});
  assert.strictEqual(r.cuerpo.alerta, false, 'hubo un cambio de habitación');
  assert.strictEqual(alertas('limpieza_sin_estadia').length, 3, 'no se agregaron alertas');
});

test('ronda de control: compara con el tablero y alerta las diferencias', async () => {
  fijarReloj('2026-07-05 21:00:00');
  // En el sistema: 104 ocupada (Se Cambia). En la realidad: 104 vacía, 105 ocupada (¡libre en el sistema!), 106 vacía (coincide)
  let r = await recep('POST', '/api/rondas', { items: [{ habitacion_id: hab('105').id, real: 'ocupada' }] });
  assert.strictEqual(r.estado, 403, 'solo el admin');
  r = await admin('POST', '/api/rondas', { items: [] });
  assert.strictEqual(r.estado, 400);
  r = await admin('POST', '/api/rondas', {
    items: [{ habitacion_id: hab('104').id, real: 'vacia' }, { habitacion_id: hab('105').id, real: 'ocupada' }, { habitacion_id: hab('106').id, real: 'vacia' }],
    nota: 'Ronda de la noche',
  });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  assert.strictEqual(r.cuerpo.revisadas, 3);
  assert.deepStrictEqual(r.cuerpo.diferencias.map((d) => [d.habitacion, d.real]), [['104', 'vacia'], ['105', 'ocupada']]);
  const grave = alertas('ronda_ocupada_libre');
  assert.strictEqual(grave.length, 1);
  assert.strictEqual(grave[0].gravedad, 'alta');
  assert.match(grave[0].detalle, /OCUPADA en la realidad/);
  const media = alertas('ronda_vacia_ocupada');
  assert.strictEqual(media.length, 1);
  assert.match(media[0].detalle, /Se Cambia/);
  const lista = (await admin('GET', '/api/rondas')).cuerpo;
  assert.strictEqual(lista[0].diferencias, 2);
});

test('revisiones automáticas: habitaciones demoradas en limpieza o mantenimiento (una alerta por vez)', async () => {
  fijarReloj('2026-07-06 08:00:00');
  await admin('PUT', '/api/config', { horas_max_limpieza: 3, horas_max_mantenimiento: 48 });
  await recep('POST', `/api/habitaciones/${hab('107').id}/estado`, { estado: 'limpieza' });
  await admin('POST', `/api/habitaciones/${hab('108').id}/estado`, { estado: 'mantenimiento', nota: 'Pintura' });
  fijarReloj('2026-07-06 10:59:00');
  vigilancia.revisar(s.db);
  assert.strictEqual(alertas('limpieza_demorada').length, 0, 'aún no pasan 3 horas');
  fijarReloj('2026-07-06 11:01:00');
  vigilancia.revisar(s.db);
  vigilancia.revisar(s.db);
  assert.strictEqual(alertas('limpieza_demorada').length, 1, 'una sola alerta aunque se revise varias veces');
  assert.strictEqual(alertas('mantenimiento_demorado').length, 0);
  fijarReloj('2026-07-08 08:30:00');
  vigilancia.revisar(s.db);
  assert.strictEqual(alertas('mantenimiento_demorado').length, 1);
});

test('revisiones automáticas: respaldo atrasado (más de 26 h) y USB no conectado', async () => {
  // (en las pruebas anteriores ya hubo alertas porque esta base nunca tuvo un respaldo)
  const previas = alertas('respaldo_atrasado').length;
  fijarReloj('2026-07-08 09:00:00');
  s.db.prepare("UPDATE config SET valor = '2026-07-08 08:00:00' WHERE clave = 'ultimo_respaldo'").run();
  s.db.prepare("DELETE FROM alertas WHERE tipo = 'respaldo_atrasado' AND referencia = 'respaldo_atrasado:2026-07-08'").run();
  vigilancia.revisar(s.db);
  assert.strictEqual(alertas('respaldo_atrasado').length, previas - 1, 'respaldo reciente: no hay alerta nueva');
  fijarReloj('2026-07-09 11:00:00');
  vigilancia.revisar(s.db);
  vigilancia.revisar(s.db);
  assert.strictEqual(alertas('respaldo_atrasado').length, previas, 'pasaron más de 26 h: una sola alerta ese día');
  s.db.prepare("UPDATE config SET valor = '2026-07-09 11:00:00 · La carpeta \"F:\\R\" no está disponible (¿está conectado el USB o disco?).' WHERE clave = 'ultimo_respaldo_error'").run();
  vigilancia.revisar(s.db);
  vigilancia.revisar(s.db);
  assert.strictEqual(alertas('respaldo_usb').length, 1);
});

test('operaciones fuera del horario normal (solo si está activado)', async () => {
  assert.strictEqual(fueraDeHorario('03:00', '07:00', '23:00'), true);
  assert.strictEqual(fueraDeHorario('12:00', '07:00', '23:00'), false);
  assert.strictEqual(fueraDeHorario('02:00', '20:00', '06:00'), false, 'horario que cruza la medianoche');
  assert.strictEqual(fueraDeHorario('12:00', '20:00', '06:00'), true);

  fijarReloj('2026-07-10 03:00:00');
  await recep('POST', '/api/estadias', { huesped: { nombre: 'Madrugador', tipo_doc: 'DNI', num_doc: '90000003' }, personas: 1, habitacion_id: hab('109').id, salida_prevista: '2026-07-11' });
  assert.strictEqual(alertas('fuera_de_horario').length, 0, 'desactivado por defecto (hotel 24 h)');
  await admin('PUT', '/api/config', { horario_alertas_activo: true, horario_desde: '07:00', horario_hasta: '23:00' });
  await recep('POST', '/api/estadias', { huesped: { nombre: 'Madrugador Dos', tipo_doc: 'DNI', num_doc: '90000004' }, personas: 1, habitacion_id: hab('110').id, salida_prevista: '2026-07-11' });
  const a = alertas('fuera_de_horario');
  assert.strictEqual(a.length, 1);
  assert.match(a[0].detalle, /checkin.*03:00/);
  await admin('PUT', '/api/config', { horario_alertas_activo: false });
});

test('panel de alertas: filtros, contador de nuevas y "Revisada" con comentario', async () => {
  let r = await recep('GET', '/api/alertas');
  assert.strictEqual(r.estado, 403);
  r = await admin('GET', '/api/alertas/contador');
  const total = s.db.prepare('SELECT COUNT(*) n FROM alertas WHERE revisada = 0').get().n;
  assert.strictEqual(r.cuerpo.nuevas, total);
  assert.ok(r.cuerpo.altas >= 3);

  r = await admin('GET', '/api/alertas?tipo=limpieza_sin_estadia');
  assert.strictEqual(r.cuerpo.length, 3);
  assert.ok(r.cuerpo.every((a) => a.tipo === 'limpieza_sin_estadia'));
  r = await admin('GET', '/api/alertas?gravedad=alta&estado=nuevas');
  assert.ok(r.cuerpo.every((a) => a.gravedad === 'alta' && !a.revisada));
  const lucia = (await admin('GET', '/api/usuarios')).cuerpo.find((u) => u.usuario === 'lucia');
  r = await admin('GET', `/api/alertas?usuario_id=${lucia.id}`);
  assert.ok(r.cuerpo.length >= 1 && r.cuerpo.every((a) => a.usuario === 'Lucía Limpieza'));
  r = await admin('GET', '/api/alertas?desde=2026-07-05&hasta=2026-07-05');
  assert.ok(r.cuerpo.every((a) => a.fecha.startsWith('2026-07-05')));

  const ids = (await admin('GET', '/api/alertas?tipo=limpieza_sin_estadia')).cuerpo.map((a) => a.id);
  r = await admin('POST', '/api/alertas/revisar', { ids, comentario: 'Hablé con la recepcionista: eran limpiezas de rutina' });
  assert.strictEqual(r.cuerpo.revisadas, 3);
  r = await admin('GET', '/api/alertas?tipo=limpieza_sin_estadia');
  assert.ok(r.cuerpo.every((a) => a.revisada && a.comentario.startsWith('Hablé') && a.revisada_por_nombre === 'Administrador'));
  assert.strictEqual((await admin('GET', '/api/alertas/contador')).cuerpo.nuevas, total - 3);
  const tipos = (await admin('GET', '/api/alertas/tipos')).cuerpo;
  assert.strictEqual(tipos.ronda_ocupada_libre, 'Ronda: ocupada en la realidad, libre en el sistema');
});

test('la actualización de la base de datos conserva usuarios y referencias al agregar el rol limpieza', () => {
  const ruta = path.join(__dirname, '..', 'prueba-tmp', `migrar9-${process.pid}`, 'hotel.db');
  fs.rmSync(path.dirname(ruta), { recursive: true, force: true });
  let db = abrir(ruta, { hastaVersion: 8 });
  db.prepare("INSERT INTO usuarios (usuario, nombre, clave_hash, rol, creado) VALUES ('rosa', 'Rosa', 'x', 'recepcion', 't')").run();
  db.prepare("INSERT INTO bitacora (fecha, usuario_id, accion) VALUES ('t', 2, 'prueba')").run();
  db.close();
  db = abrir(ruta);
  assert.strictEqual(db.prepare('SELECT COUNT(*) n FROM usuarios').get().n, 2);
  assert.deepStrictEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  assert.strictEqual(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1, 'el control de referencias vuelve a activarse');
  db.prepare("INSERT INTO usuarios (usuario, nombre, clave_hash, rol, creado) VALUES ('lim', 'Lim', 'x', 'limpieza', 't')").run();
  db.close();
  fs.rmSync(path.dirname(ruta), { recursive: true, force: true });
});
