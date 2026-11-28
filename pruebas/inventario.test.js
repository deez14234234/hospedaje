// Pruebas de v1.1 Fase 3: productos, consumos (ventas) e inventario.
const path = require('path');
const fs = require('fs');
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { levantar } = require('./ayuda');
const { fijarReloj } = require('../src/tiempo');
const { abrir } = require('../src/db');

let s, admin, recep, habs, gaseosa, agua, jabon, estadia;
const hab = (n) => habs.find((x) => x.numero === n);
const alertas = (tipo) => s.db.prepare('SELECT * FROM alertas WHERE tipo = ? ORDER BY id').all(tipo);
const stock = (id) => s.db.prepare('SELECT stock FROM productos WHERE id = ?').get(id).stock;

before(async () => {
  s = await levantar();
  admin = await s.admin();
  recep = await s.recepcionista(admin);
  habs = (await recep('GET', '/api/habitaciones')).cuerpo;
});
after(() => { fijarReloj(null); s.cerrar(); });

test('solo el admin crea y edita productos', async () => {
  let r = await recep('POST', '/api/productos', { nombre: 'Gaseosa', categoria: 'bebidas', precio: 3.5 });
  assert.strictEqual(r.estado, 403);
  r = await admin('POST', '/api/productos', { nombre: 'Gaseosa 500 ml', categoria: 'bebidas', precio: '3.50', costo: '2.00', stock: 10, stock_minimo: 3, icono: '🥤' });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  gaseosa = r.cuerpo.id;
  agua = (await admin('POST', '/api/productos', { nombre: 'Agua', categoria: 'bebidas', precio: 2, costo: 1, stock: 2, stock_minimo: 0 })).cuerpo.id;
  jabon = (await admin('POST', '/api/productos', { nombre: 'Jabón', categoria: 'aseo', precio: 1.5, stock: 5 })).cuerpo.id;
  r = await admin('POST', '/api/productos', { nombre: 'gaseosa 500 ML', categoria: 'bebidas', precio: 3 });
  assert.strictEqual(r.estado, 400, 'nombre repetido');
  r = await admin('POST', '/api/productos', { nombre: 'Raro', categoria: 'licores', precio: 3 });
  assert.strictEqual(r.estado, 400, 'categoría no válida');

  const lista = (await recep('GET', '/api/productos')).cuerpo;
  assert.strictEqual(lista.length, 3);
  assert.ok(!('costo' in lista[0]), 'la recepcionista no ve el costo');
});

test('consumo cargado a la habitación: baja el stock y se suma al check-out', async () => {
  fijarReloj('2026-06-01 15:00:00');
  estadia = (await recep('POST', '/api/estadias', {
    huesped: { nombre: 'Cliente Consumos', tipo_doc: 'DNI', num_doc: '80000001' }, personas: 1, habitacion_id: hab('101').id, salida_prevista: '2026-06-02',
  })).cuerpo.id;
  const r = await recep('POST', '/api/ventas', { estadia_id: estadia, modo: 'habitacion', items: [{ producto_id: gaseosa, cantidad: 2 }, { producto_id: jabon, cantidad: 1 }] });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  assert.strictEqual(r.cuerpo.total, 850);
  assert.strictEqual(stock(gaseosa), 8);
  assert.strictEqual(stock(jabon), 4);

  const e = (await recep('GET', `/api/estadias/${estadia}`)).cuerpo;
  assert.strictEqual(e.total_consumos, 850);
  assert.strictEqual(e.estimado, 6000 + 850);

  fijarReloj('2026-06-02 10:00:00');
  const liq = (await recep('GET', `/api/estadias/${estadia}/liquidacion`)).cuerpo;
  assert.strictEqual(liq.total_noches, 6000);
  assert.strictEqual(liq.total_consumos, 850);
  assert.strictEqual(liq.total, 6850);
  assert.deepStrictEqual(liq.consumos.map((c) => [c.nombre, c.cantidad]), [['Gaseosa 500 ml', 2], ['Jabón', 1]]);
});

test('la recepcionista quita un consumo cargado (con motivo) mientras la estadía sigue activa', async () => {
  const v = (await recep('POST', '/api/ventas', { estadia_id: estadia, modo: 'habitacion', items: [{ producto_id: gaseosa, cantidad: 1 }] })).cuerpo;
  assert.strictEqual(stock(gaseosa), 7);
  let r = await recep('POST', `/api/ventas/${v.id}/anular`, {});
  assert.strictEqual(r.estado, 400, 'exige motivo');
  r = await recep('POST', `/api/ventas/${v.id}/anular`, { motivo: 'Se marcó por error' });
  assert.strictEqual(r.estado, 200);
  assert.strictEqual(stock(gaseosa), 8, 'se devuelve el stock');
  assert.strictEqual(alertas('consumo_anulado').length, 1);
});

test('el check-out incluye los consumos en el total y en el ticket', async () => {
  const r = await recep('POST', `/api/estadias/${estadia}/checkout`, { total_visto: 6850, pagos: [{ metodo: 'efectivo', monto: 68.5 }] });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  const t = (await recep('GET', `/api/tickets/${r.cuerpo.ticket}`)).cuerpo;
  assert.strictEqual(t.total, 6850);
  assert.deepStrictEqual(t.consumos.map((c) => [c.nombre, c.cantidad, c.subtotal]), [['Gaseosa 500 ml', 2, 700], ['Jabón', 1, 150]]);
});

test('después del check-out, solo el admin puede quitar un consumo cargado', async () => {
  const ventas = (await recep('GET', `/api/ventas?estadia_id=${estadia}`)).cuerpo.filter((v) => !v.anulada);
  let r = await recep('POST', `/api/ventas/${ventas[0].id}/anular`, { motivo: 'x' });
  assert.strictEqual(r.estado, 403);
  r = await recep('POST', '/api/ventas', { estadia_id: estadia, modo: 'habitacion', items: [{ producto_id: agua, cantidad: 1 }] });
  assert.strictEqual(r.estado, 400, 'no se carga a una estadía terminada');
  r = await admin('POST', `/api/ventas/${ventas[0].id}/anular`, { motivo: 'El huésped lo devolvió' });
  assert.strictEqual(r.estado, 200);
});

test('venta rápida cobrada: entra a la caja; anularla es solo del admin', async () => {
  fijarReloj('2026-06-03 20:00:00');
  let r = await recep('POST', '/api/ventas', { modo: 'inmediato', items: [{ producto_id: agua, cantidad: 1 }] });
  assert.strictEqual(r.estado, 400, 'falta el método de pago');
  r = await recep('POST', '/api/ventas', { modo: 'inmediato', metodo: 'yape', cliente: 'Visitante', items: [{ producto_id: agua, cantidad: 1 }] });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  const vid = r.cuerpo.id;
  const caja = (await recep('GET', '/api/caja/actual')).cuerpo;
  const pago = caja.pagos.find((p) => p.venta_id === vid);
  assert.ok(pago, 'el cobro aparece en la caja');
  assert.strictEqual(pago.concepto, 'consumo');
  assert.strictEqual(pago.huesped, 'Visitante');
  assert.strictEqual(caja.porMetodo.yape.neto, 200);

  r = await admin('POST', `/api/pagos/${pago.id}/anular`, { motivo: 'x' });
  assert.strictEqual(r.estado, 400, 'el pago de una venta se anula anulando la venta');
  r = await recep('POST', `/api/ventas/${vid}/anular`, { motivo: 'x' });
  assert.strictEqual(r.estado, 403);
  r = await admin('POST', `/api/ventas/${vid}/anular`, { motivo: 'Cobro duplicado' });
  assert.strictEqual(r.estado, 200);
  assert.strictEqual((await recep('GET', '/api/caja/actual')).cuerpo.porMetodo.yape.neto, 0, 'el cobro anulado no cuenta');
});

test('stock: aviso antes de dejarlo negativo y alertas de stock bajo / sin stock', async () => {
  // Agua tiene 2 de stock
  let r = await recep('POST', '/api/ventas', { modo: 'inmediato', metodo: 'efectivo', items: [{ producto_id: agua, cantidad: 3 }] });
  assert.strictEqual(r.estado, 409);
  assert.strictEqual(r.cuerpo.requiereConfirmacion, true);
  assert.deepStrictEqual(r.cuerpo.faltantes, [{ nombre: 'Agua', stock: 2, cantidad: 3 }]);
  assert.strictEqual(stock(agua), 2, 'sin confirmar no se vende');
  r = await recep('POST', '/api/ventas', { modo: 'inmediato', metodo: 'efectivo', items: [{ producto_id: agua, cantidad: 3 }], confirmar_sin_stock: true });
  assert.strictEqual(r.estado, 200);
  assert.strictEqual(stock(agua), -1);
  assert.strictEqual(alertas('stock_negativo').length, 1);

  // Gaseosa: 10 en stock (el admin anuló la primera venta y volvió al stock), mínimo 3 → vender 7 deja 3 → alerta de stock bajo
  r = await recep('POST', '/api/ventas', { modo: 'inmediato', metodo: 'efectivo', items: [{ producto_id: gaseosa, cantidad: 7 }, { producto_id: jabon, cantidad: 1 }] });
  assert.strictEqual(r.estado, 200);
  assert.strictEqual(stock(gaseosa), 3);
  assert.strictEqual(alertas('stock_bajo').length, 1);
  r = await recep('POST', '/api/ventas', { modo: 'inmediato', metodo: 'efectivo', items: [{ producto_id: gaseosa, cantidad: 1 }] });
  assert.strictEqual(alertas('stock_bajo').length, 1, 'no se repite mientras sigue bajo');
});

test('ingreso de mercadería y conteo físico (diferencias = alerta)', async () => {
  let r = await recep('POST', `/api/productos/${gaseosa}/ingreso`, { cantidad: 10 });
  assert.strictEqual(r.estado, 403);
  r = await admin('POST', `/api/productos/${gaseosa}/ingreso`, { cantidad: 10, costo: '2.20', nota: 'Factura 001' });
  assert.strictEqual(r.estado, 200);
  assert.strictEqual(stock(gaseosa), 12); // 2 + 10
  assert.strictEqual(s.db.prepare('SELECT costo FROM productos WHERE id = ?').get(gaseosa).costo, 220);

  // Conteo: gaseosa 10 (faltan 2), jabón 4 (cuadra)
  r = await admin('POST', '/api/productos/conteos', { items: [{ producto_id: gaseosa, contado: 10 }, { producto_id: jabon, contado: 4 }, { producto_id: agua, contado: '' }], nota: 'Conteo mensual' });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  assert.strictEqual(r.cuerpo.diferencias.length, 1);
  assert.strictEqual(r.cuerpo.diferencias[0].diferencia, -2);
  assert.strictEqual(stock(gaseosa), 10, 'el stock queda como lo contado');
  assert.strictEqual(stock(agua), -1, 'lo que no se contó no cambia');
  const a = alertas('inventario_diferencia');
  assert.strictEqual(a.length, 1);
  assert.strictEqual(a[0].gravedad, 'alta');
  const movs = (await admin('GET', `/api/productos/movimientos?producto_id=${gaseosa}`)).cuerpo;
  assert.deepStrictEqual(movs.slice(0, 2).map((m) => m.tipo), ['conteo', 'ingreso']);
});

test('reporte de ventas por producto con ganancia', async () => {
  const r = await admin('GET', '/api/reportes/ventas?desde=2026-06-01&hasta=2026-06-30');
  assert.strictEqual(r.estado, 200);
  const f = r.cuerpo.tablas[0].filas;
  const g = f.find((x) => x.producto === 'Gaseosa 500 ml');
  // Vendidas válidas: 7 + 1 = 8 (la venta de la estadía fue anulada) → ingreso 28.00, costo 8 × 2.00 = 16.00
  assert.strictEqual(g.cantidad, 8);
  assert.strictEqual(g.ingreso, 2800);
  assert.strictEqual(g.ganancia, 2800 - 1600);
  const j = f.find((x) => x.producto === 'Jabón');
  assert.strictEqual(j.ganancia, null, 'sin costo registrado no se calcula ganancia');
});

test('la actualización de la base de datos conserva todos los pagos existentes', () => {
  const ruta = path.join(__dirname, '..', 'prueba-tmp', `migrar8-${process.pid}`, 'hotel.db');
  fs.rmSync(path.dirname(ruta), { recursive: true, force: true });
  let db = abrir(ruta, { hastaVersion: 7 });
  db.prepare("INSERT INTO huespedes (nombre, nombre_busqueda, tipo_doc, num_doc, creado, actualizado) VALUES ('X', 'x', 'DNI', '11111111', 't', 't')").run();
  db.prepare("INSERT INTO estadias (huesped_id, habitacion_id, personas, entrada, noche_inicio, salida_prevista) VALUES (1, 1, 1, '2026-01-01 10:00:00', '2026-01-01', '2026-01-02')").run();
  for (const m of [5000, 7000, -2000]) {
    db.prepare("INSERT INTO pagos (estadia_id, fecha, usuario_id, monto, metodo, concepto) VALUES (1, '2026-01-01', 1, ?, 'efectivo', ?)").run(m, m < 0 ? 'devolucion' : 'pago');
  }
  db.close();
  db = abrir(ruta);
  const r = db.prepare('SELECT COUNT(*) n, SUM(monto) s FROM pagos').get();
  assert.deepStrictEqual([r.n, r.s], [3, 10000]);
  db.close();
  fs.rmSync(path.dirname(ruta), { recursive: true, force: true });
});
