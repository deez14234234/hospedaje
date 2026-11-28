// Reportes (solo administrador). Agregue ?formato=xlsx para descargar en Excel.
const express = require('express');
const { ruta, ErrorUsuario } = require('../util');
const { leerConfig } = require('../db');
const { ahora } = require('../tiempo');
const { diasEntre } = require('../calculo');
const { registrar } = require('../bitacora');
const reportes = require('../reportes');
const { generarExcel } = require('../excel');

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

function leerRango(q) {
  const hoy = ahora().slice(0, 10);
  const desde = q.desde || hoy;
  const hasta = q.hasta || hoy;
  if (!FECHA.test(desde) || !FECHA.test(hasta)) throw new ErrorUsuario('Fechas no válidas.');
  if (desde > hasta) throw new ErrorUsuario('La fecha "desde" debe ser anterior o igual a "hasta".');
  if (diasEntre(desde, hasta) > 731) throw new ErrorUsuario('El periodo no puede ser mayor a 2 años.');
  const agrupar = ['dia', 'semana', 'mes'].includes(q.agrupar) ? q.agrupar : 'dia';
  return { desde, hasta, agrupar };
}

module.exports = function rutasReportes(db) {
  const r = express.Router();

  const generadores = {
    ocupacion: (q) => reportes.ocupacion(db, leerRango(q)),
    ingresos: (q) => reportes.ingresos(db, leerRango(q)),
    actuales: () => reportes.actuales(db),
    tickets: (q) => reportes.tickets(db, leerRango(q)),
    ventas: (q) => reportes.ventas(db, leerRango(q)),
    'llegadas-salidas': (q) => {
      const fecha = q.fecha || ahora().slice(0, 10);
      if (!FECHA.test(fecha)) throw new ErrorUsuario('Fecha no válida.');
      return reportes.movimientosDia(db, { fecha });
    },
  };

  r.get('/hoy', ruta((req, res) => res.json(reportes.resumenHoy(db))));

  r.get('/:tipo', ruta(async (req, res) => {
    const gen = generadores[req.params.tipo];
    if (!gen) throw new ErrorUsuario('Reporte no encontrado.', 404);
    const rep = gen(req.query);
    if (req.query.formato !== 'xlsx') return res.json(rep);

    const hotel = leerConfig(db).nombre_hotel;
    const buffer = await generarExcel(rep, hotel);
    const sufijo = req.query.desde ? `${req.query.desde}_${req.query.hasta}` : (req.query.fecha || ahora().slice(0, 10));
    const archivo = `${req.params.tipo}_${sufijo}.xlsx`.replace(/[^\w.-]/g, '_');
    registrar(db, req.usuario.id, 'reporte_excel', `${rep.titulo} ${rep.subtitulo || ''}`.trim());
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${archivo}"`);
    res.send(buffer);
  }));

  return r;
};
