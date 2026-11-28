// Restaura un respaldo de la base de datos. Se ejecuta con "restaurar.bat" (con el sistema CERRADO).
// Uso: restaurar.bat                -> muestra la lista de respaldos para elegir
//      restaurar.bat ruta\archivo.db -> restaura ese archivo (también se puede arrastrar el archivo sobre restaurar.bat)
const fs = require('fs');
const net = require('net');
const path = require('path');
const readline = require('readline/promises');
const { DatabaseSync } = require('node:sqlite');
const { ahora, formatoFechaHora } = require('../src/tiempo');
const { abrir } = require('../src/db');
const { registrar } = require('../src/bitacora');
const { crearAlerta } = require('../src/alertas');
const rec = require('../src/recuperacion');

const RAIZ = path.join(__dirname, '..');
const DB = process.env.HOTEL_DB || path.join(RAIZ, 'datos', 'hotel.db');
const LOCAL = process.env.HOTEL_RESPALDOS_LOCAL || path.join(RAIZ, 'respaldos');
const PATRON = /^hotel_\d{4}-\d{2}-\d{2}_\d{6}(-\d+)?\.db$/;
const PUERTO = Number(process.env.PUERTO) || 3000;

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
// Las respuestas se leen en orden desde una fila (funciona escribiendo a mano o con respuestas preparadas)
const lineas = rl[Symbol.asyncIterator]();
async function preguntar(texto) {
  process.stdout.write(texto);
  const { value, done } = await lineas.next();
  return done ? '' : value;
}

function puertoLibre(p) {
  return new Promise((r) => {
    const s = net.createServer();
    s.once('error', () => r(false));
    s.once('listening', () => s.close(() => r(true)));
    s.listen(p, '0.0.0.0');
  });
}

function carpetas() {
  const lista = [LOCAL];
  try {
    const db = new DatabaseSync(DB, { readOnly: true });
    const f = db.prepare("SELECT valor FROM config WHERE clave = 'carpeta_respaldos'").get();
    db.close();
    if (f && f.valor.trim()) lista.unshift(f.valor.trim());
  } catch { /* la base actual puede no existir o estar dañada */ }
  return [...new Set(lista.map((c) => path.resolve(c)))];
}

function buscarRespaldos() {
  const lista = [];
  for (const c of carpetas()) {
    let archivos = [];
    try { archivos = fs.readdirSync(c).filter((f) => PATRON.test(f)); } catch { continue; }
    for (const f of archivos) lista.push({ archivo: f, ruta: path.join(c, f), tamano: fs.statSync(path.join(c, f)).size });
  }
  return lista.sort((a, b) => b.archivo.localeCompare(a.archivo));
}

function fechaDeNombre(f) {
  return formatoFechaHora(`${f.slice(6, 16)} ${f.slice(17, 19)}:${f.slice(19, 21)}:00`);
}

/** Abre el respaldo y verifica que esté sano. Devuelve un resumen. */
function revisar(ruta) {
  const db = new DatabaseSync(ruta, { readOnly: true });
  try {
    const ok = Object.values(db.prepare('PRAGMA integrity_check').get())[0];
    if (ok !== 'ok') throw new Error(`el archivo está dañado (${ok})`);
    const n = (t) => { try { return db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n; } catch { return 0; } };
    let ultimo = null;
    try { ultimo = db.prepare('SELECT MAX(entrada) m FROM estadias').get().m; } catch { /* versión antigua */ }
    if (!n('usuarios')) throw new Error('no parece un respaldo del sistema del hotel');
    return { usuarios: n('usuarios'), huespedes: n('huespedes'), estadias: n('estadias'), pagos: n('pagos'), ultimo };
  } finally {
    db.close();
  }
}

/** Lee el código de recuperación (cifrado) guardado en una base de datos, o '' si no hay. */
function leerHash(ruta) {
  if (!fs.existsSync(ruta)) return '';
  try {
    const db = new DatabaseSync(ruta, { readOnly: true });
    try { return rec.hashGuardado(db); } finally { db.close(); }
  } catch {
    return '';
  }
}

/** Pide el código de recuperación (3 intentos). */
async function pedirCodigo(hash) {
  for (let i = 1; i <= 3; i++) {
    const codigo = await preguntar(`Código de recuperación del administrador (intento ${i} de 3): `);
    if (rec.verificarCodigo(codigo, hash)) return true;
    console.log('Código incorrecto.\n');
  }
  return false;
}

/** Deja constancia (bitácora y alerta) en la base de datos indicada. */
function dejarConstancia(ruta, tipo, detalle) {
  try {
    const db = abrir(ruta);
    registrar(db, null, tipo, detalle);
    crearAlerta(db, { tipo, gravedad: 'alta', detalle });
    db.close();
  } catch { /* si la base no se puede abrir, no hay dónde anotarlo */ }
}

async function main() {
  console.log('==============================================');
  console.log('  RESTAURAR UN RESPALDO');
  console.log('==============================================\n');

  if (!(await puertoLibre(PUERTO))) {
    console.log('El sistema está ABIERTO. Ciérrelo primero (cierre la ventana negra del sistema)');
    console.log('y vuelva a hacer doble clic en restaurar.bat.');
    return 1;
  }

  // Sin el código de recuperación no se puede restaurar
  const hashActual = leerHash(DB);
  let codigoVerificado = false;
  if (hashActual) {
    if (!(await pedirCodigo(hashActual))) {
      dejarConstancia(DB, 'codigo_recuperacion_fallido', 'Alguien intentó usar restaurar.bat con un código de recuperación incorrecto (3 intentos).');
      console.log('No se cambió nada.');
      return 1;
    }
    codigoVerificado = true;
  }

  let elegido = process.argv[2];
  if (!elegido) {
    const lista = buscarRespaldos().slice(0, 20);
    if (!lista.length) {
      console.log('No se encontraron respaldos en:');
      for (const c of carpetas()) console.log(`   ${c}`);
      console.log('\nSi el respaldo está en otro lugar (por ejemplo un USB), arrastre el archivo .db sobre restaurar.bat.');
      return 1;
    }
    console.log('Respaldos encontrados (el 1 es el más reciente):\n');
    lista.forEach((x, i) => console.log(`  ${String(i + 1).padStart(2)}) ${fechaDeNombre(x.archivo)}   ${(x.tamano / 1024).toFixed(0).padStart(6)} KB   ${path.dirname(x.ruta)}`));
    const r = (await preguntar('\nEscriba el número del respaldo a restaurar (o Enter para cancelar): ')).trim();
    const i = Number(r);
    if (!r || !Number.isInteger(i) || i < 1 || i > lista.length) { console.log('Cancelado. No se cambió nada.'); return 0; }
    elegido = lista[i - 1].ruta;
  }

  elegido = path.resolve(elegido.replace(/^"|"$/g, ''));
  if (!fs.existsSync(elegido)) { console.log(`No existe el archivo: ${elegido}`); return 1; }

  let info;
  try {
    info = revisar(elegido);
  } catch (e) {
    console.log(`No se puede usar ese archivo: ${e.message}`);
    return 1;
  }

  // Si la base actual no tiene código (o no existe), se usa el código guardado en el respaldo
  if (!codigoVerificado) {
    const hashRespaldo = leerHash(elegido);
    if (hashRespaldo && !(await pedirCodigo(hashRespaldo))) {
      console.log('No se cambió nada.');
      return 1;
    }
    if (!hashRespaldo) console.log('(Todavía no hay código de recuperación generado: se permite restaurar por esta vez.)');
  }

  console.log(`\nRespaldo elegido: ${elegido}`);
  console.log(`  Usuarios: ${info.usuarios} · Huéspedes: ${info.huespedes} · Estadías: ${info.estadias} · Pagos: ${info.pagos}`);
  if (info.ultimo) console.log(`  Último check-in registrado: ${formatoFechaHora(info.ultimo)}`);
  console.log('\nATENCIÓN: los datos actuales se reemplazarán por los de este respaldo.');
  console.log('(Se guardará una copia de los datos actuales por si acaso.)');
  const conf = (await preguntar('Escriba SI (en mayúsculas) para continuar: ')).trim();
  if (conf !== 'SI') { console.log('Cancelado. No se cambió nada.'); return 0; }

  // 1) Copia de seguridad de los datos actuales
  fs.mkdirSync(path.dirname(DB), { recursive: true });
  if (fs.existsSync(DB)) {
    const t = ahora().replace(/[: ]/g, '-');
    const copia = path.join(path.dirname(DB), `antes-de-restaurar_${t}.db`);
    try {
      const actual = new DatabaseSync(DB);
      actual.exec(`VACUUM INTO '${copia.replace(/'/g, "''")}'`);
      actual.close();
    } catch {
      fs.copyFileSync(DB, copia); // si la base actual está dañada, se copia tal cual
    }
    console.log(`\nDatos actuales guardados en: ${copia}`);
  }

  // 2) Reemplazar la base de datos
  for (const extra of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(DB + extra); } catch { /* no existe */ }
  }
  fs.copyFileSync(elegido, DB);
  revisar(DB);
  // Queda anotado en la base restaurada (se actualiza a la versión actual si el respaldo es antiguo)
  dejarConstancia(DB, 'respaldo_restaurado', `Se restauró el respaldo ${path.basename(elegido)} con restaurar.bat`
    + (codigoVerificado || leerHash(elegido) ? ' (con el código de recuperación)' : ''));
  console.log('\nLISTO: respaldo restaurado correctamente.');
  console.log('Ahora abra el sistema con iniciar.bat.');
  return 0;
}

main()
  .then((codigo) => { rl.close(); process.exitCode = codigo; })
  .catch((e) => { console.error('\nERROR:', e.message); rl.close(); process.exitCode = 1; });
