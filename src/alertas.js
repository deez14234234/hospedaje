// Alertas: todo lo sospechoso o que el administrador debe revisar.
const { ahora } = require('./tiempo');

/** Nombres amigables de cada tipo de alerta (se usan en el panel y en los reportes). */
const TIPOS = {
  descuento: 'Descuento en el check-out',
  recargo: 'Recargo en el check-out',
  checkout_anticipado: 'Check-out antes de lo previsto',
  checkin_anulado: 'Check-in anulado',
  pago_anulado: 'Pago anulado',
  caja_diferencia: 'Diferencia en cierre de caja',
  clave_restablecida: 'Contraseña restablecida',
  codigo_recuperacion_usado: 'Código de recuperación usado',
  codigo_recuperacion_fallido: 'Código de recuperación incorrecto',
  mantenimiento_solicitado: 'Mantenimiento solicitado',
  respaldo_restaurado: 'Respaldo restaurado',
  ticket_anulado: 'Ticket anulado',
  consumo_anulado: 'Consumo anulado',
  stock_negativo: 'Venta sin stock suficiente',
  stock_bajo: 'Stock bajo',
  inventario_diferencia: 'Diferencia en conteo de inventario',
  limpieza_sin_estadia: 'Habitación limpiada sin estadía registrada',
  ronda_ocupada_libre: 'Ronda: ocupada en la realidad, libre en el sistema',
  ronda_vacia_ocupada: 'Ronda: vacía en la realidad, ocupada en el sistema',
  limpieza_demorada: 'Habitación demorada en limpieza',
  mantenimiento_demorado: 'Habitación demorada en mantenimiento',
  respaldo_atrasado: 'Respaldo atrasado',
  respaldo_usb: 'USB de respaldos no conectado',
  fuera_de_horario: 'Operación fuera del horario normal',
  turno_diferencia: 'Diferencia al recibir el turno',
};

/**
 * Crea una alerta. "referencia" (opcional) evita duplicados: si ya existe una alerta con esa referencia, no se crea otra.
 * Devuelve el id de la alerta, o null si ya existía.
 */
function crearAlerta(db, { tipo, gravedad = 'media', titulo, detalle = null, usuarioId = null, habitacionId = null, estadiaId = null, referencia = null }) {
  const info = db.prepare(`INSERT OR IGNORE INTO alertas (fecha, tipo, gravedad, titulo, detalle, usuario_id, habitacion_id, estadia_id, referencia)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(ahora(), tipo, gravedad, titulo || TIPOS[tipo] || tipo, detalle, usuarioId, habitacionId, estadiaId, referencia);
  return info.changes ? Number(info.lastInsertRowid) : null;
}

module.exports = { crearAlerta, TIPOS };
