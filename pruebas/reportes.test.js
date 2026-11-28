// Pruebas de la Fase 5: reportes y exportación a Excel.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const ExcelJS = require('exceljs');
const { levantar } = require('./ayuda');
const { fijarReloj } = require('../src/tiempo');
const { claveGrupo, etiquetaGrupo } = require('../src/reportes');

let s, admin, recep, habs;
const hab = (n) => habs.find((x) => x.numero === n);

before(async () => {
  s = await levantar();
  admin = await s.admin();
  recep = await s.recepcionista(admin);
  habs = (await recep('GET', '/api/habitaciones')).cuerpo;

  // Escenario:
  //  - 01/03 15:00 entra a la 101 (S/ 60) hasta el 03/03, adelanto S/ 60 en efectivo
  //  - 02/03 10:00 entran 2 personas a la 113 (S/ 90) hasta el 04/03, adelanto S/ 90 por Yape
  //  - 03/03 11:00 sale la 101: 2 noches = S/ 120, cobra S/ 60 en efectivo
  fijarReloj('2026-03-01 15:00:00');
  let r = await recep('POST', '/api/estadias', { huesped: { nombre: 'Uno Uno', tipo_doc: 'DNI', num_doc: '10000001', nacionalidad: 'Peruana' }, personas: 1, habitacion_id: hab('101').id, salida_prevista: '2026-03-03', adelanto: { monto: 60, metodo: 'efectivo' } });
  const e101 = r.cuerpo.id;
  fijarReloj('2026-03-02 10:00:00');
  r = await recep('POST', '/api/estadias', { huesped: { nombre: 'Dos Dos', tipo_doc: 'PASAPORTE', num_doc: 'X1234567', nacionalidad: 'Chilena' }, personas: 2, habitacion_id: hab('113').id, salida_prevista: '2026-03-04', adelanto: { monto: 90, metodo: 'yape' } });
  fijarReloj('2026-03-03 11:00:00');
  r = await recep('POST', `/api/estadias/${e101}/checkout`, { total_visto: 12000, pagos: [{ metodo: 'efectivo', monto: 60 }] });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  fijarReloj('2026-03-03 20:00:00');
});
after(() => { fijarReloj(null); s.cerrar(); });

test('agrupación por semana (lunes) y por mes', () => {
  assert.strictEqual(claveGrupo('2026-03-01', 'semana'), '2026-02-23', 'el 01/03/2026 es domingo');
  assert.strictEqual(claveGrupo('2026-03-02', 'semana'), '2026-03-02', 'el 02/03/2026 es lunes');
  assert.strictEqual(claveGrupo('2026-03-15', 'mes'), '2026-03');
  assert.strictEqual(etiquetaGrupo('2026-03', 'mes'), 'marzo 2026');
  assert.strictEqual(etiquetaGrupo('2026-03-02', 'dia'), 'lun 02/03/2026');
});

test('solo el admin ve los reportes', async () => {
  const r = await recep('GET', '/api/reportes/ocupacion');
  assert.strictEqual(r.estado, 403);
});

test('ocupación por día (sin contar noches futuras)', async () => {
  const r = await admin('GET', '/api/reportes/ocupacion?desde=2026-03-01&hasta=2026-03-05&agrupar=dia');
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  const t = r.cuerpo.tablas[0];
  assert.deepStrictEqual(t.filas.map((f) => f.ocupadas), [1, 2, 1], 'noches 01, 02 y 03 (el 04 y 05 son futuras)');
  assert.deepStrictEqual(t.filas.map((f) => f.personas), [1, 3, 2]);
  assert.strictEqual(t.total.ocupadas, 4);
  assert.strictEqual(t.total.disponibles, 66);
  assert.ok(Math.abs(t.total.porcentaje - 4 / 66) < 1e-9);
  assert.match(r.cuerpo.subtitulo, /solo hasta la noche de hoy/);

  const mes = await admin('GET', '/api/reportes/ocupacion?desde=2026-03-01&hasta=2026-03-31&agrupar=mes');
  assert.strictEqual(mes.cuerpo.tablas[0].filas.length, 1);
  assert.strictEqual(mes.cuerpo.tablas[0].filas[0].periodo, 'marzo 2026');
});

test('ingresos por periodo, por método y por recepcionista', async () => {
  const r = await admin('GET', '/api/reportes/ingresos?desde=2026-03-01&hasta=2026-03-03');
  const [porPeriodo, porUsuario, detalle] = r.cuerpo.tablas;
  assert.deepStrictEqual(porPeriodo.filas.map((f) => [f.efectivo, f.yape, f.total]), [[6000, 0, 6000], [0, 9000, 9000], [6000, 0, 6000]]);
  assert.strictEqual(porPeriodo.total.total, 21000);
  assert.strictEqual(porPeriodo.total.efectivo, 12000);
  assert.strictEqual(porUsuario.filas.length, 1);
  assert.strictEqual(detalle.filas.length, 3);

  const semana = await admin('GET', '/api/reportes/ingresos?desde=2026-03-01&hasta=2026-03-03&agrupar=semana');
  assert.deepStrictEqual(semana.cuerpo.tablas[0].filas.map((f) => f.periodo), ['Semana del 23/02/2026', 'Semana del 02/03/2026']);

  const mal = await admin('GET', '/api/reportes/ingresos?desde=2026-03-05&hasta=2026-03-01');
  assert.strictEqual(mal.estado, 400);
});

test('huéspedes actuales, llegadas y salidas, resumen de hoy', async () => {
  let r = await admin('GET', '/api/reportes/actuales');
  assert.strictEqual(r.cuerpo.tablas[0].filas.length, 1);
  assert.strictEqual(r.cuerpo.tablas[0].filas[0].documento, 'Pasaporte X1234567');
  assert.strictEqual(r.cuerpo.tablas[0].total.personas, 2);

  r = await admin('GET', '/api/reportes/llegadas-salidas?fecha=2026-03-03');
  const [llegadas, salidas, pendientes] = r.cuerpo.tablas;
  assert.strictEqual(llegadas.filas.length, 0);
  assert.strictEqual(salidas.filas.length, 1);
  assert.strictEqual(salidas.filas[0].total, 12000);
  assert.strictEqual(pendientes.filas.length, 0);
  r = await admin('GET', '/api/reportes/llegadas-salidas?fecha=2026-03-04');
  assert.strictEqual(r.cuerpo.tablas[2].filas.length, 1, 'la 113 debe salir el 04/03');
  r = await admin('GET', '/api/reportes/llegadas-salidas?fecha=2026-03-02');
  assert.strictEqual(r.cuerpo.tablas[0].filas[0].habitacion, '113');

  r = await admin('GET', '/api/reportes/hoy');
  assert.strictEqual(r.cuerpo.habitaciones.ocupada, 1);
  assert.strictEqual(r.cuerpo.personas, 2);
  assert.strictEqual(r.cuerpo.salidas, 1);
  assert.strictEqual(r.cuerpo.ingresos, 6000);
});

test('exportar a Excel: archivo válido con hojas, totales y formatos', async () => {
  const r = await admin('GET', '/api/reportes/ingresos?desde=2026-03-01&hasta=2026-03-03&formato=xlsx');
  assert.strictEqual(r.estado, 200);
  const buf = Buffer.from(r.cuerpo);
  assert.strictEqual(buf.slice(0, 2).toString(), 'PK', 'un .xlsx es un archivo comprimido');

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  assert.deepStrictEqual(wb.worksheets.map((w) => w.name), ['Por periodo', 'Por recepcionista', 'Detalle de pagos']);
  const ws = wb.getWorksheet('Por periodo');
  const valores = [];
  ws.eachRow((fila) => valores.push(fila.values.slice(1)));
  const total = valores.find((v) => v[0] === 'TOTAL');
  assert.strictEqual(total[total.length - 1], 210, 'total S/ 210 como número');
  assert.strictEqual(ws.getColumn(8).numFmt, '"S/ "#,##0.00');

  // Fechas como fechas reales de Excel
  const det = wb.getWorksheet('Detalle de pagos');
  let primeraFecha = null;
  det.eachRow((fila) => { if (!primeraFecha && fila.getCell(1).value instanceof Date) primeraFecha = fila.getCell(1).value; });
  assert.strictEqual(primeraFecha.toISOString(), '2026-03-01T15:00:00.000Z');

  for (const tipo of ['ocupacion?desde=2026-03-01&hasta=2026-03-03&', 'actuales?', 'llegadas-salidas?fecha=2026-03-03&']) {
    const x = await admin('GET', `/api/reportes/${tipo}formato=xlsx`);
    assert.strictEqual(x.estado, 200, tipo);
  }
});
