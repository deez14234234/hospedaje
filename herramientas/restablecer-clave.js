// Restablece la contraseña de un usuario (por ejemplo, si el administrador la olvidó).
// Se ejecuta con "restablecer-clave.bat". Pide el CÓDIGO DE RECUPERACIÓN del administrador: sin él no hace nada.
const crypto = require('crypto');
const readline = require('readline');
const { abrir } = require('../src/db');
const { hashClave } = require('../src/auth');
const { registrar } = require('../src/bitacora');
const { crearAlerta } = require('../src/alertas');
const rec = require('../src/recuperacion');

const MAX_INTENTOS = 3;

async function main() {
  const db = abrir();
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  // Las respuestas se leen en orden desde una fila (funciona escribiendo a mano o con respuestas preparadas)
  const lineas = rl[Symbol.asyncIterator]();
  const preguntar = async (texto) => {
    process.stdout.write(texto);
    const { value, done } = await lineas.next();
    return done ? '' : String(value).trim();
  };

  try {
    console.log('==============================================');
    console.log('  RESTABLECER CONTRASEÑA');
    console.log('==============================================\n');

    const hash = rec.hashGuardado(db);
    if (!hash) {
      console.log('El administrador todavía no generó su código de recuperación.');
      console.log('Ingrese al sistema como administrador: se le mostrará el código para anotarlo.');
      console.log('(Si es una instalación nueva, el usuario es "admin" y la contraseña "admin".)');
      return 1;
    }

    let ok = false;
    for (let i = 1; i <= MAX_INTENTOS && !ok; i++) {
      const codigo = await preguntar(`Código de recuperación (intento ${i} de ${MAX_INTENTOS}): `);
      ok = rec.verificarCodigo(codigo, hash);
      if (!ok) console.log('Código incorrecto.\n');
    }
    if (!ok) {
      registrar(db, null, 'codigo_recuperacion_fallido', 'restablecer-clave.bat: código de recuperación incorrecto (3 intentos)');
      crearAlerta(db, { tipo: 'codigo_recuperacion_fallido', gravedad: 'alta', detalle: 'Alguien intentó usar restablecer-clave.bat con un código de recuperación incorrecto (3 intentos).' });
      console.log('No se cambió nada.');
      return 1;
    }

    const usuarios = db.prepare('SELECT usuario, nombre, rol, activo FROM usuarios ORDER BY rol, nombre').all();
    console.log('\nUsuarios:');
    for (const u of usuarios) {
      console.log(`  ${u.usuario.padEnd(20)} ${u.nombre} (${u.rol === 'admin' ? 'Administrador' : u.rol === 'limpieza' ? 'Limpieza' : 'Recepcionista'})${u.activo ? '' : ' [desactivado]'}`);
    }
    const nombre = (await preguntar('\nUsuario a restablecer [admin]: ')) || 'admin';
    const u = db.prepare('SELECT * FROM usuarios WHERE usuario = ?').get(nombre);
    if (!u) { console.log(`No existe el usuario "${nombre}". No se cambió nada.`); return 1; }

    const temporal = String(crypto.randomInt(100000, 1000000));
    db.prepare('UPDATE usuarios SET clave_hash = ?, debe_cambiar_clave = 1, activo = 1 WHERE id = ?').run(hashClave(temporal), u.id);
    db.prepare('DELETE FROM sesiones WHERE usuario_id = ?').run(u.id);
    const detalle = `Contraseña de "${u.usuario}" (${u.nombre}) restablecida con restablecer-clave.bat usando el código de recuperación`;
    registrar(db, null, 'usuario_clave', detalle);
    crearAlerta(db, { tipo: 'codigo_recuperacion_usado', gravedad: 'alta', detalle });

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
