// Restablece la contraseña de un usuario (por ejemplo, si el administrador la olvidó).
// Se ejecuta con "restablecer-clave.bat" en la PC de recepción. Funciona aunque el sistema esté abierto.
const crypto = require('crypto');
const readline = require('readline/promises');
const { abrir } = require('../src/db');
const { hashClave } = require('../src/auth');
const { registrar } = require('../src/bitacora');

async function main() {
  const db = abrir();
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log('==============================================');
    console.log('  RESTABLECER CONTRASEÑA');
    console.log('==============================================\n');
    const usuarios = db.prepare('SELECT usuario, nombre, rol, activo FROM usuarios ORDER BY rol, nombre').all();
    for (const u of usuarios) {
      console.log(`  ${u.usuario.padEnd(20)} ${u.nombre} (${u.rol === 'admin' ? 'Administrador' : 'Recepcionista'})${u.activo ? '' : ' [desactivado]'}`);
    }
    const nombre = (await rl.question('\nUsuario a restablecer [admin]: ')).trim() || 'admin';
    const u = db.prepare('SELECT * FROM usuarios WHERE usuario = ?').get(nombre);
    if (!u) { console.log(`No existe el usuario "${nombre}".`); return 1; }

    const temporal = String(crypto.randomInt(100000, 1000000));
    db.prepare('UPDATE usuarios SET clave_hash = ?, debe_cambiar_clave = 1, activo = 1 WHERE id = ?').run(hashClave(temporal), u.id);
    db.prepare('DELETE FROM sesiones WHERE usuario_id = ?').run(u.id);
    registrar(db, null, 'usuario_clave', `Contraseña de "${u.usuario}" restablecida con la herramienta restablecer-clave.bat (en la PC de recepción)`);

    console.log('\nLISTO.');
    console.log(`  Usuario:               ${u.usuario}`);
    console.log(`  Contraseña temporal:   ${temporal}`);
    console.log('Al ingresar, el sistema pedirá elegir una contraseña nueva.');
    return 0;
  } finally {
    rl.close();
    db.close();
  }
}

main().then((c) => { process.exitCode = c; }).catch((e) => { console.error('ERROR:', e.message); process.exitCode = 1; });
