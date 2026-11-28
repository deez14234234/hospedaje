// Revisiones automáticas (cada minuto): habitaciones demoradas en limpieza o mantenimiento,
// respaldo atrasado y USB de respaldos no conectado. Cada situación genera UNA alerta (no se repite).
const { ahora } = require('./tiempo');
const { leerConfig } = require('./db');
const { crearAlerta } = require('./alertas');

const aMs = (texto) => Date.parse(`${texto.replace(' ', 'T')}Z`);

function revisar(db) {
  const conf = leerConfig(db);
  const t = ahora();
  const ahoraMs = aMs(t);
  const creadas = [];

  // Habitaciones demoradas
  const limites = {
    limpieza: { horas: Number(conf.horas_max_limpieza) || 3, tipo: 'limpieza_demorada', texto: 'en limpieza' },
    mantenimiento: { horas: Number(conf.horas_max_mantenimiento) || 48, tipo: 'mantenimiento_demorado', texto: 'en mantenimiento' },
  };
  for (const h of db.prepare("SELECT id, numero, estado, estado_desde FROM habitaciones WHERE activa = 1 AND estado IN ('limpieza', 'mantenimiento')").all()) {
    const lim = limites[h.estado];
    const horas = (ahoraMs - aMs(h.estado_desde)) / 3600000;
    if (horas >= lim.horas) {
      const id = crearAlerta(db, {
        tipo: lim.tipo, gravedad: 'media',
        detalle: `La habitación ${h.numero} lleva ${Math.floor(horas)} hora(s) ${lim.texto} (máximo configurado: ${lim.horas} h), desde el ${h.estado_desde.slice(8, 10)}/${h.estado_desde.slice(5, 7)} ${h.estado_desde.slice(11, 16)}.`,
        habitacionId: h.id,
        referencia: `${lim.tipo}:${h.id}:${h.estado_desde}`, // una sola alerta por cada vez que entra en ese estado
      });
      if (id) creadas.push(lim.tipo);
    }
  }

  // Respaldo atrasado (más de 26 horas)
  const ultimo = conf.ultimo_respaldo ? aMs(conf.ultimo_respaldo) : 0;
  if (ahoraMs - ultimo > 26 * 3600000) {
    const id = crearAlerta(db, {
      tipo: 'respaldo_atrasado', gravedad: 'alta',
      detalle: conf.ultimo_respaldo
        ? `El último respaldo es del ${conf.ultimo_respaldo.slice(8, 10)}/${conf.ultimo_respaldo.slice(5, 7)} ${conf.ultimo_respaldo.slice(11, 16)} (más de 26 horas). Revise Configuración → Respaldos.`
        : 'Todavía no se ha hecho ningún respaldo. Revise Configuración → Respaldos.',
      referencia: `respaldo_atrasado:${t.slice(0, 10)}`, // como máximo una por día
    });
    if (id) creadas.push('respaldo_atrasado');
  }

  // USB de respaldos no conectado (el último respaldo se tuvo que guardar en la carpeta local)
  if (conf.ultimo_respaldo_error && /no está disponible/.test(conf.ultimo_respaldo_error)) {
    const id = crearAlerta(db, {
      tipo: 'respaldo_usb', gravedad: 'media', detalle: conf.ultimo_respaldo_error,
      referencia: `respaldo_usb:${conf.ultimo_respaldo_error.slice(0, 19)}`,
    });
    if (id) creadas.push('respaldo_usb');
  }
  return creadas;
}

function programar(db) {
  const tic = () => { try { revisar(db); } catch (e) { console.error('Error en revisiones automáticas:', e.message); } };
  setTimeout(tic, 20 * 1000).unref();
  setInterval(tic, 60 * 1000).unref();
}

module.exports = { revisar, programar };
