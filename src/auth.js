// Inicio de sesión, sesiones y permisos.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const DURACION_SESION_MS = 12 * 60 * 60 * 1000; // 12 horas sin actividad
const NOMBRE_COOKIE = 'sid';

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function leerCookie(req, nombre) {
  const cabecera = req.headers.cookie || '';
  for (const parte of cabecera.split(';')) {
    const i = parte.indexOf('=');
    if (i < 0) continue;
    if (parte.slice(0, i).trim() === nombre) return decodeURIComponent(parte.slice(i + 1).trim());
  }
  return null;
}

function hashClave(clave) {
  return bcrypt.hashSync(clave, 10);
}

function verificarClave(clave, hash) {
  return bcrypt.compareSync(clave, hash);
}

function crearSesion(db, res, usuarioId, ahoraTexto) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sesiones (token_hash, usuario_id, creada, expira) VALUES (?, ?, ?, ?)')
    .run(hashToken(token), usuarioId, ahoraTexto, Date.now() + DURACION_SESION_MS);
  res.setHeader('Set-Cookie', `${NOMBRE_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/`);
}

function cerrarSesion(db, req, res) {
  if (req.tokenHash) db.prepare('DELETE FROM sesiones WHERE token_hash = ?').run(req.tokenHash);
  res.setHeader('Set-Cookie', `${NOMBRE_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
}

/** Lee la cookie de sesión y deja el usuario en req.usuario (si la sesión es válida). */
function cargarSesion(db) {
  const buscar = db.prepare(`
    SELECT s.token_hash, s.expira, u.id, u.usuario, u.nombre, u.rol, u.activo, u.debe_cambiar_clave
    FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id
    WHERE s.token_hash = ?`);
  const renovar = db.prepare('UPDATE sesiones SET expira = ? WHERE token_hash = ?');
  return (req, res, next) => {
    const token = leerCookie(req, NOMBRE_COOKIE);
    if (token) {
      const th = hashToken(token);
      const f = buscar.get(th);
      const t = Date.now();
      if (f && f.expira > t && f.activo) {
        req.tokenHash = th;
        req.usuario = {
          id: f.id, usuario: f.usuario, nombre: f.nombre, rol: f.rol,
          debe_cambiar_clave: !!f.debe_cambiar_clave,
        };
        // Renueva la sesión mientras se use (como máximo una vez por minuto)
        if (f.expira - t < DURACION_SESION_MS - 60000) renovar.run(t + DURACION_SESION_MS, th);
      }
    }
    next();
  };
}

/** Exige sesión iniciada. Si debe cambiar la contraseña, solo deja pasar lo permitido. */
function requiereLogin({ permitirCambioPendiente = false } = {}) {
  return (req, res, next) => {
    if (!req.usuario) return res.status(401).json({ error: 'Debe iniciar sesión.' });
    if (req.usuario.debe_cambiar_clave && !permitirCambioPendiente) {
      return res.status(403).json({ error: 'Debe cambiar su contraseña antes de continuar.', cambiarClave: true });
    }
    next();
  };
}

function requiereAdmin(req, res, next) {
  if (!req.usuario || req.usuario.rol !== 'admin') {
    return res.status(403).json({ error: 'Solo el administrador puede hacer esto.' });
  }
  next();
}

/** Bloqueo temporal tras varios intentos fallidos de ingreso. */
const intentos = new Map();
const MAX_INTENTOS = 5;
const BLOQUEO_MS = 5 * 60 * 1000;

function estaBloqueado(clave) {
  const r = intentos.get(clave);
  if (!r) return 0;
  if (r.hasta && r.hasta > Date.now()) return Math.ceil((r.hasta - Date.now()) / 60000);
  if (r.hasta) intentos.delete(clave);
  return 0;
}

function registrarFallo(clave) {
  const r = intentos.get(clave) || { n: 0, hasta: 0 };
  r.n += 1;
  if (r.n >= MAX_INTENTOS) { r.hasta = Date.now() + BLOQUEO_MS; r.n = 0; }
  intentos.set(clave, r);
}

function limpiarFallos(clave) {
  intentos.delete(clave);
}

/**
 * Autorización del administrador para una operación sensible (por ejemplo, bajar el total).
 * Si quien opera ya es admin, no se pide nada. Si no, "datos" debe traer { usuario, clave } de un admin activo.
 * Devuelve { id, nombre, usuario } del admin que autoriza. Si falla, lanza un error 403 con requiereAutorizacion.
 */
function autorizacionAdmin(db, req, datos, { registrar } = {}) {
  const { ErrorUsuario } = require('./util');
  if (req.usuario.rol === 'admin') return { id: req.usuario.id, nombre: req.usuario.nombre, usuario: req.usuario.usuario };
  const pedir = (msg) => new ErrorUsuario(msg, 403, { requiereAutorizacion: true });
  if (!datos || !datos.usuario || !datos.clave) {
    throw pedir('Esta operación necesita la autorización del administrador: escriba su usuario y contraseña.');
  }
  const claveBloqueo = `autorizacion|${String(datos.usuario).toLowerCase()}`;
  const minutos = estaBloqueado(claveBloqueo);
  if (minutos) throw pedir(`Demasiados intentos fallidos. Espere ${minutos} minuto(s).`);
  const u = db.prepare('SELECT * FROM usuarios WHERE usuario = ?').get(String(datos.usuario));
  if (!u || u.rol !== 'admin' || !u.activo || !verificarClave(String(datos.clave), u.clave_hash)) {
    registrarFallo(claveBloqueo);
    if (registrar) registrar(db, req.usuario.id, 'autorizacion_fallida', `Intento de autorización con el usuario "${datos.usuario}"`);
    throw pedir('Usuario o contraseña del administrador incorrectos (debe ser un administrador activo).');
  }
  limpiarFallos(claveBloqueo);
  return { id: u.id, nombre: u.nombre, usuario: u.usuario };
}

module.exports = {
  hashClave, verificarClave, crearSesion, cerrarSesion, cargarSesion,
  requiereLogin, requiereAdmin, estaBloqueado, registrarFallo, limpiarFallos, autorizacionAdmin,
};
