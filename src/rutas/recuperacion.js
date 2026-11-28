// Código de recuperación (solo administrador).
// La primera vez se genera sin pedir nada; para generar uno nuevo se pide la contraseña del admin.
const express = require('express');
const auth = require('../auth');
const { registrar } = require('../bitacora');
const { ruta, ErrorUsuario } = require('../util');
const rec = require('../recuperacion');

module.exports = function rutasRecuperacion(db) {
  const r = express.Router();
  r.use(auth.requiereAdmin);

  r.post('/generar', ruta((req, res) => {
    const actual = rec.hashGuardado(db);
    if (actual) {
      const u = db.prepare('SELECT clave_hash FROM usuarios WHERE id = ?').get(req.usuario.id);
      if (typeof req.body.clave !== 'string' || !auth.verificarClave(req.body.clave, u.clave_hash)) {
        throw new ErrorUsuario('Para generar un código nuevo, escriba su contraseña de administrador.', 403);
      }
    }
    const codigo = rec.generarCodigo();
    db.prepare("INSERT INTO config (clave, valor) VALUES ('codigo_recuperacion_hash', ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor")
      .run(rec.hashCodigo(codigo));
    registrar(db, req.usuario.id, 'codigo_recuperacion_generar', actual ? 'Generó un código de recuperación nuevo (el anterior ya no sirve)' : 'Generó el primer código de recuperación');
    res.json({ ok: true, codigo });
  }));

  return r;
};
