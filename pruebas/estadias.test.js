// Pruebas de la Fase 3: huéspedes, check-in, extensión, cambio de habitación, check-out y anulación.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { levantar } = require('./ayuda');
const { fijarReloj } = require('../src/tiempo');

let s, admin, recep, habs;
const hab = (numero) => habs.find((x) => x.numero === numero);
const juan = { nombre: 'Juan Pérez Quispe', tipo_doc: 'DNI', num_doc: '12345678', nacionalidad: 'Peruana', telefono: '987 654 321', procedencia: 'Cusco' };

before(async () => {
  s = await levantar();
  admin = await s.admin();
  recep = await s.recepcionista(admin);
  habs = (await recep('GET', '/api/habitaciones')).cuerpo;
});
after(() => { fijarReloj(null); s.cerrar(); });

test('check-in completo con adelanto y luego check-out con saldo', async () => {
  fijarReloj('2026-03-10 15:00:00');
  let r = await recep('POST', '/api/estadias', {
    huesped: juan, personas: 1, habitacion_id: hab('101').id, salida_prevista: '2026-03-12',
    adelanto: { monto: '50', metodo: 'yape', referencia: '123456' },
  });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  const id = r.cuerpo.id;

  // La habitación queda ocupada y el tablero muestra al huésped
  const h101 = (await recep('GET', '/api/habitaciones')).cuerpo.find((x) => x.numero === '101');
  assert.strictEqual(h101.estado, 'ocupada');
  assert.strictEqual(h101.huesped, 'Juan Pérez Quispe');
  assert.strictEqual(h101.salida_prevista, '2026-03-12');

  // No se puede volver a ocupar la misma habitación
  r = await recep('POST', '/api/estadias', {
    huesped: { nombre: 'Otra Persona', tipo_doc: 'DNI', num_doc: '87654321' }, personas: 1, habitacion_id: hab('101').id, salida_prevista: '2026-03-12',
  });
  assert.strictEqual(r.estado, 400);
  assert.match(r.cuerpo.error, /ocupada/);

  // Detalle de la estadía: 2 noches previstas, estimado S/ 120, saldo S/ 70
  r = await recep('GET', `/api/estadias/${id}`);
  assert.strictEqual(r.cuerpo.noches_previstas, 2);
  assert.strictEqual(r.cuerpo.estimado, 12000);
  assert.strictEqual(r.cuerpo.saldo_estimado, 7000);

  // Sale el 12/03 a las 11:00 → 2 noches × 60 = 120 − 50 = 70
  fijarReloj('2026-03-12 11:00:00');
  r = await recep('GET', `/api/estadias/${id}/liquidacion`);
  assert.strictEqual(r.cuerpo.noches, 2);
  assert.strictEqual(r.cuerpo.total, 12000);
  assert.strictEqual(r.cuerpo.pagado, 5000);
  assert.strictEqual(r.cuerpo.saldo, 7000);

  // Pagar de menos no se permite
  r = await recep('POST', `/api/estadias/${id}/checkout`, { total_visto: 12000, pagos: [{ metodo: 'efectivo', monto: 50 }] });
  assert.strictEqual(r.estado, 400);

  // Pago mixto: 40 efectivo + 30 Plin
  r = await recep('POST', `/api/estadias/${id}/checkout`, {
    total_visto: 12000, pagos: [{ metodo: 'efectivo', monto: 40 }, { metodo: 'plin', monto: '30.00' }],
  });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));

  const h = (await recep('GET', '/api/habitaciones')).cuerpo.find((x) => x.numero === '101');
  assert.strictEqual(h.estado, 'limpieza', 'después del check-out pasa a limpieza');
  assert.strictEqual(h.huesped, null);

  r = await recep('GET', `/api/estadias/${id}`);
  assert.strictEqual(r.cuerpo.estado, 'cerrada');
  assert.strictEqual(r.cuerpo.total, 12000);
  assert.strictEqual(r.cuerpo.pagado, 12000);

  await recep('POST', `/api/habitaciones/${hab('101').id}/estado`, { estado: 'disponible' });
});

test('huéspedes: no se repiten documentos y se pueden buscar sin tildes', async () => {
  let r = await recep('POST', '/api/huespedes', { ...juan, nombre: 'Otro Juan' });
  assert.strictEqual(r.estado, 400);
  assert.match(r.cuerpo.error, /Ya existe/);

  r = await recep('GET', '/api/huespedes?q=perez');
  assert.strictEqual(r.cuerpo.length, 1);
  assert.strictEqual(r.cuerpo[0].visitas, 1);
  r = await recep('GET', '/api/huespedes?q=1234');
  assert.strictEqual(r.cuerpo[0].num_doc, '12345678');
  r = await recep('GET', '/api/huespedes?q=quispe juan');
  assert.strictEqual(r.cuerpo.length, 1, 'busca por palabras en cualquier orden');

  r = await recep('POST', '/api/huespedes', { nombre: 'Ana', tipo_doc: 'DNI', num_doc: '123' });
  assert.strictEqual(r.estado, 400, 'DNI debe tener 8 números');
});

test('validaciones del check-in: capacidad, fecha y huésped ya alojado', async () => {
  fijarReloj('2026-04-01 20:00:00');
  const ana = { nombre: 'Ana Torres', tipo_doc: 'PASAPORTE', num_doc: 'AB123456', nacionalidad: 'Chilena' };
  let r = await recep('POST', '/api/estadias', { huesped: ana, personas: 2, habitacion_id: hab('102').id, salida_prevista: '2026-04-02' });
  assert.strictEqual(r.estado, 400, 'la simple es para 1 persona');
  assert.match(r.cuerpo.error, /1 persona/);

  r = await recep('POST', '/api/estadias', { huesped: ana, personas: 1, habitacion_id: hab('102').id, salida_prevista: '2026-04-01' });
  assert.strictEqual(r.estado, 400, 'mínimo 1 noche');

  r = await recep('POST', '/api/estadias', { huesped: ana, personas: 1, habitacion_id: hab('102').id, salida_prevista: '2026-04-02' });
  assert.strictEqual(r.estado, 200);

  const anaId = (await recep('GET', '/api/huespedes?q=AB123456')).cuerpo[0].id;
  r = await recep('POST', '/api/estadias', { huesped: { ...ana, id: anaId }, personas: 1, habitacion_id: hab('103').id, salida_prevista: '2026-04-02' });
  assert.strictEqual(r.estado, 400);
  assert.match(r.cuerpo.error, /ya está alojado/);
});

test('entrada de madrugada cuenta como la noche anterior', async () => {
  fijarReloj('2026-05-10 03:00:00');
  const c = { nombre: 'Carlos Ruiz', tipo_doc: 'CE', num_doc: '001234567', nacionalidad: 'Venezolana' };
  let r = await recep('POST', '/api/estadias', { huesped: c, personas: 1, habitacion_id: hab('104').id, salida_prevista: '2026-05-10' });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  const id = r.cuerpo.id;
  fijarReloj('2026-05-10 11:45:00');
  r = await recep('GET', `/api/estadias/${id}/liquidacion`);
  assert.strictEqual(r.cuerpo.noches, 1);
  assert.strictEqual(r.cuerpo.saldo, 6000);
});

test('acompañantes, extensión, cambio de habitación con nueva tarifa, tolerancia y ajuste con motivo', async () => {
  fijarReloj('2026-06-01 18:00:00');
  let r = await recep('POST', '/api/estadias', {
    huesped: { nombre: 'Rosa Mamani', tipo_doc: 'DNI', num_doc: '44556677' },
    acompanantes: [{ nombre: 'Luis Mamani', tipo_doc: 'DNI', num_doc: '44556688' }],
    personas: 2, habitacion_id: hab('121').id, salida_prevista: '2026-06-02',
  });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  const id = r.cuerpo.id;

  // Más acompañantes que personas no se permite
  r = await recep('POST', '/api/estadias', {
    huesped: { nombre: 'Pedro', tipo_doc: 'DNI', num_doc: '11112222' },
    acompanantes: [{ nombre: 'Xx Yy', tipo_doc: 'DNI', num_doc: '11113333' }],
    personas: 1, habitacion_id: hab('105').id, salida_prevista: '2026-06-02',
  });
  assert.strictEqual(r.estado, 400);

  // Extender: no puede ser antes de la salida actual
  r = await recep('POST', `/api/estadias/${id}/extender`, { salida_prevista: '2026-06-02' });
  assert.strictEqual(r.estado, 400);
  r = await recep('POST', `/api/estadias/${id}/extender`, { salida_prevista: '2026-06-04', motivo: 'Se queda por trabajo' });
  assert.strictEqual(r.estado, 200);

  // A una simple no puede pasar (son 2 personas)
  fijarReloj('2026-06-03 15:00:00');
  r = await recep('POST', `/api/estadias/${id}/cambiar-habitacion`, { habitacion_id: hab('105').id, tarifa: 'mantener' });
  assert.strictEqual(r.estado, 400);
  // Cambia a una doble (S/ 90) con la nueva tarifa desde la noche del 03/06
  r = await recep('POST', `/api/estadias/${id}/cambiar-habitacion`, { habitacion_id: hab('113').id, tarifa: 'nueva', motivo: 'Pidió 2 camas' });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));

  const habsAhora = (await recep('GET', '/api/habitaciones')).cuerpo;
  assert.strictEqual(habsAhora.find((x) => x.numero === '121').estado, 'limpieza');
  assert.strictEqual(habsAhora.find((x) => x.numero === '113').estado, 'ocupada');

  // Sale el 04/06 a las 12:45 (pasó la tolerancia): noches 01, 02 (S/ 80) + 03, 04 (S/ 90) = S/ 340
  fijarReloj('2026-06-04 12:45:00');
  r = await recep('GET', `/api/estadias/${id}/liquidacion`);
  assert.strictEqual(r.cuerpo.noches, 4);
  assert.strictEqual(r.cuerpo.pasoTolerancia, true);
  assert.strictEqual(r.cuerpo.total, 8000 * 2 + 9000 * 2);
  assert.deepStrictEqual(r.cuerpo.detalle.map((d) => [d.habitacion, d.noches]), [['121', 2], ['113', 2]]);

  // Ajuste sin motivo: no se permite
  r = await recep('POST', `/api/estadias/${id}/checkout`, { total_visto: 34000, total: 300, pagos: [{ metodo: 'efectivo', monto: 300 }] });
  assert.strictEqual(r.estado, 400);
  // Si el total visto no coincide (pantalla vieja), pide revisar
  r = await recep('POST', `/api/estadias/${id}/checkout`, { total_visto: 25000, pagos: [{ metodo: 'efectivo', monto: 340 }] });
  assert.strictEqual(r.estado, 409);
  // Con motivo y autorización del admin (porque baja el total), y queda en la bitácora
  r = await recep('POST', `/api/estadias/${id}/checkout`, {
    total_visto: 34000, total: 300, motivo_ajuste: 'Se perdona la noche extra por demora del taxi', pagos: [{ metodo: 'tarjeta', monto: 300 }],
    autorizacion: { usuario: 'admin', clave: 'admin123' },
  });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  const bit = (await admin('GET', '/api/bitacora?texto=taxi')).cuerpo;
  assert.strictEqual(bit.length, 1);
  assert.strictEqual(bit[0].accion, 'ajuste_monto');

  const e = (await recep('GET', `/api/estadias/${id}`)).cuerpo;
  assert.strictEqual(e.total, 30000);
  assert.strictEqual(e.ajuste, -4000);
  assert.strictEqual(e.acompanantes.length, 1);
  assert.deepStrictEqual(e.movimientos.map((m) => m.tipo), ['checkin', 'extension', 'cambio_habitacion', 'checkout', 'ajuste']);
});

test('adelanto mayor al total: se registra la devolución', async () => {
  fijarReloj('2026-07-01 14:00:00');
  let r = await recep('POST', '/api/estadias', {
    huesped: { nombre: 'Marta Díaz', tipo_doc: 'DNI', num_doc: '22223333' }, personas: 1, habitacion_id: hab('106').id,
    salida_prevista: '2026-07-04', adelanto: { monto: 180, metodo: 'efectivo' },
  });
  const id = r.cuerpo.id;
  fijarReloj('2026-07-02 10:00:00'); // se va antes: 1 noche = 60, devolver 120
  r = await recep('GET', `/api/estadias/${id}/liquidacion`);
  assert.strictEqual(r.cuerpo.saldo, -12000);
  r = await recep('POST', `/api/estadias/${id}/checkout`, { total_visto: 6000, pagos: [{ metodo: 'efectivo', monto: 120 }] });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  const e = (await recep('GET', `/api/estadias/${id}`)).cuerpo;
  assert.strictEqual(e.pagado, 6000);
  assert.strictEqual(e.pagos[1].concepto, 'devolucion');
});

test('reutilizar un huésped no borra los datos que no se envían (teléfono, notas)', async () => {
  const g = (await recep('GET', '/api/huespedes?q=12345678')).cuerpo[0];
  await recep('PUT', `/api/huespedes/${g.id}`, { ...g, notas: 'Prefiere el primer piso' });
  fijarReloj('2026-09-01 15:00:00');
  // Llega como acompañante (formulario corto: sin teléfono ni notas)
  const r = await recep('POST', '/api/estadias', {
    huesped: { nombre: 'Sofía Vega', tipo_doc: 'DNI', num_doc: '55554444' },
    acompanantes: [{ id: g.id, nombre: g.nombre, tipo_doc: 'DNI', num_doc: '12345678', nacionalidad: 'Peruana' }],
    personas: 2, habitacion_id: hab('114').id, salida_prevista: '2026-09-02',
  });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  const despues = (await recep('GET', `/api/huespedes/${g.id}`)).cuerpo;
  assert.strictEqual(despues.telefono, '987 654 321');
  assert.strictEqual(despues.notas, 'Prefiere el primer piso');
  assert.strictEqual(despues.alojado_en, '114');
});

test('solo el admin anula un check-in (con motivo) y la habitación queda disponible', async () => {
  fijarReloj('2026-08-01 16:00:00');
  let r = await recep('POST', '/api/estadias', {
    huesped: { nombre: 'Error De Registro', tipo_doc: 'DNI', num_doc: '99998888' }, personas: 1, habitacion_id: hab('107').id,
    salida_prevista: '2026-08-02', adelanto: { monto: 60, metodo: 'efectivo' },
  });
  const id = r.cuerpo.id;
  r = await recep('POST', `/api/estadias/${id}/anular`, { motivo: 'Me equivoqué' });
  assert.strictEqual(r.estado, 403);
  r = await admin('POST', `/api/estadias/${id}/anular`, {});
  assert.strictEqual(r.estado, 400, 'exige motivo');
  r = await admin('POST', `/api/estadias/${id}/anular`, { motivo: 'Habitación equivocada' });
  assert.strictEqual(r.estado, 200);
  const e = (await admin('GET', `/api/estadias/${id}`)).cuerpo;
  assert.strictEqual(e.estado, 'anulada');
  assert.strictEqual(e.pagado, 0);
  assert.strictEqual((await recep('GET', '/api/habitaciones')).cuerpo.find((x) => x.numero === '107').estado, 'disponible');
});
