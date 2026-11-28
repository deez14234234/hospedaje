// Pagos: corregir el método o anular (solo administrador, siempre con motivo).
const express = require('express');
const auth = require('../auth');
const { registrar } = require('../bitacora');
const { ruta, texto, ErrorUsuario, transaccion } = require('../util');
const { ahora, formatoFechaHora } = require('../tiempo');
const { METODOS } = require('./estadias');
const { crearAlerta } = require('../alertas');

const soles = (c) => `S/ ${(c / 100).toFixed(2)}`;

module.exports = function rutasPagos(db) {
  const r = express.Router();
  r.use(auth.requiereAdmin);

  function buscar(id) {
    const p = db.prepare(`
      SELECT p.*, e.estado AS estado_estadia, COALESCE(h.numero, '—') AS habitacion,
             COALESCE(g.nombre, v.cliente, 'Venta rápida') AS huesped, u.nombre AS usuario
      FROM pagos p JOIN usuarios u ON u.id = p.usuario_id
      LEFT JOIN ventas v ON v.id = p.venta_id
      LEFT JOIN estadias e ON e.id = COALESCE(p.estadia_id, v.estadia_id)
      LEFT JOIN habitaciones h ON h.id = e.habitacion_id LEFT JOIN huespedes g ON g.id = e.huesped_id
      WHERE p.id = ?`).get(Number(id));
    if (!p) throw new ErrorUsuario('Pago no encontrado.', 404);
    if (p.anulado) throw new ErrorUsuario('Este pago ya está anulado.');
    return p;
  }

  const descripcion = (p) =>
    `Pago #${p.id} de ${soles(Math.abs(p.monto))} (${METODOS[p.metodo]}, ${formatoFechaHora(p.fecha)}, registró ${p.usuario}) · Hab. ${p.habitacion} · ${p.huesped}`
    + (p.cierre_id ? ` · ya incluido en el cierre de caja #${p.cierre_id}` : '');

  // Corregir el método de pago o el número de operación
  r.post('/:id/corregir', ruta((req, res) => {
    const p = buscar(req.params.id);
    const motivo = texto(req.body.motivo, 'Motivo', { requerido: true, max: 300 });
    const metodo = req.body.metodo;
    if (!METODOS[metodo]) throw new ErrorUsuario('Método de pago no válido.');
    const referencia = texto(req.body.referencia, 'N.º de operación', { max: 60 });
    if (metodo === p.metodo && (referencia || '') === (p.referencia || '')) throw new ErrorUsuario('No hay cambios.');
    transaccion(db, () => {
      db.prepare('UPDATE pagos SET metodo = ?, referencia = ? WHERE id = ?').run(metodo, referencia, p.id);
      const cambios = [];
      if (metodo !== p.metodo) cambios.push(`método ${METODOS[p.metodo]} → ${METODOS[metodo]}`);
      if ((referencia || '') !== (p.referencia || '')) cambios.push(`operación "${p.referencia || ''}" → "${referencia || ''}"`);
      registrar(db, req.usuario.id, 'pago_corregir', `${descripcion(p)}: ${cambios.join(', ')}`, motivo);
    });
    res.json({ ok: true });
  }));

  // Anular un pago (solo de estadías activas: en una cerrada dejaría saldo pendiente)
  r.post('/:id/anular', ruta((req, res) => {
    const p = buscar(req.params.id);
    const motivo = texto(req.body.motivo, 'Motivo', { requerido: true, max: 300 });
    if (p.venta_id) throw new ErrorUsuario('Este pago es de una venta de consumos: anule la venta (así también se devuelve el stock).');
    if (p.estado_estadia !== 'activa') {
      throw new ErrorUsuario('Solo se pueden anular pagos de estadías en curso. En estadías terminadas puede corregir el método de pago.');
    }
    transaccion(db, () => {
      db.prepare('UPDATE pagos SET anulado = 1, anulado_por = ?, anulado_fecha = ?, motivo_anulacion = ? WHERE id = ?')
        .run(req.usuario.id, ahora(), motivo, p.id);
      registrar(db, req.usuario.id, 'pago_anular', descripcion(p), motivo);
      crearAlerta(db, {
        tipo: 'pago_anulado', gravedad: 'media', detalle: `${descripcion(p)}. Motivo: ${motivo}`,
        usuarioId: req.usuario.id, estadiaId: p.estadia_id,
      });
    });
    res.json({ ok: true });
  }));

  return r;
};
