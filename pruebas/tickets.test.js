// Pruebas de v1.1 Fase 2: tickets numerados.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { levantar } = require('./ayuda');
const { fijarReloj } = require('../src/tiempo');

let s, admin, recep, habs;
const hab = (n) => habs.find((x) => x.numero === n);

before(async () => {
  s = await levantar();
  admin = await s.admin();
  recep = await s.recepcionista(admin);
  habs = (await recep('GET', '/api/habitaciones')).cuerpo;
  await admin('PUT', '/api/config', { nombre_hotel: 'Hotel Prueba', ticket_encabezado: 'Av. Sol 123\nTel. 984 000 000', ticket_pie: 'Gracias por su visita' });
});
after(() => { fijarReloj(null); s.cerrar(); });

let id1;

test('el check-in genera el ticket T-000001 con todos los datos', async () => {
  fijarReloj('2026-05-01 15:00:00');
  const r = await recep('POST', '/api/estadias', {
    huesped: { nombre: 'Ana Ticket', tipo_doc: 'DNI', num_doc: '60000001' }, personas: 1, habitacion_id: hab('101').id,
    salida_prevista: '2026-05-03', adelanto: { monto: 50, metodo: 'yape', referencia: '123' },
  });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  assert.strictEqual(r.cuerpo.ticket, 1);
  id1 = r.cuerpo.id;
  const t = (await recep('GET', '/api/tickets/1')).cuerpo;
  assert.strictEqual(t.numero_texto, 'T-000001');
  assert.strictEqual(t.tipo, 'checkin');
  assert.strictEqual(t.hotel, 'Hotel Prueba');
  assert.deepStrictEqual(t.encabezado, ['Av. Sol 123', 'Tel. 984 000 000']);
  assert.strictEqual(t.habitacion, '101');
  assert.strictEqual(t.huesped, 'Ana Ticket');
  assert.strictEqual(t.tarifa, 6000);
  assert.strictEqual(t.noches_previstas, 2);
  assert.deepStrictEqual(t.adelanto, { monto: 5000, metodo: 'Yape', referencia: '123' });
  assert.strictEqual(t.pie, 'Gracias por su visita');
  assert.strictEqual(t.atendido_por, 'Recepción recep');
});

test('si el check-in falla, no se gasta un número (no hay saltos)', async () => {
  const r = await recep('POST', '/api/estadias', {
    huesped: { nombre: 'Otra', tipo_doc: 'DNI', num_doc: '60000002' }, personas: 1, habitacion_id: hab('101').id, salida_prevista: '2026-05-03',
  });
  assert.strictEqual(r.estado, 400, 'habitación ocupada');
  const r2 = await recep('POST', '/api/estadias', {
    huesped: { nombre: 'Otra', tipo_doc: 'DNI', num_doc: '60000002' }, personas: 1, habitacion_id: hab('102').id, salida_prevista: '2026-05-03',
  });
  assert.strictEqual(r2.cuerpo.ticket, 2, 'el siguiente número es el 2');
});

test('el check-out genera su ticket con noches, total y pagos', async () => {
  fijarReloj('2026-05-03 11:00:00');
  const r = await recep('POST', `/api/estadias/${id1}/checkout`, { total_visto: 12000, pagos: [{ metodo: 'efectivo', monto: 70 }] });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  assert.strictEqual(r.cuerpo.ticket, 3);
  const t = (await recep('GET', '/api/tickets/3')).cuerpo;
  assert.strictEqual(t.tipo, 'checkout');
  assert.strictEqual(t.noches, 2);
  assert.strictEqual(t.total, 12000);
  assert.strictEqual(t.pagado, 12000);
  assert.deepStrictEqual(t.pagos.map((p) => [p.metodo, p.monto]), [['Yape', 5000], ['Efectivo', 7000]]);
  assert.deepStrictEqual(t.consumos, []);

  const e = (await recep('GET', `/api/estadias/${id1}`)).cuerpo;
  assert.deepStrictEqual(e.tickets.map((x) => [x.numero, x.tipo]), [[1, 'checkin'], [3, 'checkout']]);
});

test('reimprimir marca COPIA y cuenta las reimpresiones', async () => {
  let r = await recep('POST', '/api/tickets/1/reimprimir', {});
  assert.strictEqual(r.cuerpo.copia, true);
  assert.strictEqual(r.cuerpo.reimpresiones, 1);
  r = await recep('POST', '/api/tickets/1/reimprimir', {});
  assert.strictEqual(r.cuerpo.reimpresiones, 2);
  const bit = (await admin('GET', '/api/bitacora?texto=Reimprimió')).cuerpo;
  assert.strictEqual(bit.length, 2);
});

test('anular un ticket: solo admin, con motivo; queda como ANULADO y genera alerta', async () => {
  let r = await recep('POST', '/api/tickets/2/anular', { motivo: 'x' });
  assert.strictEqual(r.estado, 403);
  r = await admin('POST', '/api/tickets/2/anular', {});
  assert.strictEqual(r.estado, 400, 'exige motivo');
  r = await admin('POST', '/api/tickets/2/anular', { motivo: 'Se imprimió con error' });
  assert.strictEqual(r.estado, 200);
  r = await admin('POST', '/api/tickets/2/anular', { motivo: 'otra vez' });
  assert.strictEqual(r.estado, 400, 'ya anulado');
  const t = (await recep('GET', '/api/tickets/2')).cuerpo;
  assert.strictEqual(t.anulado, true);
  assert.strictEqual(t.motivo_anulacion, 'Se imprimió con error');
  assert.strictEqual(s.db.prepare("SELECT COUNT(*) n FROM alertas WHERE tipo = 'ticket_anulado'").get().n, 1);
  // Nunca se borra: la lista sigue completa y sin huecos
  const lista = (await admin('GET', '/api/tickets')).cuerpo;
  assert.deepStrictEqual(lista.map((x) => x.numero), [3, 2, 1]);
  assert.strictEqual((await recep('GET', '/api/tickets')).estado, 403, 'la lista completa es solo para el admin');
});

test('al anular un check-in, su ticket queda ANULADO', async () => {
  fijarReloj('2026-05-04 15:00:00');
  const r = await recep('POST', '/api/estadias', {
    huesped: { nombre: 'Error Registro', tipo_doc: 'DNI', num_doc: '60000003' }, personas: 1, habitacion_id: hab('103').id, salida_prevista: '2026-05-05',
  });
  assert.strictEqual(r.cuerpo.ticket, 4);
  await admin('POST', `/api/estadias/${r.cuerpo.id}/anular`, { motivo: 'Habitación equivocada' });
  const t = (await admin('GET', '/api/tickets/4')).cuerpo;
  assert.strictEqual(t.anulado, true);
  assert.match(t.motivo_anulacion, /Check-in anulado/);
});

test('reporte de tickets: verifica que la numeración no tenga saltos', async () => {
  const r = await admin('GET', '/api/reportes/tickets?desde=2026-05-01&hasta=2026-05-31');
  assert.strictEqual(r.estado, 200);
  assert.strictEqual(r.cuerpo.tablas[0].filas.length, 4);
  assert.match(r.cuerpo.subtitulo, /del T-000001 al T-000004/);
  assert.match(r.cuerpo.subtitulo, /numeración sin saltos/);
  assert.match(r.cuerpo.subtitulo, /2 anulado/);
  const x = await admin('GET', '/api/reportes/tickets?desde=2026-05-01&hasta=2026-05-31&formato=xlsx');
  assert.strictEqual(x.estado, 200);
});

test('formato del ticket configurable (80 mm o A4)', async () => {
  let r = await admin('PUT', '/api/config', { ticket_formato: 'a4', ticket_imprimir_auto: false });
  assert.strictEqual(r.estado, 200);
  const yo = (await recep('GET', '/api/auth/yo')).cuerpo;
  assert.deepStrictEqual(yo.ticket, { formato: 'a4', auto: false });
  r = await admin('PUT', '/api/config', { ticket_formato: 'carta' });
  assert.strictEqual(r.estado, 400);
});
