// Huéspedes: registro, búsqueda (por documento o nombre) e historial.
const express = require('express');
const { registrar } = require('../bitacora');
const { ruta, texto, ErrorUsuario } = require('../util');
const { ahora } = require('../tiempo');

const TIPOS_DOC = { DNI: 'DNI', PASAPORTE: 'Pasaporte', CE: 'Carné de extranjería' };

/** Quita tildes y pasa a minúsculas, para buscar "jose" y encontrar "José". */
function normalizar(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Valida y limpia los datos de un huésped. */
function validarHuesped(d) {
  const nombre = texto(d.nombre, 'Nombre completo', { requerido: true, min: 3, max: 120 }).replace(/\s+/g, ' ');
  const tipo_doc = String(d.tipo_doc || '').toUpperCase();
  if (!TIPOS_DOC[tipo_doc]) throw new ErrorUsuario('Elija el tipo de documento: DNI, Pasaporte o Carné de extranjería.');
  const num_doc = String(texto(d.num_doc, 'Número de documento', { requerido: true, max: 20 }))
    .toUpperCase().replace(/[\s.-]/g, '');
  if (tipo_doc === 'DNI' && !/^\d{8}$/.test(num_doc)) throw new ErrorUsuario('El DNI debe tener exactamente 8 números.');
  if (tipo_doc === 'CE' && !/^[A-Z0-9]{6,12}$/.test(num_doc)) throw new ErrorUsuario('El carné de extranjería debe tener entre 6 y 12 letras o números.');
  if (tipo_doc === 'PASAPORTE' && !/^[A-Z0-9]{5,20}$/.test(num_doc)) throw new ErrorUsuario('El pasaporte debe tener entre 5 y 20 letras o números.');

  const correo = texto(d.correo, 'Correo', { max: 120 });
  if (correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) throw new ErrorUsuario('El correo no es válido.');
  const telefono = texto(d.telefono, 'Teléfono', { max: 30 });
  if (telefono && !/^[0-9+()\s-]{6,30}$/.test(telefono)) throw new ErrorUsuario('El teléfono solo puede tener números, espacios y los signos + - ( ).');

  return {
    nombre,
    nombre_busqueda: normalizar(nombre),
    tipo_doc,
    num_doc,
    nacionalidad: texto(d.nacionalidad, 'Nacionalidad', { max: 60 }),
    telefono,
    correo,
    procedencia: texto(d.procedencia, 'Procedencia', { max: 100 }),
    notas: texto(d.notas, 'Notas', { max: 500 }),
  };
}

/** Busca la estadía activa en la que está un huésped (como titular o acompañante). */
function estadiaActivaDe(db, huespedId) {
  return db.prepare(`
    SELECT e.id, h.numero FROM estadias e JOIN habitaciones h ON h.id = e.habitacion_id
    WHERE e.estado = 'activa' AND (e.huesped_id = ? OR e.id IN (SELECT estadia_id FROM estadia_acompanantes WHERE huesped_id = ?))
    LIMIT 1`).get(huespedId, huespedId);
}

/**
 * Crea un huésped nuevo o actualiza uno existente (si trae id). Devuelve el id.
 * Debe llamarse dentro de una transacción si es parte de otra operación.
 */
function guardarHuesped(db, datos, usuarioId) {
  const h = validarHuesped(datos);
  const t = ahora();
  const id = datos.id ? Number(datos.id) : null;
  const duplicado = db.prepare('SELECT id, nombre FROM huespedes WHERE tipo_doc = ? AND num_doc = ? AND id <> ?')
    .get(h.tipo_doc, h.num_doc, id || 0);
  if (duplicado) {
    throw new ErrorUsuario(`Ya existe un huésped con ${TIPOS_DOC[h.tipo_doc]} ${h.num_doc}: ${duplicado.nombre}. Búsquelo y selecciónelo.`);
  }

  if (id) {
    const antes = db.prepare('SELECT * FROM huespedes WHERE id = ?').get(id);
    if (!antes) throw new ErrorUsuario('Huésped no encontrado.', 404);
    // Los datos que no se enviaron (por ejemplo, el teléfono desde el formulario corto) se conservan
    for (const k of ['nacionalidad', 'telefono', 'correo', 'procedencia', 'notas']) {
      if (datos[k] === undefined) h[k] = antes[k];
    }
    const cambios = ['nombre', 'tipo_doc', 'num_doc', 'nacionalidad', 'telefono', 'correo', 'procedencia', 'notas']
      .filter((k) => (antes[k] || '') !== (h[k] || ''));
    if (cambios.length) {
      db.prepare(`UPDATE huespedes SET nombre = ?, nombre_busqueda = ?, tipo_doc = ?, num_doc = ?, nacionalidad = ?,
                  telefono = ?, correo = ?, procedencia = ?, notas = ?, actualizado = ? WHERE id = ?`)
        .run(h.nombre, h.nombre_busqueda, h.tipo_doc, h.num_doc, h.nacionalidad, h.telefono, h.correo, h.procedencia, h.notas, t, id);
      const doc = (antes.tipo_doc !== h.tipo_doc || antes.num_doc !== h.num_doc)
        ? ` (documento: ${antes.tipo_doc} ${antes.num_doc} → ${h.tipo_doc} ${h.num_doc})` : '';
      registrar(db, usuarioId, 'huesped_editar', `${h.nombre}: cambió ${cambios.join(', ')}${doc}`);
    }
    return id;
  }

  const info = db.prepare(`INSERT INTO huespedes (nombre, nombre_busqueda, tipo_doc, num_doc, nacionalidad, telefono, correo, procedencia, notas, creado, actualizado)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(h.nombre, h.nombre_busqueda, h.tipo_doc, h.num_doc, h.nacionalidad, h.telefono, h.correo, h.procedencia, h.notas, t, t);
  registrar(db, usuarioId, 'huesped_crear', `${h.nombre} (${h.tipo_doc} ${h.num_doc})`);
  return Number(info.lastInsertRowid);
}

function rutasHuespedes(db) {
  const r = express.Router();

  const COLUMNAS = `
    g.id, g.nombre, g.tipo_doc, g.num_doc, g.nacionalidad, g.telefono, g.correo, g.procedencia, g.notas, g.creado,
    (SELECT COUNT(*) FROM estadias e WHERE e.estado <> 'anulada' AND (e.huesped_id = g.id
       OR e.id IN (SELECT estadia_id FROM estadia_acompanantes WHERE huesped_id = g.id))) AS visitas,
    (SELECT MAX(e.entrada) FROM estadias e WHERE e.estado <> 'anulada' AND (e.huesped_id = g.id
       OR e.id IN (SELECT estadia_id FROM estadia_acompanantes WHERE huesped_id = g.id))) AS ultima_visita`;

  // Búsqueda por número de documento o por nombre
  r.get('/', ruta((req, res) => {
    const q = normalizar(req.query.q).slice(0, 60);
    let filas;
    if (!q) {
      filas = db.prepare(`SELECT ${COLUMNAS} FROM huespedes g ORDER BY g.actualizado DESC LIMIT 50`).all();
    } else {
      const doc = q.toUpperCase().replace(/[\s.-]/g, '');
      // Cada palabra del nombre debe aparecer (en cualquier orden): "lopez maria" encuentra "María López"
      const palabras = q.split(' ').filter(Boolean).slice(0, 5);
      const condNombre = palabras.map(() => 'g.nombre_busqueda LIKE ?').join(' AND ');
      filas = db.prepare(`
        SELECT ${COLUMNAS} FROM huespedes g
        WHERE g.num_doc LIKE ? OR (${condNombre})
        ORDER BY (g.num_doc = ?) DESC, g.nombre_busqueda LIMIT 30`)
        .all(`${doc}%`, ...palabras.map((p) => `%${p}%`), doc);
    }
    for (const f of filas) {
      const act = estadiaActivaDe(db, f.id);
      f.alojado_en = act ? act.numero : null;
    }
    res.json(filas);
  }));

  r.get('/:id', ruta((req, res) => {
    const g = db.prepare(`SELECT ${COLUMNAS} FROM huespedes g WHERE g.id = ?`).get(Number(req.params.id));
    if (!g) throw new ErrorUsuario('Huésped no encontrado.', 404);
    g.estadias = db.prepare(`
      SELECT e.id, e.entrada, e.salida, e.salida_prevista, e.estado, e.noches, e.total, h.numero AS habitacion,
             CASE WHEN e.huesped_id = ? THEN 'Titular' ELSE 'Acompañante' END AS rol
      FROM estadias e JOIN habitaciones h ON h.id = e.habitacion_id
      WHERE e.huesped_id = ? OR e.id IN (SELECT estadia_id FROM estadia_acompanantes WHERE huesped_id = ?)
      ORDER BY e.entrada DESC LIMIT 100`).all(g.id, g.id, g.id);
    const act = estadiaActivaDe(db, g.id);
    g.alojado_en = act ? act.numero : null;
    res.json(g);
  }));

  r.post('/', ruta((req, res) => {
    const id = guardarHuesped(db, { ...req.body, id: null }, req.usuario.id);
    res.json({ ok: true, id });
  }));

  r.put('/:id', ruta((req, res) => {
    const id = guardarHuesped(db, { ...req.body, id: Number(req.params.id) }, req.usuario.id);
    res.json({ ok: true, id });
  }));

  return r;
}

module.exports = rutasHuespedes;
module.exports.guardarHuesped = guardarHuesped;
module.exports.estadiaActivaDe = estadiaActivaDe;
module.exports.TIPOS_DOC = TIPOS_DOC;
