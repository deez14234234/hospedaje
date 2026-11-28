// Configuración general (solo administrador).
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const respaldos = require('../respaldos');
const { registrar } = require('../bitacora');
const { leerConfig } = require('../db');
const { ruta, texto, entero, centimos, ErrorUsuario, transaccion } = require('../util');

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

function hora(valor, nombre) {
  const v = texto(valor, nombre, { requerido: true, max: 5 });
  if (!HORA.test(v)) throw new ErrorUsuario(`"${nombre}" debe tener el formato HH:MM (por ejemplo 12:00).`);
  return v;
}

/** Carpeta de respaldos: vacía (= carpeta local) o una ruta completa de Windows donde se pueda escribir. */
function carpeta(valor) {
  const v = texto(valor, 'Carpeta de respaldos', { max: 260 });
  if (!v) return '';
  if (!/^([A-Za-z]:\\|\\\\[^\\]+\\[^\\]+)/.test(v)) {
    throw new ErrorUsuario('Escriba la ruta completa de la carpeta, por ejemplo F:\\RespaldosHotel');
  }
  try {
    fs.mkdirSync(v, { recursive: true });
    const prueba = path.join(v, `.prueba-escritura-${Date.now()}`);
    fs.writeFileSync(prueba, 'ok');
    fs.unlinkSync(prueba);
  } catch (e) {
    throw new ErrorUsuario(`No se puede guardar en "${v}" (${e.code || e.message}). ¿Está conectado el USB o disco?`);
  }
  return v;
}

// Cada campo editable y cómo se valida
const CAMPOS = {
  carpeta_respaldos: { nombre: 'Carpeta de respaldos', validar: carpeta },
  fondo_caja: { nombre: 'Fondo de caja', validar: (v) => String(centimos(v, 'Fondo de caja', { min: 0, max: 100000 })) },
  horas_max_limpieza: { nombre: 'Horas máximas en limpieza', validar: (v) => String(entero(v, 'Horas máximas en limpieza', { min: 1, max: 240 })) },
  horas_max_mantenimiento: { nombre: 'Horas máximas en mantenimiento', validar: (v) => String(entero(v, 'Horas máximas en mantenimiento', { min: 1, max: 2000 })) },
  dias_checkout_anticipado: { nombre: 'Días de salida anticipada', validar: (v) => String(entero(v, 'Días de salida anticipada', { min: 1, max: 60 })) },
  horario_alertas_activo: { nombre: 'Alerta fuera de horario', validar: (v) => (v === true || v === '1' || v === 'true' ? '1' : '0') },
  horario_desde: { nombre: 'Horario normal desde', validar: (v) => hora(v, 'Horario normal desde') },
  horario_hasta: { nombre: 'Horario normal hasta', validar: (v) => hora(v, 'Horario normal hasta') },
  ticket_formato: {
    nombre: 'Formato del ticket',
    validar: (v) => { if (!['80mm', 'a4'].includes(v)) throw new ErrorUsuario('Formato de ticket no válido.'); return v; },
  },
  ticket_imprimir_auto: { nombre: 'Imprimir ticket automáticamente', validar: (v) => (v === true || v === '1' || v === 'true' ? '1' : '0') },
  ticket_encabezado: { nombre: 'Encabezado del ticket', validar: (v) => texto(v, 'Encabezado del ticket', { max: 300 }) || '' },
  ticket_pie: { nombre: 'Pie del ticket', validar: (v) => texto(v, 'Pie del ticket', { max: 120 }) || 'Gracias por su visita' },
  hora_respaldo: { nombre: 'Hora del respaldo automático', validar: (v) => hora(v, 'Hora del respaldo automático') },
  respaldos_a_guardar: { nombre: 'Respaldos a guardar', validar: (v) => String(entero(v, 'Respaldos a guardar', { min: 1, max: 365 })) },
  nombre_hotel: { nombre: 'Nombre del hotel', validar: (v) => texto(v, 'Nombre del hotel', { requerido: true, max: 80 }) },
  hora_checkout: { nombre: 'Hora de salida', validar: (v) => hora(v, 'Hora de salida') },
  tolerancia_minutos: { nombre: 'Tolerancia', validar: (v) => String(entero(v, 'Tolerancia (minutos)', { min: 0, max: 600 })) },
  hora_madrugada: { nombre: 'Hora límite de madrugada', validar: (v) => hora(v, 'Hora límite de madrugada') },
};

module.exports = function rutasConfig(db) {
  const r = express.Router();

  r.get('/', ruta((req, res) => {
    const c = leerConfig(db);
    for (const k of Object.keys(c)) if (k.endsWith('_hash')) delete c[k]; // nunca se envían datos cifrados
    res.json(c);
  }));

  // Direcciones para entrar desde otros equipos de la red
  r.get('/red', ruta((req, res) => {
    const ips = [];
    for (const [nombre, lista] of Object.entries(os.networkInterfaces())) {
      for (const i of lista || []) if (i.family === 'IPv4' && !i.internal) ips.push({ nombre, ip: i.address });
    }
    res.json({ equipo: os.hostname(), puerto: Number(process.env.PUERTO) || 3000, ips });
  }));

  // Respaldos: estado y lista
  r.get('/respaldos', ruta((req, res) => {
    const c = leerConfig(db);
    res.json({
      carpeta: (c.carpeta_respaldos || '').trim() || respaldos.carpetaLocal(),
      carpeta_local: respaldos.carpetaLocal(),
      ultimo: c.ultimo_respaldo,
      ultimo_archivo: c.ultimo_respaldo_archivo,
      error: c.ultimo_respaldo_error,
      lista: respaldos.listar(db),
    });
  }));

  // Respaldar ahora
  r.post('/respaldos', ruta((req, res) => {
    res.json({ ok: true, ...respaldos.respaldar(db, { tipo: 'manual', usuarioId: req.usuario.id }) });
  }));

  r.put('/', ruta((req, res) => {
    const actual = leerConfig(db);
    const nuevos = {};
    for (const [clave, def] of Object.entries(CAMPOS)) {
      if (req.body[clave] !== undefined) nuevos[clave] = def.validar(req.body[clave]);
    }
    const hc = nuevos.hora_checkout || actual.hora_checkout;
    const hm = nuevos.hora_madrugada || actual.hora_madrugada;
    if (hm > hc) throw new ErrorUsuario('La hora límite de madrugada debe ser anterior a la hora de salida.');
    const tol = Number(nuevos.tolerancia_minutos ?? actual.tolerancia_minutos);
    const [hh, mm] = hc.split(':').map(Number);
    if (hh * 60 + mm + tol >= 24 * 60) {
      throw new ErrorUsuario('La hora de salida más la tolerancia no puede pasar de la medianoche.');
    }

    const cambios = [];
    transaccion(db, () => {
      for (const [clave, valor] of Object.entries(nuevos)) {
        if (valor === actual[clave]) continue;
        db.prepare('UPDATE config SET valor = ? WHERE clave = ?').run(valor, clave);
        cambios.push(`${CAMPOS[clave].nombre}: "${actual[clave]}" → "${valor}"`);
      }
      if (cambios.length) registrar(db, req.usuario.id, 'config_editar', cambios.join(', '));
    });
    res.json({ ok: true });
  }));

  return r;
};
