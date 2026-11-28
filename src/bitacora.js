// Bitácora: registra quién hizo qué y cuándo.
const { ahora } = require('./tiempo');

// Operaciones que generan alerta si se hacen fuera del horario normal (cuando esa alerta está activada)
const SENSIBLES = new Set([
  'login', 'checkin', 'checkout', 'pago', 'ajuste_monto', 'checkin_anular', 'pago_anular', 'pago_corregir',
  'cambio_habitacion', 'extension', 'venta', 'venta_anular', 'caja_cierre', 'ticket_anular', 'ticket_reimprimir',
]);

/** ¿La hora "HH:MM" está fuera del horario [desde, hasta)? (sirve también para horarios que cruzan la medianoche) */
function fueraDeHorario(hhmm, desde, hasta) {
  if (!desde || !hasta || desde === hasta) return false;
  const dentro = desde < hasta ? (hhmm >= desde && hhmm < hasta) : (hhmm >= desde || hhmm < hasta);
  return !dentro;
}

function registrar(db, usuarioId, accion, detalle = null, motivo = null) {
  const t = ahora();
  db.prepare('INSERT INTO bitacora (fecha, usuario_id, accion, detalle, motivo) VALUES (?, ?, ?, ?, ?)')
    .run(t, usuarioId ?? null, accion, detalle, motivo);

  if (SENSIBLES.has(accion) && usuarioId) {
    try {
      const c = {};
      for (const f of db.prepare("SELECT clave, valor FROM config WHERE clave IN ('horario_alertas_activo', 'horario_desde', 'horario_hasta')").all()) c[f.clave] = f.valor;
      if (c.horario_alertas_activo === '1' && fueraDeHorario(t.slice(11, 16), c.horario_desde, c.horario_hasta)) {
        const { crearAlerta } = require('./alertas');
        const u = db.prepare('SELECT nombre FROM usuarios WHERE id = ?').get(usuarioId);
        crearAlerta(db, {
          tipo: 'fuera_de_horario', gravedad: 'baja',
          detalle: `${u ? u.nombre : 'Un usuario'} hizo "${accion}" a las ${t.slice(11, 16)} (horario normal ${c.horario_desde}–${c.horario_hasta}): ${detalle || ''}`,
          usuarioId,
        });
      }
    } catch { /* si la tabla de alertas aún no existe (instalación antigua), no pasa nada */ }
  }
}

module.exports = { registrar, fueraDeHorario };
