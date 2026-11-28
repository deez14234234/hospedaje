// Ronda de control (solo administrador): marca lo que ve en la realidad y se compara con el tablero.
const express = require('express');
const { registrar } = require('../bitacora');
const { crearAlerta } = require('../alertas');
const { ruta, texto, ErrorUsuario, transaccion } = require('../util');
const { ahora } = require('../tiempo');

const ESTADOS = { disponible: 'Disponible', ocupada: 'Ocupada', limpieza: 'En limpieza', mantenimiento: 'Mantenimiento' };

module.exports = function rutasRondas(db) {
  const r = express.Router();

  r.post('/', ruta((req, res) => {
    const items = (Array.isArray(req.body.items) ? req.body.items : []).filter((x) => x && ['ocupada', 'vacia'].includes(x.real));
    if (!items.length) throw new ErrorUsuario('Marque al menos una habitación como "Ocupada" o "Vacía".');
    const nota = texto(req.body.nota, 'Nota', { max: 300 });
    const t = ahora();
    const resultado = transaccion(db, () => {
      const rid = Number(db.prepare('INSERT INTO rondas (fecha, usuario_id, nota) VALUES (?, ?, ?)').run(t, req.usuario.id, nota).lastInsertRowid);
      const diferencias = [];
      for (const x of items) {
        const h = db.prepare(`SELECT h.*, g.nombre AS huesped FROM habitaciones h
                              LEFT JOIN estadias e ON e.habitacion_id = h.id AND e.estado = 'activa' LEFT JOIN huespedes g ON g.id = e.huesped_id
                              WHERE h.id = ?`).get(Number(x.habitacion_id));
        if (!h) throw new ErrorUsuario('Habitación no encontrada.');
        const ocupadaSistema = h.estado === 'ocupada';
        const coincide = (x.real === 'ocupada') === ocupadaSistema;
        db.prepare('INSERT INTO ronda_items (ronda_id, habitacion_id, real, sistema, coincide) VALUES (?, ?, ?, ?, ?)')
          .run(rid, h.id, x.real, h.estado, coincide ? 1 : 0);
        if (coincide) continue;
        if (x.real === 'ocupada') {
          diferencias.push({ habitacion: h.numero, real: 'ocupada', sistema: h.estado, grave: true });
          crearAlerta(db, {
            tipo: 'ronda_ocupada_libre', gravedad: 'alta',
            detalle: `Ronda #${rid}: la habitación ${h.numero} está OCUPADA en la realidad, pero en el sistema figura "${ESTADOS[h.estado]}". Puede haber un huésped sin registrar.`,
            usuarioId: req.usuario.id, habitacionId: h.id,
          });
        } else {
          diferencias.push({ habitacion: h.numero, real: 'vacia', sistema: h.estado, huesped: h.huesped, grave: false });
          crearAlerta(db, {
            tipo: 'ronda_vacia_ocupada', gravedad: 'media',
            detalle: `Ronda #${rid}: la habitación ${h.numero} está VACÍA en la realidad, pero en el sistema figura ocupada${h.huesped ? ` por ${h.huesped}` : ''}. ¿Se fue sin check-out o solo salió?`,
            usuarioId: req.usuario.id, habitacionId: h.id,
          });
        }
      }
      registrar(db, req.usuario.id, 'ronda',
        `Ronda #${rid}: ${items.length} habitación(es) revisadas · ${diferencias.length ? `diferencias en ${diferencias.map((d) => d.habitacion).join(', ')}` : 'todo coincide'}`, nota);
      return { id: rid, revisadas: items.length, diferencias };
    });
    res.json({ ok: true, ...resultado });
  }));

  r.get('/', ruta((req, res) => {
    const rondas = db.prepare('SELECT r.*, u.nombre AS usuario FROM rondas r JOIN usuarios u ON u.id = r.usuario_id ORDER BY r.id DESC LIMIT 30').all();
    for (const x of rondas) {
      const items = db.prepare('SELECT COUNT(*) n, SUM(CASE WHEN coincide = 0 THEN 1 ELSE 0 END) d FROM ronda_items WHERE ronda_id = ?').get(x.id);
      x.revisadas = items.n;
      x.diferencias = items.d || 0;
    }
    res.json(rondas);
  }));

  return r;
};
