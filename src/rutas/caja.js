// Caja: lo cobrado por cada usuario que aún no se cerró, cierre de caja e historial de cierres.
const express = require('express');
const auth = require('../auth');
const { registrar } = require('../bitacora');
const { ruta, texto, centimos, ErrorUsuario, transaccion } = require('../util');
const { ahora, formatoFechaHora } = require('../tiempo');
const { totalesPorMetodo } = require('../caja');
const { crearAlerta } = require('../alertas');
const { turnoAbierto } = require('./turnos');

const soles = (c) => `S/ ${(c / 100).toFixed(2)}`;

module.exports = function rutasCaja(db) {
  const r = express.Router();

  // Incluye pagos de estadías y de ventas de consumos (con o sin habitación)
  const pagosDe = (where, ...params) => db.prepare(`
    SELECT p.id, p.fecha, p.monto, p.metodo, p.concepto, p.referencia, p.anulado, p.motivo_anulacion, p.cierre_id,
           p.usuario_id, p.venta_id, u.nombre AS usuario, h.numero AS habitacion,
           COALESCE(g.nombre, v.cliente, 'Venta rápida') AS huesped, e.id AS estadia_id
    FROM pagos p JOIN usuarios u ON u.id = p.usuario_id
    LEFT JOIN ventas v ON v.id = p.venta_id
    LEFT JOIN estadias e ON e.id = COALESCE(p.estadia_id, v.estadia_id)
    LEFT JOIN habitaciones h ON h.id = e.habitacion_id LEFT JOIN huespedes g ON g.id = e.huesped_id
    WHERE ${where} ORDER BY p.id`).all(...params);

  /** Caja abierta: pagos sin cerrar + fondo del turno. Efectivo esperado = fondo recibido + efectivo cobrado. */
  function cajaAbierta(usuarioId) {
    const pagos = pagosDe('p.usuario_id = ? AND p.cierre_id IS NULL', usuarioId);
    const t = totalesPorMetodo(pagos);
    const turno = turnoAbierto(db, usuarioId);
    const fondo = turno ? turno.fondo_contado : 0;
    return {
      pagos,
      ...t,
      turno,
      fondo,
      desde: turno ? turno.inicio : (pagos.length ? pagos[0].fecha : null),
      hasta: pagos.length ? pagos[pagos.length - 1].fecha : null,
      efectivo_cobrado: t.porMetodo.efectivo.neto,
      efectivo_esperado: fondo + t.porMetodo.efectivo.neto,
    };
  }

  // Mi caja abierta (lo que cobré y aún no cerré)
  r.get('/actual', ruta((req, res) => res.json(cajaAbierta(req.usuario.id))));

  // Admin: cajas abiertas de todos los usuarios
  r.get('/abiertas', auth.requiereAdmin, ruta((req, res) => {
    const usuarios = db.prepare(`
      SELECT u.id, u.nombre, u.usuario FROM usuarios u
      WHERE u.id IN (SELECT usuario_id FROM pagos WHERE cierre_id IS NULL) OR u.id IN (SELECT usuario_id FROM turnos WHERE fin IS NULL)
      ORDER BY u.nombre`).all();
    res.json(usuarios.map((u) => {
      const c = cajaAbierta(u.id);
      return { usuario_id: u.id, nombre: u.nombre, usuario: u.usuario, desde: c.desde, hasta: c.hasta, cantidad: c.cantidad, total: c.total, porMetodo: c.porMetodo, fondo: c.fondo, efectivo_esperado: c.efectivo_esperado };
    }));
  }));

  // Cerrar mi caja
  r.post('/cerrar', ruta((req, res) => {
    const contado = centimos(req.body.efectivo_contado, 'Efectivo contado', { min: 0, max: 1000000 });
    const observacion = texto(req.body.observacion, 'Observación', { max: 500 });
    const t = ahora();
    const resultado = transaccion(db, () => {
      const c = cajaAbierta(req.usuario.id);
      if (!c.pagos.length && !c.turno) throw new ErrorUsuario('No tiene pagos pendientes de cierre.');
      // Si alguien cobró algo mientras tenía la pantalla abierta, se pide revisar
      if (req.body.cantidad_vista !== undefined && Number(req.body.cantidad_vista) !== c.pagos.length) {
        throw new ErrorUsuario('Se registraron pagos nuevos desde que abrió la pantalla. Revise los totales de nuevo.', 409);
      }
      const diferencia = contado - c.efectivo_esperado;
      if (diferencia !== 0 && !observacion) {
        throw new ErrorUsuario(`El efectivo contado no coincide (diferencia ${diferencia > 0 ? '+' : '−'}${soles(Math.abs(diferencia))}). Escriba una observación explicando la diferencia.`);
      }
      const info = db.prepare(`INSERT INTO cierres_caja (usuario_id, fecha, desde, hasta, cantidad_pagos, totales, total, efectivo_esperado, efectivo_contado, diferencia, observacion, fondo, turno_id)
                               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(req.usuario.id, t, c.desde, c.hasta || t, c.pagos.length, JSON.stringify(c.porMetodo), c.total, c.efectivo_esperado, contado, diferencia, observacion, c.fondo, c.turno ? c.turno.id : null);
      const id = Number(info.lastInsertRowid);
      const marcar = db.prepare('UPDATE pagos SET cierre_id = ? WHERE id = ?');
      for (const p of c.pagos) marcar.run(id, p.id);
      if (c.turno) db.prepare('UPDATE turnos SET fin = ?, cierre_id = ? WHERE id = ?').run(t, id, c.turno.id);
      registrar(db, req.usuario.id, 'caja_cierre',
        `Cierre #${id}: ${c.cantidad} pago(s), total ${soles(c.total)}${c.fondo ? `, fondo ${soles(c.fondo)}` : ''}, efectivo esperado ${soles(c.efectivo_esperado)}, contado ${soles(contado)}`
        + (diferencia ? `, diferencia ${diferencia > 0 ? '+' : '−'}${soles(Math.abs(diferencia))}` : ''), observacion);
      if (diferencia) {
        crearAlerta(db, {
          tipo: 'caja_diferencia',
          gravedad: diferencia < 0 ? 'alta' : 'media',
          detalle: `Cierre #${id} de ${req.usuario.nombre}: efectivo esperado ${soles(c.efectivo_esperado)}, contado ${soles(contado)} `
            + `(${diferencia < 0 ? 'falta' : 'sobra'} ${soles(Math.abs(diferencia))}). Observación: ${observacion}`,
          usuarioId: req.usuario.id,
        });
      }
      return { id };
    });
    res.json({ ok: true, ...resultado });
  }));

  // Historial de cierres. La recepcionista solo ve los suyos.
  r.get('/cierres', ruta((req, res) => {
    const cond = [];
    const params = [];
    if (req.usuario.rol !== 'admin') { cond.push('c.usuario_id = ?'); params.push(req.usuario.id); }
    else if (req.query.usuario_id) { cond.push('c.usuario_id = ?'); params.push(Number(req.query.usuario_id)); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(req.query.desde || '')) { cond.push('c.fecha >= ?'); params.push(`${req.query.desde} 00:00:00`); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(req.query.hasta || '')) { cond.push('c.fecha <= ?'); params.push(`${req.query.hasta} 23:59:59`); }
    const filas = db.prepare(`
      SELECT c.*, u.nombre AS usuario FROM cierres_caja c JOIN usuarios u ON u.id = c.usuario_id
      ${cond.length ? `WHERE ${cond.join(' AND ')}` : ''} ORDER BY c.id DESC LIMIT 500`).all(...params);
    for (const f of filas) f.totales = JSON.parse(f.totales);
    res.json(filas);
  }));

  r.get('/cierres/:id', ruta((req, res) => {
    const c = db.prepare('SELECT c.*, u.nombre AS usuario FROM cierres_caja c JOIN usuarios u ON u.id = c.usuario_id WHERE c.id = ?')
      .get(Number(req.params.id));
    if (!c) throw new ErrorUsuario('Cierre no encontrado.', 404);
    if (req.usuario.rol !== 'admin' && c.usuario_id !== req.usuario.id) throw new ErrorUsuario('Solo puede ver sus propios cierres.', 403);
    c.totales = JSON.parse(c.totales);
    c.pagos = pagosDe('p.cierre_id = ?', c.id);
    // Avisa si algún pago fue anulado o cambió de método después del cierre
    const actual = totalesPorMetodo(c.pagos);
    c.cambios_posteriores = actual.total !== c.total
      || Object.keys(c.totales).some((m) => c.totales[m].neto !== actual.porMetodo[m].neto);
    c.fecha_texto = formatoFechaHora(c.fecha);
    res.json(c);
  }));

  return r;
};
