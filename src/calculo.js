// Cálculo de noches y montos. Funciones "puras" (sin base de datos) para poder probarlas fácilmente.
//
// Reglas:
//  - Las noches se cuentan con corte a la hora de salida (por defecto 12:00).
//  - Si alguien entra antes de la "hora de madrugada" (por defecto 06:00), cuenta como la noche anterior.
//    Si entra después (aunque sea antes de las 12:00), su primera noche es la de ese día (entrada temprana).
//  - Si sale después de la hora de salida + tolerancia (por defecto 12:30), se cobra también la noche de ese día.
//  - Siempre se cobra mínimo 1 noche.
//  - Montos en céntimos (enteros) para evitar errores de redondeo.

function sumarDias(fecha, n) {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function diasEntre(desde, hasta) {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86400000);
}

function minutos(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + m;
}

function aHora(min) {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
}

function reglas(conf = {}) {
  return {
    checkout: minutos(conf.hora_checkout || '12:00'),
    tolerancia: Number(conf.tolerancia_minutos ?? 30),
    madrugada: minutos(conf.hora_madrugada || '06:00'),
  };
}

/** Fecha de la noche que corresponde a una entrada ("AAAA-MM-DD HH:MM:SS" -> "AAAA-MM-DD"). */
function nocheDe(fechaHora, conf) {
  const r = reglas(conf);
  const fecha = fechaHora.slice(0, 10);
  return minutos(fechaHora.slice(11, 16)) < r.madrugada ? sumarDias(fecha, -1) : fecha;
}

/** ¿La hora de salida pasó la hora de salida + tolerancia? */
function pasoTolerancia(fechaHora, conf) {
  const r = reglas(conf);
  return minutos(fechaHora.slice(11, 16)) > r.checkout + r.tolerancia;
}

/** Primer día que YA NO se cobra (fin exclusivo de las noches) para una salida. */
function finNoches(fechaHora, conf) {
  const fecha = fechaHora.slice(0, 10);
  return pasoTolerancia(fechaHora, conf) ? sumarDias(fecha, 1) : fecha;
}

/** Número de noches a cobrar (mínimo 1). */
function contarNoches(nocheInicio, salida, conf) {
  return Math.max(1, diasEntre(nocheInicio, finNoches(salida, conf)));
}

/** Noches previstas entre la primera noche y la fecha prevista de salida (mínimo 1). */
function nochesPrevistas(nocheInicio, salidaPrevista) {
  return Math.max(1, diasEntre(nocheInicio, salidaPrevista));
}

/**
 * Liquidación de una estadía.
 * tramos: [{ id, habitacion_id, numero, tarifa, desde_noche }] (cada cambio de habitación agrega un tramo)
 * Devuelve el desglose por tramo y el total en céntimos.
 */
function liquidar({ nocheInicio, salida, tramos, conf }) {
  if (!tramos || !tramos.length) throw new Error('La estadía no tiene habitación asignada.');
  const ordenados = [...tramos].sort((a, b) => a.desde_noche.localeCompare(b.desde_noche) || a.id - b.id);
  const fin = finNoches(salida, conf);
  const reales = diasEntre(nocheInicio, fin);
  const noches = Math.max(1, reales);

  const detalle = [];
  for (let i = 0; i < noches; i++) {
    const noche = sumarDias(nocheInicio, i);
    // Tarifa vigente esa noche: el último tramo que empezó en o antes de esa noche
    let t = ordenados[0];
    for (const x of ordenados) if (x.desde_noche <= noche) t = x;
    const ultimo = detalle[detalle.length - 1];
    if (ultimo && ultimo.tramo_id === t.id) {
      ultimo.noches += 1;
      ultimo.subtotal += t.tarifa;
      ultimo.hasta = noche;
    } else {
      detalle.push({ tramo_id: t.id, habitacion: t.numero, tarifa: t.tarifa, noches: 1, subtotal: t.tarifa, desde: noche, hasta: noche });
    }
  }

  const r = reglas(conf);
  return {
    noches,
    minimoAplicado: reales < 1,
    pasoTolerancia: pasoTolerancia(salida, conf),
    // ¿La hora de salida agregó una noche que no se habría cobrado saliendo a tiempo?
    nocheExtraPorHora: pasoTolerancia(salida, conf) && diasEntre(nocheInicio, salida.slice(0, 10)) >= 1,
    horaLimite: aHora(r.checkout + r.tolerancia),
    detalle,
    total: detalle.reduce((s, d) => s + d.subtotal, 0),
  };
}

module.exports = {
  sumarDias, diasEntre, minutos, aHora, nocheDe, pasoTolerancia, finNoches, contarNoches, nochesPrevistas, liquidar,
};
