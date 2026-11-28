// Pruebas de la Fase 4: pagos parciales, corrección/anulación de pagos y cierre de caja.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { levantar } = require('./ayuda');
const { fijarReloj } = require('../src/tiempo');
const { totalesPorMetodo } = require('../src/caja');

let s, admin, ana, beto, habs;
const hab = (n) => habs.find((x) => x.numero === n);

before(async () => {
  s = await levantar();
  admin = await s.admin();
  ana = await s.recepcionista(admin, 'ana');
  beto = await s.recepcionista(admin, 'beto');
  habs = (await ana('GET', '/api/habitaciones')).cuerpo;
});
after(() => { fijarReloj(null); s.cerrar(); });

test('totales por método: suma ingresos, resta devoluciones e ignora anulados', () => {
  const t = totalesPorMetodo([
    { monto: 6000, metodo: 'efectivo' },
    { monto: 9000, metodo: 'yape' },
    { monto: -2000, metodo: 'efectivo' },
    { monto: 5000, metodo: 'efectivo', anulado: 1 },
    { monto: 3000, metodo: 'tarjeta' },
  ]);
  assert.deepStrictEqual(t.porMetodo.efectivo, { ingresos: 6000, devoluciones: 2000, neto: 4000, cantidad: 2 });
  assert.strictEqual(t.porMetodo.yape.neto, 9000);
  assert.strictEqual(t.porMetodo.plin.neto, 0);
  assert.strictEqual(t.total, 16000);
  assert.strictEqual(t.cantidad, 4);
});

let estadiaId;

test('pagos parciales durante la estadía', async () => {
  fijarReloj('2026-10-01 15:00:00');
  let r = await ana('POST', '/api/estadias', {
    huesped: { nombre: 'Cliente Caja', tipo_doc: 'DNI', num_doc: '30303030' }, personas: 1, habitacion_id: hab('101').id,
    salida_prevista: '2026-10-04', adelanto: { monto: 60, metodo: 'efectivo' },
  });
  estadiaId = r.cuerpo.id;
  fijarReloj('2026-10-02 09:00:00');
  r = await ana('POST', `/api/estadias/${estadiaId}/pagos`, { metodo: 'yape', monto: '60', referencia: '998877' });
  assert.strictEqual(r.estado, 200);
  assert.strictEqual(r.cuerpo.pagado, 12000);
  r = await ana('POST', `/api/estadias/${estadiaId}/pagos`, { metodo: 'cheque', monto: 10 });
  assert.strictEqual(r.estado, 400, 'método no válido');
  r = await ana('POST', `/api/estadias/${estadiaId}/pagos`, { metodo: 'efectivo', monto: 0 });
  assert.strictEqual(r.estado, 400, 'monto cero');
});

test('solo el admin corrige o anula pagos, siempre con motivo', async () => {
  const pagos = (await ana('GET', `/api/estadias/${estadiaId}`)).cuerpo.pagos;
  const yape = pagos.find((p) => p.metodo === 'yape');
  let r = await ana('POST', `/api/pagos/${yape.id}/corregir`, { metodo: 'plin', motivo: 'x' });
  assert.strictEqual(r.estado, 403);
  r = await admin('POST', `/api/pagos/${yape.id}/corregir`, { metodo: 'plin' });
  assert.strictEqual(r.estado, 400, 'exige motivo');
  r = await admin('POST', `/api/pagos/${yape.id}/corregir`, { metodo: 'plin', referencia: '998877', motivo: 'Fue por Plin, no Yape' });
  assert.strictEqual(r.estado, 200);

  // Un pago duplicado por error se anula
  fijarReloj('2026-10-02 09:05:00');
  r = await ana('POST', `/api/estadias/${estadiaId}/pagos`, { metodo: 'efectivo', monto: 60 });
  r = await ana('POST', `/api/pagos/${r.cuerpo.id}/anular`, { motivo: 'duplicado' });
  assert.strictEqual(r.estado, 403);
  const dup = (await admin('GET', `/api/estadias/${estadiaId}`)).cuerpo.pagos.pop();
  r = await admin('POST', `/api/pagos/${dup.id}/anular`, { motivo: 'Se registró dos veces' });
  assert.strictEqual(r.estado, 200);
  r = await admin('POST', `/api/pagos/${dup.id}/anular`, { motivo: 'otra vez' });
  assert.strictEqual(r.estado, 400, 'ya anulado');
  assert.strictEqual((await ana('GET', `/api/estadias/${estadiaId}`)).cuerpo.pagado, 12000);
});

test('cierre de caja de la recepcionista con totales por método', async () => {
  // Beto cobra otra cosa: no debe aparecer en la caja de Ana
  fijarReloj('2026-10-02 10:00:00');
  const rb = await beto('POST', '/api/estadias', {
    huesped: { nombre: 'Cliente Beto', tipo_doc: 'DNI', num_doc: '40404040' }, personas: 1, habitacion_id: hab('102').id,
    salida_prevista: '2026-10-03', adelanto: { monto: 60, metodo: 'tarjeta' },
  });
  assert.strictEqual(rb.estado, 200);

  let r = await ana('GET', '/api/caja/actual');
  assert.strictEqual(r.cuerpo.cantidad, 2, 'adelanto en efectivo + pago corregido a Plin (el anulado no cuenta)');
  assert.strictEqual(r.cuerpo.porMetodo.efectivo.neto, 6000);
  assert.strictEqual(r.cuerpo.porMetodo.plin.neto, 6000);
  assert.strictEqual(r.cuerpo.porMetodo.yape.neto, 0);
  assert.strictEqual(r.cuerpo.efectivo_esperado, 6000);
  assert.strictEqual(r.cuerpo.pagos.length, 3, 'la lista muestra también el anulado');

  // El admin ve las dos cajas abiertas
  r = await admin('GET', '/api/caja/abiertas');
  assert.deepStrictEqual(r.cuerpo.map((x) => x.usuario).sort(), ['ana', 'beto']);
  r = await ana('GET', '/api/caja/abiertas');
  assert.strictEqual(r.estado, 403);

  // Diferencia sin observación: no se permite
  fijarReloj('2026-10-02 22:00:00');
  r = await ana('POST', '/api/caja/cerrar', { efectivo_contado: '55' });
  assert.strictEqual(r.estado, 400);
  assert.match(r.cuerpo.error, /diferencia/);
  r = await ana('POST', '/api/caja/cerrar', { efectivo_contado: '55', observacion: 'Faltan 5 soles, se dio vuelto de más' });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  const cierreId = r.cuerpo.id;

  // Caja queda vacía; volver a cerrar no se permite
  r = await ana('GET', '/api/caja/actual');
  assert.strictEqual(r.cuerpo.cantidad, 0);
  r = await ana('POST', '/api/caja/cerrar', { efectivo_contado: 0 });
  assert.strictEqual(r.estado, 400);

  // Detalle del cierre
  r = await ana('GET', `/api/caja/cierres/${cierreId}`);
  assert.strictEqual(r.cuerpo.total, 12000);
  assert.strictEqual(r.cuerpo.diferencia, -500);
  assert.strictEqual(r.cuerpo.totales.plin.neto, 6000);
  assert.strictEqual(r.cuerpo.cambios_posteriores, false);

  // Beto no puede ver el cierre de Ana; el admin sí
  r = await beto('GET', `/api/caja/cierres/${cierreId}`);
  assert.strictEqual(r.estado, 403);
  r = await beto('GET', '/api/caja/cierres');
  assert.strictEqual(r.cuerpo.length, 0);
  r = await admin('GET', '/api/caja/cierres');
  assert.strictEqual(r.cuerpo.length, 1);
});

test('pagos posteriores al cierre van a la nueva caja; corregir después del cierre se avisa', async () => {
  fijarReloj('2026-10-04 11:00:00');
  // Check-out: 3 noches × 60 = 180, pagado 120, cobra 60 en efectivo
  let r = await ana('POST', `/api/estadias/${estadiaId}/checkout`, { total_visto: 18000, pagos: [{ metodo: 'efectivo', monto: 60 }] });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  r = await ana('GET', '/api/caja/actual');
  assert.strictEqual(r.cuerpo.cantidad, 1);
  assert.strictEqual(r.cuerpo.efectivo_esperado, 6000);

  // En una estadía terminada no se puede anular un pago (dejaría deuda), pero sí corregir el método
  const pagos = (await admin('GET', `/api/estadias/${estadiaId}`)).cuerpo.pagos;
  const adelanto = pagos.find((p) => p.concepto === 'adelanto');
  r = await admin('POST', `/api/pagos/${adelanto.id}/anular`, { motivo: 'prueba' });
  assert.strictEqual(r.estado, 400);
  r = await admin('POST', `/api/pagos/${adelanto.id}/corregir`, { metodo: 'tarjeta', motivo: 'Fue con tarjeta' });
  assert.strictEqual(r.estado, 200);
  const cierre = (await admin('GET', `/api/caja/cierres/${adelanto.cierre_id}`)).cuerpo;
  assert.strictEqual(cierre.cambios_posteriores, true, 'el cierre avisa que algo cambió después');
  const bit = (await admin('GET', '/api/bitacora?texto=Fue con tarjeta')).cuerpo;
  assert.match(bit[0].detalle, /cierre de caja #/);
});
