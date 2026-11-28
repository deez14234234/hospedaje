// Gestión de usuarios (solo administrador). Los usuarios no se borran: se desactivan.
const express = require('express');
const auth = require('../auth');
const { registrar } = require('../bitacora');
const { ruta, texto, ErrorUsuario, transaccion } = require('../util');
const { ahora } = require('../tiempo');
const { validarClaveNueva } = require('./auth');
const { crearAlerta } = require('../alertas');

const ROLES = { admin: 'Administrador', recepcion: 'Recepcionista', limpieza: 'Limpieza' };

function validarRol(rol) {
  if (!ROLES[rol]) throw new ErrorUsuario('El rol debe ser Administrador, Recepcionista o Limpieza.');
  return rol;
}

module.exports = function rutasUsuarios(db) {
  const r = express.Router();

  const buscar = (id) => {
    const u = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(Number(id));
    if (!u) throw new ErrorUsuario('Usuario no encontrado.', 404);
    return u;
  };

  const adminsActivos = () =>
    db.prepare("SELECT COUNT(*) n FROM usuarios WHERE rol = 'admin' AND activo = 1").get().n;

  r.get('/', ruta((req, res) => {
    res.json(db.prepare(`
      SELECT id, usuario, nombre, rol, activo, debe_cambiar_clave, creado, ultimo_ingreso
      FROM usuarios ORDER BY activo DESC, nombre`).all());
  }));

  r.post('/', ruta((req, res) => {
    const usuario = texto(req.body.usuario, 'Usuario', { requerido: true, min: 3, max: 30 });
    if (!/^[a-zA-Z0-9._-]+$/.test(usuario)) {
      throw new ErrorUsuario('El usuario solo puede tener letras, números, punto, guion y guion bajo (sin espacios ni tildes).');
    }
    const nombre = texto(req.body.nombre, 'Nombre completo', { requerido: true, max: 100 });
    const rol = validarRol(req.body.rol);
    validarClaveNueva(req.body.clave);

    if (db.prepare('SELECT 1 FROM usuarios WHERE usuario = ?').get(usuario)) {
      throw new ErrorUsuario(`Ya existe un usuario llamado "${usuario}".`);
    }
    const info = db.prepare(`INSERT INTO usuarios (usuario, nombre, clave_hash, rol, debe_cambiar_clave, creado)
                             VALUES (?, ?, ?, ?, 1, ?)`)
      .run(usuario, nombre, auth.hashClave(req.body.clave), rol, ahora());
    registrar(db, req.usuario.id, 'usuario_crear', `Creó el usuario "${usuario}" (${nombre}) como ${ROLES[rol]}`);
    res.json({ ok: true, id: Number(info.lastInsertRowid) });
  }));

  r.put('/:id', ruta((req, res) => {
    const u = buscar(req.params.id);
    const nombre = texto(req.body.nombre, 'Nombre completo', { requerido: true, max: 100 });
    const rol = validarRol(req.body.rol);
    const activo = req.body.activo ? 1 : 0;
    const motivo = texto(req.body.motivo, 'Motivo', { max: 300 });

    const esYo = u.id === req.usuario.id;
    if (esYo && !activo) throw new ErrorUsuario('No puede desactivar su propio usuario.');
    if (esYo && rol !== u.rol) throw new ErrorUsuario('No puede cambiar su propio rol.');
    if (u.rol === 'admin' && u.activo && (rol !== 'admin' || !activo) && adminsActivos() <= 1) {
      throw new ErrorUsuario('Debe quedar al menos un administrador activo.');
    }

    const cambios = [];
    if (nombre !== u.nombre) cambios.push(`nombre: "${u.nombre}" → "${nombre}"`);
    if (rol !== u.rol) cambios.push(`rol: ${ROLES[u.rol]} → ${ROLES[rol]}`);
    if (activo !== u.activo) cambios.push(activo ? 'reactivado' : 'desactivado');
    if (!cambios.length) return res.json({ ok: true });

    transaccion(db, () => {
      db.prepare('UPDATE usuarios SET nombre = ?, rol = ?, activo = ? WHERE id = ?').run(nombre, rol, activo, u.id);
      // Si se desactiva o cambia de rol, se cierran sus sesiones abiertas
      if (!activo || rol !== u.rol) db.prepare('DELETE FROM sesiones WHERE usuario_id = ?').run(u.id);
      registrar(db, req.usuario.id, 'usuario_editar', `Usuario "${u.usuario}": ${cambios.join(', ')}`, motivo);
    });
    res.json({ ok: true });
  }));

  r.post('/:id/clave', ruta((req, res) => {
    const u = buscar(req.params.id);
    validarClaveNueva(req.body.clave);
    transaccion(db, () => {
      db.prepare('UPDATE usuarios SET clave_hash = ?, debe_cambiar_clave = 1 WHERE id = ?')
        .run(auth.hashClave(req.body.clave), u.id);
      db.prepare('DELETE FROM sesiones WHERE usuario_id = ?').run(u.id);
      registrar(db, req.usuario.id, 'usuario_clave', `Restableció la contraseña de "${u.usuario}"`);
      crearAlerta(db, {
        tipo: 'clave_restablecida', gravedad: 'baja',
        detalle: `${req.usuario.nombre} restableció la contraseña de "${u.usuario}" (${u.nombre}) desde el sistema.`,
        usuarioId: req.usuario.id,
      });
    });
    res.json({ ok: true });
  }));

  return r;
};
