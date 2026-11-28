// Consulta de la bitácora (solo administrador).
const express = require('express');
const { ruta, ErrorUsuario } = require('../util');

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

module.exports = function rutasBitacora(db) {
  const r = express.Router();

  r.get('/', ruta((req, res) => {
    const { desde, hasta, usuario_id, texto } = req.query;
    const cond = [];
    const params = [];
    if (desde) {
      if (!FECHA.test(desde)) throw new ErrorUsuario('Fecha "desde" no válida.');
      cond.push('b.fecha >= ?'); params.push(`${desde} 00:00:00`);
    }
    if (hasta) {
      if (!FECHA.test(hasta)) throw new ErrorUsuario('Fecha "hasta" no válida.');
      cond.push('b.fecha <= ?'); params.push(`${hasta} 23:59:59`);
    }
    if (usuario_id) { cond.push('b.usuario_id = ?'); params.push(Number(usuario_id)); }
    if (texto) {
      cond.push('(b.accion LIKE ? OR b.detalle LIKE ? OR b.motivo LIKE ?)');
      const t = `%${String(texto).slice(0, 100)}%`;
      params.push(t, t, t);
    }
    const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
    const filas = db.prepare(`
      SELECT b.id, b.fecha, b.accion, b.detalle, b.motivo, u.usuario, u.nombre
      FROM bitacora b LEFT JOIN usuarios u ON u.id = b.usuario_id
      ${where}
      ORDER BY b.id DESC LIMIT 1000`).all(...params);
    res.json(filas);
  }));

  return r;
};
