// Pruebas de v1.1 Fase 5: turnos con fondo de caja y cuaderno de novedades.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { levantar } = require('./ayuda');
const { fijarReloj } = require('../src/tiempo');

let s, admin, ana, beto, habs;
const hab = (n) => habs.find((x) => x.numero === n);
const alertas = (tipo) => s.db.prepare('SELECT * FROM alertas WHERE tipo = ? ORDER BY id').all(tipo);

before(async () => {
  s = await levantar();
  admin = await s.admin();
  ana = await s.recepcionista(admin, 'ana');
  beto = await s.recepcionista(admin, 'beto');
  habs = (await ana('GET', '/api/habitaciones')).cuerpo;
  await admin('PUT', '/api/config', { fondo_caja: '100' });
});
after(() => { fijarReloj(null); s.cerrar(); });

test('la recepcionista debe iniciar su turno contando el fondo de caja', async () => {
  let yo = (await ana('GET', '/api/auth/yo')).cuerpo;
  assert.strictEqual(yo.turno_pendiente, true);
  assert.strictEqual(yo.fondo_caja, 10000);
  assert.strictEqual((await admin('GET', '/api/auth/yo')).cuerpo.turno_pendiente, false, 'el admin no necesita turno');

  fijarReloj('2026-08-01 07:00:00');
  const r = await ana('POST', '/api/turnos/iniciar', { efectivo_contado: '100' });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  yo = (await ana('GET', '/api/auth/yo')).cuerpo;
  assert.strictEqual(yo.turno_pendiente, false);
  assert.strictEqual((await ana('POST', '/api/turnos/iniciar', { efectivo_contado: '100' })).estado, 400, 'no se abren dos turnos');
  assert.strictEqual(alertas('turno_diferencia').length, 0);
});

test('el cierre espera fondo + efectivo cobrado y cierra el turno', async () => {
  fijarReloj('2026-08-01 10:00:00');
  await ana('POST', '/api/estadias', {
    huesped: { nombre: 'Turno Uno', tipo_doc: 'DNI', num_doc: '70000001' }, personas: 1, habitacion_id: hab('101').id,
    salida_prevista: '2026-08-02', adelanto: { monto: 60, metodo: 'efectivo' },
  });
  const caja = (await ana('GET', '/api/caja/actual')).cuerpo;
  assert.strictEqual(caja.fondo, 10000);
  assert.strictEqual(caja.efectivo_cobrado, 6000);
  assert.strictEqual(caja.efectivo_esperado, 16000, 'S/ 100 de fondo + S/ 60 cobrados');

  fijarReloj('2026-08-01 15:00:00');
  const r = await ana('POST', '/api/caja/cerrar', { efectivo_contado: '160' });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  const cierre = (await ana('GET', `/api/caja/cierres/${r.cuerpo.id}`)).cuerpo;
  assert.strictEqual(cierre.fondo, 10000);
  assert.strictEqual(cierre.diferencia, 0);
  assert.ok(cierre.turno_id);
  assert.strictEqual((await ana('GET', '/api/auth/yo')).cuerpo.turno_pendiente, true, 'después del cierre, el próximo turno se inicia de nuevo');
});

test('entrega de turno: si la que entra recibe menos que el fondo, se genera una alerta', async () => {
  fijarReloj('2026-08-01 15:05:00');
  let r = await beto('POST', '/api/turnos/iniciar', { efectivo_contado: '90' });
  assert.strictEqual(r.estado, 400, 'exige observación si no coincide');
  r = await beto('POST', '/api/turnos/iniciar', { efectivo_contado: '90', observacion: 'Faltan 10 soles del fondo' });
  assert.strictEqual(r.estado, 200);
  const a = alertas('turno_diferencia');
  assert.strictEqual(a.length, 1);
  assert.strictEqual(a[0].gravedad, 'alta');
  assert.match(a[0].detalle, /falta S\/ 10\.00/);
  // Su cierre espera lo que realmente recibió (S/ 90)
  assert.strictEqual((await beto('GET', '/api/caja/actual')).cuerpo.efectivo_esperado, 9000);
});

test('se puede cerrar el turno aunque no haya cobrado nada (para entregar el fondo)', async () => {
  fijarReloj('2026-08-01 23:00:00');
  const r = await beto('POST', '/api/caja/cerrar', { efectivo_contado: '90' });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  // Sin turno ni pagos, no hay nada que cerrar
  assert.strictEqual((await beto('POST', '/api/caja/cerrar', { efectivo_contado: 0 })).estado, 400);
});

test('cuaderno de novedades: notas no leídas, urgentes primero, leídas y resueltas', async () => {
  fijarReloj('2026-08-02 08:00:00');
  let r = await ana('POST', '/api/notas', { texto: 'La ducha de la 118 gotea', habitacion_id: hab('118').id });
  assert.strictEqual(r.estado, 200);
  r = await ana('POST', '/api/notas', { texto: 'El de la 101 paga mañana', prioridad: 'urgente', habitacion_id: hab('101').id });
  const urgente = r.cuerpo.id;
  assert.strictEqual((await ana('POST', '/api/notas', { texto: '' })).estado, 400);

  // Ana no ve sus propias notas como no leídas; Beto sí, la urgente primero
  assert.strictEqual((await ana('GET', '/api/notas/no-leidas')).cuerpo.length, 0);
  let nl = (await beto('GET', '/api/notas/no-leidas')).cuerpo;
  assert.deepStrictEqual(nl.map((n) => n.prioridad), ['urgente', 'normal']);
  assert.strictEqual(nl[0].habitacion, '101');
  assert.strictEqual(nl[0].autor, 'Recepción ana');

  await beto('POST', '/api/notas/leidas', { ids: nl.map((n) => n.id) });
  assert.strictEqual((await beto('GET', '/api/notas/no-leidas')).cuerpo.length, 0);

  // La habitación muestra que tiene notas abiertas
  const t = (await beto('GET', '/api/habitaciones')).cuerpo;
  assert.strictEqual(t.find((x) => x.numero === '118').notas_abiertas, 1);

  r = await beto('POST', `/api/notas/${urgente}/resolver`, { comentario: 'Ya pagó' });
  assert.strictEqual(r.estado, 200);
  assert.strictEqual((await beto('POST', `/api/notas/${urgente}/resolver`, {})).estado, 400, 'ya resuelta');
  const abiertas = (await admin('GET', '/api/notas?estado=abiertas')).cuerpo;
  assert.deepStrictEqual(abiertas.map((n) => n.texto), ['La ducha de la 118 gotea']);
  const resueltas = (await admin('GET', '/api/notas?estado=resueltas')).cuerpo;
  assert.strictEqual(resueltas[0].resuelta_por_nombre, 'Recepción beto');
  assert.strictEqual(resueltas[0].comentario, 'Ya pagó');
});
