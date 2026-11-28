// Limpiezas de habitaciones y la alerta "Habitación limpiada sin estadía registrada".
const { ahora } = require('./tiempo');
const { crearAlerta } = require('./alertas');
const { registrar } = require('./bitacora');

/**
 * ¿La habitación tuvo una salida registrada (check-out o cambio de habitación) después de "desde"?
 * Si no la tuvo y alguien la limpia, puede que haya alojado a alguien sin registrarlo.
 */
function tuvoSalidaDesde(db, habitacionId, desde) {
  const checkout = db.prepare(`SELECT 1 FROM estadias WHERE habitacion_id = ? AND estado = 'cerrada' AND salida > ? LIMIT 1`).get(habitacionId, desde);
  if (checkout) return true;
  // Cambio de habitación: un tramo en esta habitación seguido de otro tramo (en otra) creado después de "desde"
  const cambio = db.prepare(`
    SELECT 1 FROM estadia_tramos t1 JOIN estadia_tramos t2 ON t2.estadia_id = t1.estadia_id AND t2.id > t1.id
    WHERE t1.habitacion_id = ? AND t2.habitacion_id <> ? AND t2.fecha > ? LIMIT 1`).get(habitacionId, habitacionId, desde);
  return !!cambio;
}

/**
 * Registra que alguien limpió la habitación. Si estaba "En limpieza", pasa a "Disponible".
 * Si no está ocupada y no tuvo salida registrada desde la última limpieza → alerta.
 * Debe llamarse dentro de una transacción. Devuelve { alerta: boolean, nuevoEstado }.
 */
function registrarLimpieza(db, hab, usuario) {
  const t = ahora();
  const ultima = db.prepare('SELECT fecha FROM limpiezas WHERE habitacion_id = ? ORDER BY id DESC LIMIT 1').get(hab.id);
  const desde = ultima ? ultima.fecha : '0000-00-00 00:00:00';
  const ocupada = hab.estado === 'ocupada';
  const conEstadia = ocupada || tuvoSalidaDesde(db, hab.id, desde);

  db.prepare('INSERT INTO limpiezas (habitacion_id, fecha, usuario_id, estado_anterior, con_estadia) VALUES (?, ?, ?, ?, ?)')
    .run(hab.id, t, usuario.id, hab.estado, conEstadia ? 1 : 0);

  let nuevoEstado = hab.estado;
  if (hab.estado === 'limpieza') {
    db.prepare("UPDATE habitaciones SET estado = 'disponible', nota_estado = NULL, estado_desde = ? WHERE id = ?").run(t, hab.id);
    nuevoEstado = 'disponible';
  }
  registrar(db, usuario.id, 'habitacion_limpia',
    `Habitación ${hab.numero} limpiada por ${usuario.nombre}${ocupada ? ' (con huésped alojado)' : ''}${nuevoEstado !== hab.estado ? ' · pasa a Disponible' : ''}`);

  if (!conEstadia) {
    crearAlerta(db, {
      tipo: 'limpieza_sin_estadia', gravedad: 'alta',
      detalle: `${usuario.nombre} marcó como limpiada la habitación ${hab.numero}, pero no hubo check-out ni cambio de habitación desde la última limpieza`
        + `${ultima ? ` (${ultima.fecha.slice(8, 10)}/${ultima.fecha.slice(5, 7)} ${ultima.fecha.slice(11, 16)})` : ''}. Puede que se haya alojado a alguien sin registrarlo.`,
      usuarioId: usuario.id, habitacionId: hab.id,
    });
  }
  return { alerta: !conEstadia, nuevoEstado };
}

module.exports = { registrarLimpieza, tuvoSalidaDesde };
