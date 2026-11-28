// Cuaderno de novedades: notas entre turnos ("la ducha de la 118 gotea", "el de la 110 paga mañana").
const express = require('express');
const { registrar } = require('../bitacora');
const { ruta, texto, entero, ErrorUsuario, transaccion } = require('../util');
const { ahora } = require('../tiempo');

module.exports = function rutasNotas(db) {
  const r = express.Router();

  const columnas = `
    n.*, u.nombre AS autor, h.numero AS habitacion, g.nombre AS huesped, rv.nombre AS resuelta_por_nombre,
    EXISTS (SELECT 1 FROM notas_lecturas l WHERE l.nota_id = n.id AND l.usuario_id = ?) AS leida`;
  const desde = `FROM notas n JOIN usuarios u ON u.id = n.usuario_id LEFT JOIN habitaciones h ON h.id = n.habitacion_id
                 LEFT JOIN huespedes g ON g.id = n.huesped_id LEFT JOIN usuarios rv ON rv.id = n.resuelta_por`;

  r.get('/', ruta((req, res) => {
    const cond = [];
    const params = [req.usuario.id];
    if (req.query.estado === 'abiertas') cond.push("n.estado = 'abierta'");
    if (req.query.estado === 'resueltas') cond.push("n.estado = 'resuelta'");
    if (req.query.habitacion_id) { cond.push('n.habitacion_id = ?'); params.push(Number(req.query.habitacion_id)); }
    res.json(db.prepare(`SELECT ${columnas} ${desde} ${cond.length ? `WHERE ${cond.join(' AND ')}` : ''}
                         ORDER BY n.estado, CASE n.prioridad WHEN 'urgente' THEN 0 ELSE 1 END, n.id DESC LIMIT 300`).all(...params));
  }));

  // Notas abiertas que el usuario aún no leyó (las propias no cuentan)
  r.get('/no-leidas', ruta((req, res) => {
    res.json(db.prepare(`SELECT ${columnas} ${desde}
      WHERE n.estado = 'abierta' AND n.usuario_id <> ? AND NOT EXISTS (SELECT 1 FROM notas_lecturas l WHERE l.nota_id = n.id AND l.usuario_id = ?)
      ORDER BY CASE n.prioridad WHEN 'urgente' THEN 0 ELSE 1 END, n.id DESC`).all(req.usuario.id, req.usuario.id, req.usuario.id));
  }));

  r.post('/', ruta((req, res) => {
    const txt = texto(req.body.texto, 'Nota', { requerido: true, max: 500 });
    const prioridad = req.body.prioridad === 'urgente' ? 'urgente' : 'normal';
    const habitacionId = req.body.habitacion_id ? entero(req.body.habitacion_id, 'Habitación', { min: 1 }) : null;
    const huespedId = req.body.huesped_id ? entero(req.body.huesped_id, 'Huésped', { min: 1 }) : null;
    if (habitacionId && !db.prepare('SELECT 1 FROM habitaciones WHERE id = ?').get(habitacionId)) throw new ErrorUsuario('Habitación no encontrada.');
    if (huespedId && !db.prepare('SELECT 1 FROM huespedes WHERE id = ?').get(huespedId)) throw new ErrorUsuario('Huésped no encontrado.');
    const t = ahora();
    const id = transaccion(db, () => {
      const info = db.prepare('INSERT INTO notas (fecha, usuario_id, texto, prioridad, habitacion_id, huesped_id) VALUES (?, ?, ?, ?, ?, ?)')
        .run(t, req.usuario.id, txt, prioridad, habitacionId, huespedId);
      const nid = Number(info.lastInsertRowid);
      db.prepare('INSERT INTO notas_lecturas (nota_id, usuario_id, fecha) VALUES (?, ?, ?)').run(nid, req.usuario.id, t);
      registrar(db, req.usuario.id, 'nota_crear', `${prioridad === 'urgente' ? '[URGENTE] ' : ''}${txt}`);
      return nid;
    });
    res.json({ ok: true, id });
  }));

  r.post('/leidas', ruta((req, res) => {
    const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).map(Number).filter((x) => Number.isInteger(x) && x > 0).slice(0, 500);
    const t = ahora();
    const ins = db.prepare('INSERT OR IGNORE INTO notas_lecturas (nota_id, usuario_id, fecha) SELECT id, ?, ? FROM notas WHERE id = ?');
    transaccion(db, () => { for (const id of ids) ins.run(req.usuario.id, t, id); });
    res.json({ ok: true });
  }));

  r.post('/:id/resolver', ruta((req, res) => {
    const n = db.prepare('SELECT * FROM notas WHERE id = ?').get(Number(req.params.id));
    if (!n) throw new ErrorUsuario('Nota no encontrada.', 404);
    if (n.estado === 'resuelta') throw new ErrorUsuario('Esta nota ya está resuelta.');
    const comentario = texto(req.body.comentario, 'Comentario', { max: 300 });
    transaccion(db, () => {
      db.prepare("UPDATE notas SET estado = 'resuelta', resuelta_por = ?, resuelta_fecha = ?, comentario = ? WHERE id = ?").run(req.usuario.id, ahora(), comentario, n.id);
      db.prepare('INSERT OR IGNORE INTO notas_lecturas (nota_id, usuario_id, fecha) VALUES (?, ?, ?)').run(n.id, req.usuario.id, ahora());
      registrar(db, req.usuario.id, 'nota_resolver', n.texto, comentario);
    });
    res.json({ ok: true });
  }));

  return r;
};
