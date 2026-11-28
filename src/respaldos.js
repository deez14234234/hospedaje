// Respaldos de la base de datos: automático diario, manual ("Respaldar ahora") y limpieza de los antiguos.
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { leerConfig } = require('./db');
const { registrar } = require('./bitacora');
const { ahora } = require('./tiempo');
const { ErrorUsuario } = require('./util');

/** Carpeta local de respaldos (se usa si no hay otra configurada o si la configurada no está disponible). */
function carpetaLocal() {
  return process.env.HOTEL_RESPALDOS_LOCAL || path.join(__dirname, '..', 'respaldos');
}

const PATRON = /^hotel_\d{4}-\d{2}-\d{2}_\d{6}(-\d+)?\.db$/;

function carpetaConfigurada(conf) {
  return (conf.carpeta_respaldos || '').trim() || carpetaLocal();
}

function guardarConfig(db, valores) {
  const upd = db.prepare('INSERT INTO config (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor');
  for (const [k, v] of Object.entries(valores)) upd.run(k, String(v ?? ''));
}

/** Copia la base de datos a un archivo nuevo dentro de "carpeta" y verifica que la copia esté sana. */
function copiarA(db, carpeta, t) {
  fs.mkdirSync(carpeta, { recursive: true });
  const base = `hotel_${t.slice(0, 10)}_${t.slice(11).replace(/:/g, '')}`;
  let destino = path.join(carpeta, `${base}.db`);
  for (let i = 2; fs.existsSync(destino); i++) destino = path.join(carpeta, `${base}-${i}.db`);

  // VACUUM INTO crea una copia completa y consistente aunque el sistema esté en uso
  db.exec(`VACUUM INTO '${destino.replace(/'/g, "''")}'`);

  const copia = new DatabaseSync(destino, { readOnly: true });
  try {
    const r = copia.prepare('PRAGMA quick_check').get();
    if (Object.values(r)[0] !== 'ok') throw new Error('la copia no pasó la verificación');
    copia.prepare('SELECT COUNT(*) FROM usuarios').get();
  } finally {
    copia.close();
  }
  return destino;
}

/** Deja solo los "n" respaldos más recientes de la carpeta. Devuelve cuántos borró. */
function limpiarAntiguos(carpeta, n) {
  let archivos;
  try { archivos = fs.readdirSync(carpeta).filter((f) => PATRON.test(f)).sort().reverse(); } catch { return 0; }
  let borrados = 0;
  for (const f of archivos.slice(n)) {
    try { fs.unlinkSync(path.join(carpeta, f)); borrados++; } catch { /* si está en uso, se intentará la próxima vez */ }
  }
  return borrados;
}

/**
 * Hace un respaldo. tipo: 'manual' | 'automatico'.
 * Si la carpeta configurada (por ejemplo un USB) no está disponible, lo guarda en la carpeta local y avisa.
 */
function respaldar(db, { tipo = 'manual', usuarioId = null } = {}) {
  const conf = leerConfig(db);
  const t = ahora();
  const n = Math.max(1, Number(conf.respaldos_a_guardar) || 30);
  const preferida = carpetaConfigurada(conf);
  let carpeta = preferida;
  let aviso = '';
  let archivo;

  try {
    archivo = copiarA(db, carpeta, t);
  } catch (e) {
    if (path.resolve(preferida) === path.resolve(carpetaLocal())) {
      const msg = `No se pudo hacer el respaldo: ${e.message}`;
      guardarConfig(db, { ultimo_respaldo_error: `${t} · ${msg}` });
      registrar(db, usuarioId, 'respaldo', `ERROR (${tipo}): ${msg}`);
      throw new ErrorUsuario(msg, 500);
    }
    aviso = `La carpeta "${preferida}" no está disponible (¿está conectado el USB o disco?). El respaldo se guardó en la carpeta local "${carpetaLocal()}".`;
    carpeta = carpetaLocal();
    try {
      archivo = copiarA(db, carpeta, t);
    } catch (e2) {
      const msg = `No se pudo hacer el respaldo ni en "${preferida}" ni en la carpeta local: ${e2.message}`;
      guardarConfig(db, { ultimo_respaldo_error: `${t} · ${msg}` });
      registrar(db, usuarioId, 'respaldo', `ERROR (${tipo}): ${msg}`);
      throw new ErrorUsuario(msg, 500);
    }
  }

  const borrados = limpiarAntiguos(carpeta, n);
  const tamano = fs.statSync(archivo).size;
  guardarConfig(db, {
    ultimo_respaldo: t,
    ultimo_respaldo_archivo: archivo,
    ultimo_respaldo_error: aviso ? `${t} · ${aviso}` : '',
    ...(tipo === 'automatico' ? { ultimo_respaldo_auto: t.slice(0, 10) } : {}),
  });
  registrar(db, usuarioId, 'respaldo',
    `${tipo === 'automatico' ? 'Automático' : 'Manual'}: ${archivo} (${(tamano / 1024).toFixed(0)} KB)${borrados ? ` · se borraron ${borrados} respaldo(s) antiguo(s)` : ''}`,
    aviso || null);
  return { archivo, carpeta, tamano, borrados, aviso };
}

/** Lista los respaldos de la carpeta configurada (y de la local, si es distinta). */
function listar(db) {
  const conf = leerConfig(db);
  const carpetas = [...new Set([carpetaConfigurada(conf), carpetaLocal()].map((c) => path.resolve(c)))];
  const lista = [];
  for (const c of carpetas) {
    let archivos = [];
    try { archivos = fs.readdirSync(c).filter((f) => PATRON.test(f)); } catch { continue; }
    for (const f of archivos) {
      const st = fs.statSync(path.join(c, f));
      lista.push({ archivo: f, carpeta: c, ruta: path.join(c, f), tamano: st.size, fecha: `${f.slice(6, 16)} ${f.slice(17, 19)}:${f.slice(19, 21)}:${f.slice(21, 23)}` });
    }
  }
  return lista.sort((a, b) => b.archivo.localeCompare(a.archivo));
}

/**
 * Revisa si toca el respaldo automático (se llama cada minuto):
 *  - una vez al día, a partir de la hora configurada;
 *  - o si el último respaldo tiene más de 24 horas (por ejemplo, si la PC estuvo apagada a esa hora).
 */
function revisarAutomatico(db) {
  const conf = leerConfig(db);
  const t = ahora();
  const hoy = t.slice(0, 10);
  const yaHoy = conf.ultimo_respaldo_auto === hoy;
  const tocaPorHora = !yaHoy && t.slice(11, 16) >= (conf.hora_respaldo || '23:00');
  const ultimo = conf.ultimo_respaldo ? Date.parse(conf.ultimo_respaldo.replace(' ', 'T') + 'Z') : 0;
  const ahoraMs = Date.parse(t.replace(' ', 'T') + 'Z');
  const atrasado = !yaHoy && ahoraMs - ultimo > 24 * 3600 * 1000;
  if (!tocaPorHora && !atrasado) return null;
  try {
    return respaldar(db, { tipo: 'automatico' });
  } catch (e) {
    // Para no reintentar cada minuto si falla, se marca el día; el error queda visible en Configuración
    guardarConfig(db, { ultimo_respaldo_auto: hoy });
    return { error: e.message };
  }
}

function programar(db) {
  const tic = () => {
    try {
      const r = revisarAutomatico(db);
      if (r && r.archivo) console.log(`[${ahora()}] Respaldo automático: ${r.archivo}${r.aviso ? ` (AVISO: ${r.aviso})` : ''}`);
      if (r && r.error) console.log(`[${ahora()}] ERROR en respaldo automático: ${r.error}`);
    } catch (e) {
      console.error('Error revisando respaldos:', e.message);
    }
  };
  setTimeout(tic, 15 * 1000).unref(); // al arrancar (por si la PC estuvo apagada)
  setInterval(tic, 60 * 1000).unref();
}

module.exports = { respaldar, listar, revisarAutomatico, programar, limpiarAntiguos, carpetaLocal, PATRON };
