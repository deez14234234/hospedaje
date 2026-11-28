// Utilidades comunes del servidor.

/** Error con mensaje para mostrar al usuario (en español). */
class ErrorUsuario extends Error {
  constructor(mensaje, estado = 400, extra = {}) {
    super(mensaje);
    this.estado = estado;
    this.extra = extra;
  }
}

/** Envuelve un manejador de ruta para que los errores lleguen al manejador central. */
function ruta(fn) {
  return (req, res, next) => {
    try {
      const r = fn(req, res, next);
      if (r && typeof r.catch === 'function') r.catch(next);
    } catch (e) {
      next(e);
    }
  };
}

/** Valida y limpia un texto. Devuelve null si está vacío y no es requerido. */
function texto(valor, nombre, { requerido = false, max = 200, min = 0 } = {}) {
  if (valor === undefined || valor === null) valor = '';
  if (typeof valor !== 'string' && typeof valor !== 'number') {
    throw new ErrorUsuario(`El campo "${nombre}" no es válido.`);
  }
  const limpio = String(valor).trim();
  if (!limpio) {
    if (requerido) throw new ErrorUsuario(`Falta completar: ${nombre}.`);
    return null;
  }
  if (limpio.length < min) throw new ErrorUsuario(`"${nombre}" debe tener al menos ${min} caracteres.`);
  if (limpio.length > max) throw new ErrorUsuario(`"${nombre}" es demasiado largo (máximo ${max} caracteres).`);
  return limpio;
}

/** Valida un número entero dentro de un rango. */
function entero(valor, nombre, { min = -Infinity, max = Infinity, requerido = true } = {}) {
  if (valor === undefined || valor === null || valor === '') {
    if (requerido) throw new ErrorUsuario(`Falta completar: ${nombre}.`);
    return null;
  }
  const n = Number(valor);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new ErrorUsuario(`"${nombre}" debe ser un número entero entre ${min} y ${max}.`);
  }
  return n;
}

/** Valida un monto en soles (hasta 2 decimales). Devuelve el monto en céntimos (entero). */
function centimos(valor, nombre, { min = 0, max = 1000000 } = {}) {
  if (valor === undefined || valor === null || valor === '') throw new ErrorUsuario(`Falta completar: ${nombre}.`);
  const n = Number(String(valor).replace(',', '.'));
  if (!Number.isFinite(n) || n < min || n > max) {
    throw new ErrorUsuario(`"${nombre}" debe ser un monto entre S/ ${min} y S/ ${max}.`);
  }
  const c = Math.round(n * 100);
  if (Math.abs(c - n * 100) > 0.001) throw new ErrorUsuario(`"${nombre}" solo puede tener 2 decimales.`);
  return c;
}

/** Une varias consultas en una transacción: si algo falla, no se guarda nada. */
function transaccion(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

module.exports = { ErrorUsuario, ruta, texto, entero, centimos, transaccion };
