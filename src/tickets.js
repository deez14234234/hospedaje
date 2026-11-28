// Tickets numerados. El número se asigna DENTRO de la misma transacción que el check-in o check-out:
// si la operación falla, no se gasta el número. Así los números no se repiten ni se saltan.
const { ahora } = require('./tiempo');
const { leerConfig } = require('./db');

/** "T-000123" */
function formatoNumero(n) {
  return `T-${String(n).padStart(6, '0')}`;
}

/**
 * Crea el ticket con el siguiente número. Debe llamarse dentro de una transacción.
 * contenido: datos propios del ticket (habitación, huésped, montos...). Se agregan los datos del hotel.
 */
function crearTicket(db, { tipo, estadiaId, usuarioId, usuarioNombre, contenido }) {
  const conf = leerConfig(db);
  const numero = db.prepare('SELECT COALESCE(MAX(numero), 0) + 1 AS n FROM tickets').get().n;
  const fecha = ahora();
  const completo = {
    ...contenido,
    numero,
    numero_texto: formatoNumero(numero),
    tipo,
    fecha,
    atendido_por: usuarioNombre,
    hotel: conf.nombre_hotel,
    encabezado: (conf.ticket_encabezado || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean),
    pie: conf.ticket_pie || 'Gracias por su visita',
  };
  db.prepare('INSERT INTO tickets (numero, tipo, estadia_id, fecha, usuario_id, contenido) VALUES (?, ?, ?, ?, ?, ?)')
    .run(numero, tipo, estadiaId, fecha, usuarioId, JSON.stringify(completo));
  return numero;
}

/** Lee un ticket con su estado actual (anulado, reimpresiones). */
function leerTicket(db, numero) {
  const t = db.prepare(`SELECT t.*, u.nombre AS anulado_por_nombre FROM tickets t
                        LEFT JOIN usuarios u ON u.id = t.anulado_por WHERE t.numero = ?`).get(Number(numero));
  if (!t) return null;
  return {
    ...JSON.parse(t.contenido),
    estadia_id: t.estadia_id,
    anulado: !!t.anulado,
    anulado_fecha: t.anulado_fecha,
    anulado_por: t.anulado_por_nombre,
    motivo_anulacion: t.motivo_anulacion,
    reimpresiones: t.reimpresiones,
  };
}

module.exports = { crearTicket, leerTicket, formatoNumero };
