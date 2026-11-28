// Bitácora: registra quién hizo qué y cuándo.
const { ahora } = require('./tiempo');

function registrar(db, usuarioId, accion, detalle = null, motivo = null) {
  db.prepare('INSERT INTO bitacora (fecha, usuario_id, accion, detalle, motivo) VALUES (?, ?, ?, ?, ?)')
    .run(ahora(), usuarioId ?? null, accion, detalle, motivo);
}

module.exports = { registrar };
