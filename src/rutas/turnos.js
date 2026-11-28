// Turnos: al empezar, la recepcionista cuenta el fondo de caja que recibe. Si no coincide → alerta.
const express = require('express');
const { registrar } = require('../bitacora');
const { crearAlerta } = require('../alertas');
const { leerConfig } = require('../db');
const { ruta, texto, centimos, ErrorUsuario, transaccion } = require('../util');
const { ahora } = require('../tiempo');

const soles = (c) => `S/ ${(c / 100).toFixed(2)}`;

/** Turno abierto del usuario (o null). */
function turnoAbierto(db, usuarioId) {
  return db.prepare('SELECT * FROM turnos WHERE usuario_id = ? AND fin IS NULL ORDER BY id DESC LIMIT 1').get(usuarioId) || null;
}

function rutasTurnos(db) {
  const r = express.Router();

  r.get('/actual', ruta((req, res) => {
    res.json({ turno: turnoAbierto(db, req.usuario.id), fondo_caja: Number(leerConfig(db).fondo_caja) || 0 });
  }));

  r.post('/iniciar', ruta((req, res) => {
    if (turnoAbierto(db, req.usuario.id)) throw new ErrorUsuario('Ya tiene un turno abierto.');
    const fondo = Number(leerConfig(db).fondo_caja) || 0;
    const contado = centimos(req.body.efectivo_contado, 'Efectivo recibido', { min: 0, max: 1000000 });
    const observacion = texto(req.body.observacion, 'Observación', { max: 300 });
    const diferencia = contado - fondo;
    if (diferencia !== 0 && !observacion) {
      throw new ErrorUsuario(`El efectivo recibido no coincide con el fondo de caja (${soles(fondo)}). Escriba una observación.`);
    }
    const t = ahora();
    const id = transaccion(db, () => {
      const info = db.prepare('INSERT INTO turnos (usuario_id, inicio, fondo_esperado, fondo_contado, diferencia, observacion) VALUES (?, ?, ?, ?, ?, ?)')
        .run(req.usuario.id, t, fondo, contado, diferencia, observacion);
      registrar(db, req.usuario.id, 'turno_inicio', `Inició turno: fondo esperado ${soles(fondo)}, recibido ${soles(contado)}`, observacion);
      if (diferencia) {
        crearAlerta(db, {
          tipo: 'turno_diferencia', gravedad: diferencia < 0 ? 'alta' : 'media',
          detalle: `${req.usuario.nombre} inició su turno con ${soles(contado)}; el fondo de caja es ${soles(fondo)} (${diferencia < 0 ? 'falta' : 'sobra'} ${soles(Math.abs(diferencia))}). Observación: ${observacion}`,
          usuarioId: req.usuario.id,
        });
      }
      return Number(info.lastInsertRowid);
    });
    res.json({ ok: true, id });
  }));

  // Historial de turnos (admin)
  r.get('/', ruta((req, res) => {
    if (req.usuario.rol !== 'admin') throw new ErrorUsuario('Solo el administrador.', 403);
    res.json(db.prepare(`SELECT t.*, u.nombre AS usuario FROM turnos t JOIN usuarios u ON u.id = t.usuario_id ORDER BY t.id DESC LIMIT 100`).all());
  }));

  return r;
}

module.exports = rutasTurnos;
module.exports.turnoAbierto = turnoAbierto;
