// Código de recuperación del administrador.
// Se necesita para usar restablecer-clave.bat y restaurar.bat. Se guarda cifrado (como las contraseñas).
const crypto = require('crypto');
const bcrypt = require('bcryptjs');

// Sin letras ni números que se confundan (O/0, I/1/L)
const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** Código nuevo con formato XXXX-XXXX-XXXX-XXXX */
function generarCodigo() {
  let c = '';
  for (let i = 0; i < 16; i++) c += ALFABETO[crypto.randomInt(ALFABETO.length)];
  return c.match(/.{4}/g).join('-');
}

/** Quita guiones, espacios y pasa a mayúsculas (para que "k7m2 9qxp..." también valga). */
function normalizar(codigo) {
  return String(codigo || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function hashCodigo(codigo) {
  return bcrypt.hashSync(normalizar(codigo), 10);
}

function verificarCodigo(codigo, hash) {
  const n = normalizar(codigo);
  if (!hash || n.length !== 16) return false;
  return bcrypt.compareSync(n, hash);
}

/** Lee el hash guardado en una base de datos (o '' si no hay). */
function hashGuardado(db) {
  try {
    const f = db.prepare("SELECT valor FROM config WHERE clave = 'codigo_recuperacion_hash'").get();
    return f ? f.valor : '';
  } catch {
    return '';
  }
}

module.exports = { generarCodigo, normalizar, hashCodigo, verificarCodigo, hashGuardado };
