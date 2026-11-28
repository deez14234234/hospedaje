// Habitaciones y tipos de habitación.
// Ver: todos. Crear/editar/precios: solo admin. Cambiar estado (limpieza, disponible, mantenimiento): todos.
const express = require('express');
const auth = require('../auth');
const { registrar } = require('../bitacora');
const { ruta, texto, entero, centimos, ErrorUsuario, transaccion } = require('../util');
const { ahora } = require('../tiempo');
const { leerConfig } = require('../db');

const ESTADOS = {
  disponible: 'Disponible',
  ocupada: 'Ocupada',
  limpieza: 'En limpieza',
  mantenimiento: 'Mantenimiento',
};

const soles = (c) => `S/ ${(c / 100).toFixed(2)}`;

module.exports = function rutasHabitaciones(db) {
  const r = express.Router();

  const buscarHab = (id) => {
    const h = db.prepare('SELECT * FROM habitaciones WHERE id = ?').get(Number(id));
    if (!h) throw new ErrorUsuario('Habitación no encontrada.', 404);
    return h;
  };
  const buscarTipo = (id) => {
    const t = db.prepare('SELECT * FROM tipos_habitacion WHERE id = ?').get(Number(id));
    if (!t) throw new ErrorUsuario('Tipo de habitación no encontrado.', 404);
    return t;
  };

  // ---------- Tipos ----------
  r.get('/tipos', ruta((req, res) => {
    res.json(db.prepare(`
      SELECT t.*, (SELECT COUNT(*) FROM habitaciones h WHERE h.tipo_id = t.id) AS habitaciones
      FROM tipos_habitacion t ORDER BY t.activo DESC, t.nombre`).all());
  }));

  function leerTipo(body) {
    return {
      nombre: texto(body.nombre, 'Nombre', { requerido: true, max: 50 }),
      descripcion: texto(body.descripcion, 'Descripción', { max: 200 }),
      capacidad: entero(body.capacidad, 'Capacidad', { min: 1, max: 20 }),
      precio: centimos(body.precio, 'Precio por noche', { min: 0, max: 100000 }),
      activo: body.activo === undefined ? 1 : (body.activo ? 1 : 0),
    };
  }

  r.post('/tipos', auth.requiereAdmin, ruta((req, res) => {
    const t = leerTipo(req.body);
    const info = db.prepare('INSERT INTO tipos_habitacion (nombre, descripcion, capacidad, precio, activo) VALUES (?, ?, ?, ?, ?)')
      .run(t.nombre, t.descripcion, t.capacidad, t.precio, t.activo);
    registrar(db, req.usuario.id, 'tipo_crear', `Tipo "${t.nombre}": capacidad ${t.capacidad}, ${soles(t.precio)}`);
    res.json({ ok: true, id: Number(info.lastInsertRowid) });
  }));

  r.put('/tipos/:id', auth.requiereAdmin, ruta((req, res) => {
    const antes = buscarTipo(req.params.id);
    const t = leerTipo(req.body);
    const aplicar = !!req.body.aplicar_a_habitaciones;
    const motivo = texto(req.body.motivo, 'Motivo', { max: 300 });

    const cambios = [];
    if (t.nombre !== antes.nombre) cambios.push(`nombre: "${antes.nombre}" → "${t.nombre}"`);
    if (t.capacidad !== antes.capacidad) cambios.push(`capacidad: ${antes.capacidad} → ${t.capacidad}`);
    if (t.precio !== antes.precio) cambios.push(`precio: ${soles(antes.precio)} → ${soles(t.precio)}`);
    if ((t.descripcion || '') !== (antes.descripcion || '')) cambios.push('descripción');
    if (t.activo !== antes.activo) cambios.push(t.activo ? 'reactivado' : 'desactivado');

    transaccion(db, () => {
      db.prepare('UPDATE tipos_habitacion SET nombre = ?, descripcion = ?, capacidad = ?, precio = ?, activo = ? WHERE id = ?')
        .run(t.nombre, t.descripcion, t.capacidad, t.precio, t.activo, antes.id);
      let n = 0;
      if (aplicar) {
        n = Number(db.prepare('UPDATE habitaciones SET capacidad = ?, precio = ? WHERE tipo_id = ?')
          .run(t.capacidad, t.precio, antes.id).changes);
        cambios.push(`aplicado a ${n} habitación(es)`);
      }
      if (cambios.length) registrar(db, req.usuario.id, 'tipo_editar', `Tipo "${antes.nombre}": ${cambios.join(', ')}`, motivo);
    });
    res.json({ ok: true });
  }));

  // ---------- Habitaciones ----------
  r.get('/', ruta((req, res) => {
    const filas = db.prepare(`
      SELECT h.*, t.nombre AS tipo,
             e.id AS estadia_id, e.salida_prevista, e.personas, g.nombre AS huesped
      FROM habitaciones h
      JOIN tipos_habitacion t ON t.id = h.tipo_id
      LEFT JOIN estadias e ON e.habitacion_id = h.id AND e.estado = 'activa'
      LEFT JOIN huespedes g ON g.id = e.huesped_id
      ORDER BY h.piso, CAST(h.numero AS INTEGER), h.numero`).all();
    // Marca las estadías cuya salida prevista ya pasó (hora de salida + tolerancia)
    const conf = leerConfig(db);
    const t = ahora();
    const [hh, mm] = conf.hora_checkout.split(':').map(Number);
    const lim = hh * 60 + mm + Number(conf.tolerancia_minutos);
    const limite = `${String(Math.floor(lim / 60)).padStart(2, '0')}:${String(lim % 60).padStart(2, '0')}:59`;
    for (const f of filas) {
      f.vencida = !!(f.estadia_id && `${f.salida_prevista} ${limite}` < t);
    }
    res.json(filas);
  }));

  function leerHab(body) {
    const tipo = buscarTipo(body.tipo_id);
    return {
      numero: texto(body.numero, 'Número', { requerido: true, max: 10 }),
      piso: entero(body.piso, 'Piso', { min: -5, max: 50 }),
      tipo_id: tipo.id,
      tipo_nombre: tipo.nombre,
      capacidad: entero(body.capacidad, 'Capacidad', { min: 1, max: 20 }),
      precio: centimos(body.precio, 'Precio por noche', { min: 0, max: 100000 }),
      activa: body.activa === undefined ? 1 : (body.activa ? 1 : 0),
      notas: texto(body.notas, 'Notas', { max: 300 }),
    };
  }

  function numeroLibre(numero, idActual = 0) {
    if (db.prepare('SELECT 1 FROM habitaciones WHERE numero = ? AND id <> ?').get(numero, idActual)) {
      throw new ErrorUsuario(`Ya existe una habitación con el número ${numero}.`);
    }
  }

  r.post('/', auth.requiereAdmin, ruta((req, res) => {
    const h = leerHab(req.body);
    numeroLibre(h.numero);
    const info = db.prepare(`INSERT INTO habitaciones (numero, piso, tipo_id, capacidad, precio, activa, notas, estado_desde)
                             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(h.numero, h.piso, h.tipo_id, h.capacidad, h.precio, h.activa, h.notas, ahora());
    registrar(db, req.usuario.id, 'habitacion_crear',
      `Habitación ${h.numero}: piso ${h.piso}, ${h.tipo_nombre}, capacidad ${h.capacidad}, ${soles(h.precio)}`);
    res.json({ ok: true, id: Number(info.lastInsertRowid) });
  }));

  r.put('/:id', auth.requiereAdmin, ruta((req, res) => {
    const antes = buscarHab(req.params.id);
    const h = leerHab(req.body);
    const motivo = texto(req.body.motivo, 'Motivo', { max: 300 });
    numeroLibre(h.numero, antes.id);
    if (antes.estado === 'ocupada' && !h.activa) {
      throw new ErrorUsuario('No se puede desactivar una habitación ocupada. Primero haga el check-out.');
    }
    const activa = db.prepare("SELECT personas FROM estadias WHERE habitacion_id = ? AND estado = 'activa'").get(antes.id);
    if (activa && activa.personas > h.capacidad) {
      throw new ErrorUsuario(`La habitación tiene ahora ${activa.personas} huésped(es); la capacidad no puede ser menor.`);
    }

    const tipoAntes = buscarTipo(antes.tipo_id).nombre;
    const cambios = [];
    if (h.numero !== antes.numero) cambios.push(`número: ${antes.numero} → ${h.numero}`);
    if (h.piso !== antes.piso) cambios.push(`piso: ${antes.piso} → ${h.piso}`);
    if (h.tipo_id !== antes.tipo_id) cambios.push(`tipo: ${tipoAntes} → ${h.tipo_nombre}`);
    if (h.capacidad !== antes.capacidad) cambios.push(`capacidad: ${antes.capacidad} → ${h.capacidad}`);
    if (h.precio !== antes.precio) cambios.push(`precio: ${soles(antes.precio)} → ${soles(h.precio)}`);
    if (h.activa !== antes.activa) cambios.push(h.activa ? 'reactivada' : 'desactivada');
    if ((h.notas || '') !== (antes.notas || '')) cambios.push('notas');
    if (!cambios.length) return res.json({ ok: true });

    db.prepare('UPDATE habitaciones SET numero = ?, piso = ?, tipo_id = ?, capacidad = ?, precio = ?, activa = ?, notas = ? WHERE id = ?')
      .run(h.numero, h.piso, h.tipo_id, h.capacidad, h.precio, h.activa, h.notas, antes.id);
    registrar(db, req.usuario.id, 'habitacion_editar', `Habitación ${antes.numero}: ${cambios.join(', ')}`, motivo);
    res.json({ ok: true });
  }));

  // Cambio de estado manual. "Ocupada" solo se pone/quita con check-in y check-out.
  r.post('/:id/estado', ruta((req, res) => {
    const h = buscarHab(req.params.id);
    const nuevo = req.body.estado;
    const nota = texto(req.body.nota, 'Motivo', { max: 300 });
    if (!ESTADOS[nuevo] || nuevo === 'ocupada') throw new ErrorUsuario('Estado no válido.');
    if (!h.activa) throw new ErrorUsuario('Esta habitación está desactivada.');
    if (h.estado === 'ocupada') {
      throw new ErrorUsuario(`La habitación ${h.numero} está ocupada. Primero haga el check-out.`);
    }
    if (h.estado === nuevo) throw new ErrorUsuario(`La habitación ${h.numero} ya está "${ESTADOS[nuevo]}".`);
    if (nuevo === 'mantenimiento' && !nota) {
      throw new ErrorUsuario('Indique el motivo del mantenimiento (por ejemplo: "fuga en el baño").');
    }
    db.prepare('UPDATE habitaciones SET estado = ?, nota_estado = ?, estado_desde = ? WHERE id = ?')
      .run(nuevo, nuevo === 'mantenimiento' ? nota : null, ahora(), h.id);
    registrar(db, req.usuario.id, 'habitacion_estado',
      `Habitación ${h.numero}: ${ESTADOS[h.estado]} → ${ESTADOS[nuevo]}`, nota);
    res.json({ ok: true });
  }));

  return r;
};

module.exports.ESTADOS = ESTADOS;
