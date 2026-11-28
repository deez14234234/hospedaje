// Manejo de fechas y horas en la zona horaria de Lima (America/Lima, UTC-5, sin horario de verano).
// En la base de datos guardamos las fechas como texto "AAAA-MM-DD HH:MM:SS" en hora de Lima.

const ZONA = 'America/Lima';

const formato = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONA,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
  hourCycle: 'h23',
});

// Solo para pruebas automáticas: permite "fijar" la hora actual.
let relojDePrueba = null;
function fijarReloj(texto) { relojDePrueba = texto; }

/** Fecha y hora actual de Lima como "AAAA-MM-DD HH:MM:SS". */
function ahora(fecha) {
  if (!fecha && relojDePrueba) return relojDePrueba;
  fecha = fecha || new Date();
  const p = {};
  for (const parte of formato.formatToParts(fecha)) p[parte.type] = parte.value;
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

/** Fecha actual de Lima como "AAAA-MM-DD". */
function hoy(fecha) {
  return ahora(fecha).slice(0, 10);
}

/** "AAAA-MM-DD..." -> "dd/mm/aaaa" */
function formatoFecha(texto) {
  if (!texto) return '';
  const [a, m, d] = texto.slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}

/** "AAAA-MM-DD HH:MM:SS" -> "dd/mm/aaaa HH:MM" */
function formatoFechaHora(texto) {
  if (!texto) return '';
  return `${formatoFecha(texto)} ${texto.slice(11, 16)}`;
}

module.exports = { ZONA, ahora, hoy, formatoFecha, formatoFechaHora, fijarReloj };
