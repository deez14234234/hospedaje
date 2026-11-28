// Pruebas del cálculo de noches y montos.
const { test } = require('node:test');
const assert = require('node:assert');
const c = require('../src/calculo');

const conf = { hora_checkout: '12:00', tolerancia_minutos: '30', hora_madrugada: '06:00' };
const noches = (entrada, salida, cf = conf) => c.contarNoches(c.nocheDe(entrada, cf), salida, cf);

test('noche de llegada: madrugada cuenta como la noche anterior', () => {
  assert.strictEqual(c.nocheDe('2026-03-10 15:00:00', conf), '2026-03-10');
  assert.strictEqual(c.nocheDe('2026-03-10 03:00:00', conf), '2026-03-09');
  assert.strictEqual(c.nocheDe('2026-03-10 05:59:59', conf), '2026-03-09');
  assert.strictEqual(c.nocheDe('2026-03-10 06:00:00', conf), '2026-03-10');
  assert.strictEqual(c.nocheDe('2026-03-10 10:00:00', conf), '2026-03-10', 'entrada temprana = noche de ese día');
  assert.strictEqual(c.nocheDe('2026-03-01 02:00:00', conf), '2026-02-28', 'cambio de mes');
  assert.strictEqual(c.nocheDe('2026-01-01 01:00:00', conf), '2025-12-31', 'cambio de año');
});

test('caso normal: entra en la tarde, sale al día siguiente antes de las 12', () => {
  assert.strictEqual(noches('2026-03-10 15:00:00', '2026-03-11 11:00:00'), 1);
  assert.strictEqual(noches('2026-03-10 15:00:00', '2026-03-13 09:30:00'), 3);
});

test('tolerancia de 30 minutos', () => {
  assert.strictEqual(noches('2026-03-10 15:00:00', '2026-03-11 12:00:00'), 1);
  assert.strictEqual(noches('2026-03-10 15:00:00', '2026-03-11 12:30:00'), 1, '12:30 aún está dentro');
  assert.strictEqual(noches('2026-03-10 15:00:00', '2026-03-11 12:30:59'), 1, '12:30 y segundos sigue siendo 12:30');
  assert.strictEqual(noches('2026-03-10 15:00:00', '2026-03-11 12:31:00'), 2, 'pasada la tolerancia: noche adicional');
  assert.strictEqual(noches('2026-03-10 15:00:00', '2026-03-11 18:00:00'), 2);
});

test('tolerancia configurable', () => {
  const sinTol = { ...conf, tolerancia_minutos: '0' };
  assert.strictEqual(noches('2026-03-10 15:00:00', '2026-03-11 12:00:00', sinTol), 1);
  assert.strictEqual(noches('2026-03-10 15:00:00', '2026-03-11 12:01:00', sinTol), 2);
  const hora = { ...conf, tolerancia_minutos: '60' };
  assert.strictEqual(noches('2026-03-10 15:00:00', '2026-03-11 12:59:00', hora), 1);
  assert.strictEqual(noches('2026-03-10 15:00:00', '2026-03-11 13:01:00', hora), 2);
});

test('entrada de madrugada', () => {
  // Entra 3am, sale ese mismo día a las 11am: 1 noche (la anterior)
  assert.strictEqual(noches('2026-03-10 03:00:00', '2026-03-10 11:00:00'), 1);
  // Entra 3am, sale al día siguiente 11am: 2 noches
  assert.strictEqual(noches('2026-03-10 03:00:00', '2026-03-11 11:00:00'), 2);
  // Entra 3am, se queda hasta las 2pm del mismo día: 2 noches (pasó la tolerancia)
  assert.strictEqual(noches('2026-03-10 03:00:00', '2026-03-10 14:00:00'), 2);
});

test('entrada temprana (entre 6:00 y 12:00)', () => {
  assert.strictEqual(noches('2026-03-10 10:00:00', '2026-03-11 11:00:00'), 1);
  assert.strictEqual(noches('2026-03-10 07:00:00', '2026-03-10 11:30:00'), 1, 'mínimo 1 noche');
});

test('mínimo 1 noche', () => {
  assert.strictEqual(noches('2026-03-10 15:00:00', '2026-03-10 16:00:00'), 1);
  assert.strictEqual(noches('2026-03-10 23:00:00', '2026-03-10 23:30:00'), 1);
});

test('cruce de mes y año bisiesto', () => {
  assert.strictEqual(noches('2028-02-28 15:00:00', '2028-03-01 10:00:00'), 2, '2028 es bisiesto (29 de febrero)');
  assert.strictEqual(noches('2026-02-28 15:00:00', '2026-03-01 10:00:00'), 1);
  assert.strictEqual(noches('2026-12-30 20:00:00', '2027-01-02 11:00:00'), 3);
});

test('liquidación simple: noches × tarifa', () => {
  const tramos = [{ id: 1, numero: '101', tarifa: 6000, desde_noche: '2026-03-10' }];
  const l = c.liquidar({ nocheInicio: '2026-03-10', salida: '2026-03-13 11:00:00', tramos, conf });
  assert.strictEqual(l.noches, 3);
  assert.strictEqual(l.total, 18000);
  assert.strictEqual(l.detalle.length, 1);
  assert.strictEqual(l.pasoTolerancia, false);
  assert.strictEqual(l.horaLimite, '12:30');
});

test('liquidación pasada la tolerancia avisa y cobra la noche extra', () => {
  const tramos = [{ id: 1, numero: '113', tarifa: 9000, desde_noche: '2026-03-10' }];
  const l = c.liquidar({ nocheInicio: '2026-03-10', salida: '2026-03-11 13:15:00', tramos, conf });
  assert.strictEqual(l.noches, 2);
  assert.strictEqual(l.total, 18000);
  assert.strictEqual(l.pasoTolerancia, true);
  assert.strictEqual(l.nocheExtraPorHora, true);
});

test('si entra y sale el mismo día, no se avisa de "noche extra" (es la primera noche)', () => {
  const tramos = [{ id: 1, numero: '101', tarifa: 6000, desde_noche: '2026-03-10' }];
  const l = c.liquidar({ nocheInicio: '2026-03-10', salida: '2026-03-10 14:00:00', tramos, conf });
  assert.strictEqual(l.noches, 1);
  assert.strictEqual(l.nocheExtraPorHora, false);
});

test('liquidación con cambio de habitación y tarifas distintas', () => {
  // 2 noches en la simple (S/ 60) y luego 2 en la doble (S/ 90)
  const tramos = [
    { id: 1, numero: '101', tarifa: 6000, desde_noche: '2026-03-10' },
    { id: 2, numero: '113', tarifa: 9000, desde_noche: '2026-03-12' },
  ];
  const l = c.liquidar({ nocheInicio: '2026-03-10', salida: '2026-03-14 10:00:00', tramos, conf });
  assert.strictEqual(l.noches, 4);
  assert.strictEqual(l.total, 6000 * 2 + 9000 * 2);
  assert.deepStrictEqual(l.detalle.map((d) => [d.habitacion, d.noches, d.subtotal]), [['101', 2, 12000], ['113', 2, 18000]]);
});

test('cambio de habitación el mismo día de llegada: vale la última tarifa', () => {
  const tramos = [
    { id: 1, numero: '101', tarifa: 6000, desde_noche: '2026-03-10' },
    { id: 2, numero: '121', tarifa: 8000, desde_noche: '2026-03-10' },
  ];
  const l = c.liquidar({ nocheInicio: '2026-03-10', salida: '2026-03-11 10:00:00', tramos, conf });
  assert.strictEqual(l.total, 8000);
  assert.strictEqual(l.detalle.length, 1);
});

test('noches previstas', () => {
  assert.strictEqual(c.nochesPrevistas('2026-03-10', '2026-03-12'), 2);
  assert.strictEqual(c.nochesPrevistas('2026-03-10', '2026-03-10'), 1);
});
