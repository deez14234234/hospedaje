const express = require('express');
const auth = require('../auth');
const { registrar } = require('../bitacora');
const { ruta, texto, ErrorUsuario } = require('../util');
const { ahora } = require('../tiempo');
const { leerConfig } = require('../db');

const CLAVE_MIN = 6;

function validarClaveNueva(nueva) {
  if (typeof nueva !== 'string' || nueva.length < CLAVE_MIN) {
    throw new ErrorUsuario(`La contraseña nueva debe tener al menos ${CLAVE_MIN} caracteres.`);
  }
  if (nueva.length > 100) throw new ErrorUsuario('La contraseña es demasiado larga.');
}

module.exports = function rutasAuth(db) {
  const r = express.Router();

  r.post('/login', ruta((req, res) => {
    const usuario = texto(req.body.usuario, 'Usuario', { requerido: true, max: 50 });
    const clave = typeof req.body.clave === 'string' ? req.body.clave : '';
    if (!clave) throw new ErrorUsuario('Falta completar: Contraseña.');

    const claveBloqueo = `${usuario.toLowerCase()}|${req.ip}`;
    const minutos = auth.estaBloqueado(claveBloqueo);
    if (minutos) {
      throw new ErrorUsuario(`Demasiados intentos fallidos. Espere ${minutos} minuto(s) e intente de nuevo.`, 429);
    }

    const u = db.prepare('SELECT * FROM usuarios WHERE usuario = ?').get(usuario);
    if (!u || !auth.verificarClave(clave, u.clave_hash)) {
      auth.registrarFallo(claveBloqueo);
      registrar(db, u ? u.id : null, 'login_fallido', `Usuario: ${usuario} · Equipo: ${req.ip}`);
      throw new ErrorUsuario('Usuario o contraseña incorrectos.', 401);
    }
    if (!u.activo) throw new ErrorUsuario('Este usuario está desactivado. Consulte con el administrador.', 403);

    auth.limpiarFallos(claveBloqueo);
    const t = ahora();
    auth.crearSesion(db, res, u.id, t);
    db.prepare('UPDATE usuarios SET ultimo_ingreso = ? WHERE id = ?').run(t, u.id);
    registrar(db, u.id, 'login', `Ingreso desde ${req.ip}`);
    res.json({ ok: true, debe_cambiar_clave: !!u.debe_cambiar_clave });
  }));

  r.use(auth.requiereLogin({ permitirCambioPendiente: true }));

  r.get('/yo', ruta((req, res) => {
    const conf = leerConfig(db);
    res.json({
      usuario: req.usuario,
      hotel: conf.nombre_hotel,
      // El admin aún no generó su código de recuperación: se le muestra una pantalla para hacerlo
      codigo_pendiente: req.usuario.rol === 'admin' && !conf.codigo_recuperacion_hash,
      ticket: { formato: conf.ticket_formato || '80mm', auto: conf.ticket_imprimir_auto !== '0' },
      // La recepcionista debe iniciar su turno (contar el fondo de caja) antes de trabajar
      turno_pendiente: req.usuario.rol === 'recepcion'
        && !db.prepare('SELECT 1 FROM turnos WHERE usuario_id = ? AND fin IS NULL').get(req.usuario.id),
      fondo_caja: Number(conf.fondo_caja) || 0,
      ahora: ahora(),
      reglas: { hora_checkout: conf.hora_checkout, tolerancia_minutos: conf.tolerancia_minutos, hora_madrugada: conf.hora_madrugada },
    });
  }));

  r.post('/logout', ruta((req, res) => {
    registrar(db, req.usuario.id, 'logout', null);
    auth.cerrarSesion(db, req, res);
    res.json({ ok: true });
  }));

  r.post('/cambiar-clave', ruta((req, res) => {
    const { actual, nueva } = req.body;
    const u = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(req.usuario.id);
    if (typeof actual !== 'string' || !auth.verificarClave(actual, u.clave_hash)) {
      throw new ErrorUsuario('La contraseña actual no es correcta.');
    }
    validarClaveNueva(nueva);
    if (nueva === actual) throw new ErrorUsuario('La contraseña nueva debe ser distinta a la actual.');
    db.prepare('UPDATE usuarios SET clave_hash = ?, debe_cambiar_clave = 0 WHERE id = ?')
      .run(auth.hashClave(nueva), u.id);
    // Cierra las demás sesiones abiertas de este usuario
    db.prepare('DELETE FROM sesiones WHERE usuario_id = ? AND token_hash <> ?').run(u.id, req.tokenHash);
    registrar(db, u.id, 'cambiar_clave', 'Cambió su propia contraseña');
    res.json({ ok: true });
  }));

  return r;
};

module.exports.validarClaveNueva = validarClaveNueva;
