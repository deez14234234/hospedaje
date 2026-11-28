// Ventas de consumos: cargadas a la habitación (se cobran en el check-out) o cobradas al momento.
// También "venta rápida" para quien no está alojado.
const express = require('express');
const { registrar } = require('../bitacora');
const { crearAlerta } = require('../alertas');
const { ruta, texto, entero, ErrorUsuario, transaccion } = require('../util');
const { ahora } = require('../tiempo');
const { METODOS } = require('./estadias');

const soles = (c) => `S/ ${(c / 100).toFixed(2)}`;

module.exports = function rutasVentas(db) {
  const r = express.Router();

  const insertarMov = db.prepare(`INSERT INTO movimientos_stock (fecha, producto_id, tipo, cantidad, stock_resultante, costo_unitario, usuario_id, referencia_id, nota)
                                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);

  r.get('/', ruta((req, res) => {
    const eid = Number(req.query.estadia_id) || 0;
    if (!eid) throw new ErrorUsuario('Indique la estadía.');
    const ventas = db.prepare(`SELECT v.*, u.nombre AS usuario FROM ventas v JOIN usuarios u ON u.id = v.usuario_id
                               WHERE v.estadia_id = ? ORDER BY v.id`).all(eid);
    for (const v of ventas) v.items = db.prepare('SELECT nombre, precio, cantidad, subtotal FROM venta_items WHERE venta_id = ? ORDER BY id').all(v.id);
    res.json(ventas);
  }));

  r.post('/', ruta((req, res) => {
    if (!['admin', 'recepcion'].includes(req.usuario.rol)) throw new ErrorUsuario('No tiene permiso para vender.', 403);
    const modo = req.body.modo === 'habitacion' ? 'habitacion' : 'inmediato';
    const cliente = texto(req.body.cliente, 'Cliente', { max: 80 });

    // Productos y cantidades (se juntan si el mismo producto viene dos veces)
    const pedidos = new Map();
    for (const x of Array.isArray(req.body.items) ? req.body.items : []) {
      const id = entero(x && x.producto_id, 'Producto', { min: 1 });
      const cant = entero(x.cantidad, 'Cantidad', { min: 1, max: 99 });
      pedidos.set(id, (pedidos.get(id) || 0) + cant);
    }
    if (!pedidos.size) throw new ErrorUsuario('Agregue al menos un producto.');
    if (pedidos.size > 50) throw new ErrorUsuario('Demasiados productos en una sola venta.');

    let estadia = null;
    if (req.body.estadia_id) {
      estadia = db.prepare(`SELECT e.*, h.numero AS habitacion, g.nombre AS huesped FROM estadias e
                            JOIN habitaciones h ON h.id = e.habitacion_id JOIN huespedes g ON g.id = e.huesped_id WHERE e.id = ?`).get(Number(req.body.estadia_id));
      if (!estadia) throw new ErrorUsuario('Estadía no encontrada.', 404);
    }
    if (modo === 'habitacion') {
      if (!estadia) throw new ErrorUsuario('Para cargar a la habitación debe elegir una estadía.');
      if (estadia.estado !== 'activa') throw new ErrorUsuario('Esta estadía ya terminó: no se pueden cargar consumos. Use "Cobrar ahora".');
    }
    const metodo = modo === 'inmediato' ? req.body.metodo : null;
    if (modo === 'inmediato' && !METODOS[metodo]) throw new ErrorUsuario('Elija el método de pago.');
    const referencia = texto(req.body.referencia, 'N.º de operación', { max: 60 });

    const t = ahora();
    const resultado = transaccion(db, () => {
      const lineas = [];
      for (const [id, cantidad] of pedidos) {
        const p = db.prepare('SELECT * FROM productos WHERE id = ?').get(id);
        if (!p || !p.activo) throw new ErrorUsuario('Uno de los productos no existe o está desactivado.');
        lineas.push({ p, cantidad, subtotal: p.precio * cantidad });
      }
      // Nunca dejar el stock negativo sin aviso: primero se pide confirmar
      const faltantes = lineas.filter((l) => l.cantidad > l.p.stock);
      if (faltantes.length && !req.body.confirmar_sin_stock) {
        throw new ErrorUsuario(
          `Stock insuficiente según el sistema: ${faltantes.map((l) => `${l.p.nombre} (hay ${l.p.stock}, vende ${l.cantidad})`).join(', ')}.`,
          409, { requiereConfirmacion: true, faltantes: faltantes.map((l) => ({ nombre: l.p.nombre, stock: l.p.stock, cantidad: l.cantidad })) },
        );
      }
      const total = lineas.reduce((s, l) => s + l.subtotal, 0);
      const vid = Number(db.prepare('INSERT INTO ventas (fecha, usuario_id, estadia_id, modo, cliente, total) VALUES (?, ?, ?, ?, ?, ?)')
        .run(t, req.usuario.id, estadia ? estadia.id : null, modo, cliente, total).lastInsertRowid);

      for (const l of lineas) {
        db.prepare('INSERT INTO venta_items (venta_id, producto_id, nombre, precio, costo, cantidad, subtotal) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run(vid, l.p.id, l.p.nombre, l.p.precio, l.p.costo, l.cantidad, l.subtotal);
        const nuevo = l.p.stock - l.cantidad;
        db.prepare('UPDATE productos SET stock = ? WHERE id = ?').run(nuevo, l.p.id);
        const mid = Number(insertarMov.run(t, l.p.id, 'venta', -l.cantidad, nuevo, l.p.costo, req.usuario.id, vid, null).lastInsertRowid);
        if (nuevo < 0) {
          crearAlerta(db, { tipo: 'stock_negativo', gravedad: 'media', detalle: `${l.p.nombre}: se vendió sin stock suficiente (quedó en ${nuevo}). Venta #${vid} por ${req.usuario.nombre}.`, usuarioId: req.usuario.id });
        } else if (l.p.stock > l.p.stock_minimo && nuevo <= l.p.stock_minimo) {
          crearAlerta(db, { tipo: 'stock_bajo', gravedad: 'baja', detalle: `${l.p.nombre}: quedan ${nuevo} (mínimo ${l.p.stock_minimo}).`, referencia: `stock_bajo:${l.p.id}:${mid}` });
        }
      }
      if (modo === 'inmediato') {
        db.prepare(`INSERT INTO pagos (estadia_id, venta_id, fecha, usuario_id, monto, metodo, concepto, referencia)
                    VALUES (NULL, ?, ?, ?, ?, ?, 'consumo', ?)`).run(vid, t, req.usuario.id, total, metodo, referencia);
      }
      const destino = estadia ? `Hab. ${estadia.habitacion} · ${estadia.huesped}` : `Venta rápida${cliente ? ` · ${cliente}` : ''}`;
      registrar(db, req.usuario.id, 'venta',
        `Venta #${vid} · ${destino} · ${lineas.map((l) => `${l.cantidad} × ${l.p.nombre}`).join(', ')} · ${soles(total)} · `
        + (modo === 'habitacion' ? 'cargado a la habitación' : `cobrado (${METODOS[metodo]})`));
      return { id: vid, total };
    });
    res.json({ ok: true, ...resultado });
  }));

  // Quitar (anular) una venta. Recepción: solo consumos cargados a una estadía en curso. Después del check-out o si ya se cobró: solo admin.
  r.post('/:id/anular', ruta((req, res) => {
    const v = db.prepare(`SELECT v.*, e.estado AS estado_estadia, h.numero AS habitacion FROM ventas v
                          LEFT JOIN estadias e ON e.id = v.estadia_id LEFT JOIN habitaciones h ON h.id = e.habitacion_id WHERE v.id = ?`).get(Number(req.params.id));
    if (!v) throw new ErrorUsuario('Venta no encontrada.', 404);
    if (v.anulada) throw new ErrorUsuario('Esta venta ya fue anulada.');
    const motivo = texto(req.body.motivo, 'Motivo', { requerido: true, max: 300 });
    const permitidoRecepcion = v.modo === 'habitacion' && v.estado_estadia === 'activa';
    if (req.usuario.rol !== 'admin' && !permitidoRecepcion) {
      throw new ErrorUsuario(v.modo === 'habitacion'
        ? 'La estadía ya terminó: solo el administrador puede quitar este consumo.'
        : 'Este consumo ya se cobró: solo el administrador puede anularlo.', 403);
    }
    const t = ahora();
    transaccion(db, () => {
      db.prepare('UPDATE ventas SET anulada = 1, anulada_por = ?, anulada_fecha = ?, motivo_anulacion = ? WHERE id = ?').run(req.usuario.id, t, motivo, v.id);
      const items = db.prepare('SELECT * FROM venta_items WHERE venta_id = ?').all(v.id);
      for (const it of items) {
        const p = db.prepare('SELECT stock FROM productos WHERE id = ?').get(it.producto_id);
        const nuevo = p.stock + it.cantidad;
        db.prepare('UPDATE productos SET stock = ? WHERE id = ?').run(nuevo, it.producto_id);
        insertarMov.run(t, it.producto_id, 'anulacion', it.cantidad, nuevo, it.costo, req.usuario.id, v.id, `Venta #${v.id} anulada`);
      }
      db.prepare('UPDATE pagos SET anulado = 1, anulado_por = ?, anulado_fecha = ?, motivo_anulacion = ? WHERE venta_id = ? AND anulado = 0')
        .run(req.usuario.id, t, `Venta anulada: ${motivo}`, v.id);
      const detalle = `Venta #${v.id}${v.habitacion ? ` (hab. ${v.habitacion})` : ' (venta rápida)'}: ${items.map((i) => `${i.cantidad} × ${i.nombre}`).join(', ')} · ${soles(v.total)}`;
      registrar(db, req.usuario.id, 'venta_anular', detalle, motivo);
      crearAlerta(db, { tipo: 'consumo_anulado', gravedad: 'media', detalle: `${detalle}. Motivo: ${motivo}`, usuarioId: req.usuario.id, estadiaId: v.estadia_id });
    });
    res.json({ ok: true });
  }));

  return r;
};
