// Tickets: ver, reimprimir (sale como COPIA) y anular (solo admin; nunca se borran).
const express = require('express');
const auth = require('../auth');
const { registrar } = require('../bitacora');
const { crearAlerta } = require('../alertas');
const { ruta, texto, ErrorUsuario, transaccion } = require('../util');
const { ahora } = require('../tiempo');
const { leerTicket, formatoNumero } = require('../tickets');

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

module.exports = function rutasTickets(db) {
  const r = express.Router();

  const buscar = (numero) => {
    const t = leerTicket(db, numero);
    if (!t) throw new ErrorUsuario('Ticket no encontrado.', 404);
    return t;
  };

  // Lista para el admin (auditoría)
  r.get('/', auth.requiereAdmin, ruta((req, res) => {
    const cond = [];
    const params = [];
    if (FECHA.test(req.query.desde || '')) { cond.push('t.fecha >= ?'); params.push(`${req.query.desde} 00:00:00`); }
    if (FECHA.test(req.query.hasta || '')) { cond.push('t.fecha <= ?'); params.push(`${req.query.hasta} 23:59:59`); }
    const filas = db.prepare(`
      SELECT t.numero, t.tipo, t.fecha, t.anulado, t.motivo_anulacion, t.reimpresiones, t.contenido, u.nombre AS usuario
      FROM tickets t JOIN usuarios u ON u.id = t.usuario_id
      ${cond.length ? `WHERE ${cond.join(' AND ')}` : ''} ORDER BY t.numero DESC LIMIT 1000`).all(...params);
    res.json(filas.map((f) => {
      const c = JSON.parse(f.contenido);
      return {
        numero: f.numero, numero_texto: formatoNumero(f.numero), tipo: f.tipo, fecha: f.fecha, usuario: f.usuario,
        habitacion: c.habitacion, huesped: c.huesped, monto: f.tipo === 'checkout' ? c.total : (c.adelanto ? c.adelanto.monto : 0),
        anulado: !!f.anulado, motivo_anulacion: f.motivo_anulacion, reimpresiones: f.reimpresiones,
      };
    }));
  }));

  r.get('/:numero', ruta((req, res) => res.json(buscar(req.params.numero))));

  r.post('/:numero/reimprimir', ruta((req, res) => {
    const t = buscar(req.params.numero);
    db.prepare('UPDATE tickets SET reimpresiones = reimpresiones + 1 WHERE numero = ?').run(t.numero);
    registrar(db, req.usuario.id, 'ticket_reimprimir', `Reimprimió el ticket ${t.numero_texto} (hab. ${t.habitacion}, ${t.huesped})`);
    res.json({ ...t, reimpresiones: t.reimpresiones + 1, copia: true });
  }));

  r.post('/:numero/anular', auth.requiereAdmin, ruta((req, res) => {
    const t = buscar(req.params.numero);
    const motivo = texto(req.body.motivo, 'Motivo', { requerido: true, max: 300 });
    if (t.anulado) throw new ErrorUsuario('Este ticket ya está anulado.');
    transaccion(db, () => {
      db.prepare('UPDATE tickets SET anulado = 1, anulado_por = ?, anulado_fecha = ?, motivo_anulacion = ? WHERE numero = ?')
        .run(req.usuario.id, ahora(), motivo, t.numero);
      const detalle = `Ticket ${t.numero_texto} (${t.tipo === 'checkin' ? 'check-in' : 'check-out'}, hab. ${t.habitacion}, ${t.huesped})`;
      registrar(db, req.usuario.id, 'ticket_anular', detalle, motivo);
      crearAlerta(db, { tipo: 'ticket_anulado', gravedad: 'media', detalle: `${detalle}. Motivo: ${motivo}`, usuarioId: req.usuario.id, estadiaId: t.estadia_id });
    });
    res.json({ ok: true });
  }));

  return r;
};
