// Panel de alertas (solo administrador): lista con filtros, contador de nuevas y "Revisada".
const express = require('express');
const { registrar } = require('../bitacora');
const { ruta, texto, ErrorUsuario, transaccion } = require('../util');
const { ahora } = require('../tiempo');
const { TIPOS } = require('../alertas');

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

module.exports = function rutasAlertas(db) {
  const r = express.Router();

  r.get('/tipos', ruta((req, res) => res.json(TIPOS)));

  r.get('/contador', ruta((req, res) => {
    const f = db.prepare(`SELECT COUNT(*) n, SUM(CASE WHEN gravedad = 'alta' THEN 1 ELSE 0 END) altas FROM alertas WHERE revisada = 0`).get();
    res.json({ nuevas: f.n, altas: f.altas || 0 });
  }));

  r.get('/', ruta((req, res) => {
    const cond = [];
    const params = [];
    const q = req.query;
    if (FECHA.test(q.desde || '')) { cond.push('a.fecha >= ?'); params.push(`${q.desde} 00:00:00`); }
    if (FECHA.test(q.hasta || '')) { cond.push('a.fecha <= ?'); params.push(`${q.hasta} 23:59:59`); }
    if (q.tipo && TIPOS[q.tipo]) { cond.push('a.tipo = ?'); params.push(q.tipo); }
    if (q.usuario_id) { cond.push('a.usuario_id = ?'); params.push(Number(q.usuario_id)); }
    if (['alta', 'media', 'baja'].includes(q.gravedad)) { cond.push('a.gravedad = ?'); params.push(q.gravedad); }
    if (q.estado === 'nuevas') cond.push('a.revisada = 0');
    if (q.estado === 'revisadas') cond.push('a.revisada = 1');
    res.json(db.prepare(`
      SELECT a.*, u.nombre AS usuario, h.numero AS habitacion, rv.nombre AS revisada_por_nombre
      FROM alertas a LEFT JOIN usuarios u ON u.id = a.usuario_id LEFT JOIN habitaciones h ON h.id = a.habitacion_id
      LEFT JOIN usuarios rv ON rv.id = a.revisada_por
      ${cond.length ? `WHERE ${cond.join(' AND ')}` : ''}
      ORDER BY a.revisada, CASE a.gravedad WHEN 'alta' THEN 0 WHEN 'media' THEN 1 ELSE 2 END, a.id DESC LIMIT 1000`).all(...params));
  }));

  // Marcar como revisada (una o varias), con comentario opcional
  r.post('/revisar', ruta((req, res) => {
    const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).map(Number).filter((x) => Number.isInteger(x) && x > 0);
    if (!ids.length) throw new ErrorUsuario('No hay alertas seleccionadas.');
    if (ids.length > 1000) throw new ErrorUsuario('Demasiadas alertas a la vez.');
    const comentario = texto(req.body.comentario, 'Comentario', { max: 300 });
    const t = ahora();
    const n = transaccion(db, () => {
      let cambios = 0;
      const upd = db.prepare('UPDATE alertas SET revisada = 1, revisada_por = ?, revisada_fecha = ?, comentario = ? WHERE id = ? AND revisada = 0');
      for (const id of ids) cambios += Number(upd.run(req.usuario.id, t, comentario, id).changes);
      registrar(db, req.usuario.id, 'alertas_revisar', `Marcó ${cambios} alerta(s) como revisada(s)`, comentario);
      return cambios;
    });
    res.json({ ok: true, revisadas: n });
  }));

  return r;
};
