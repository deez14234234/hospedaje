// Habitaciones y tipos de habitación.
// Ver: todos. Crear/editar/precios: solo admin. Cambiar estado (limpieza, disponible, mantenimiento): todos.
const express = require('express');
const auth = require('../auth');
const { registrar } = require('../bitacora');
const { ruta, texto, entero, centimos, ErrorUsuario, transaccion } = require('../util');
const { ahora } = require('../tiempo');
const { leerConfig } = require('../db');
const { crearAlerta } = require('../alertas');
const { registrarLimpieza } = require('../limpieza');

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
             e.id AS estadia_id, e.salida_prevista, e.personas, g.nombre AS huesped,
             (SELECT s.motivo FROM solicitudes_mantenimiento s WHERE s.habitacion_id = h.id AND s.estado = 'pendiente' LIMIT 1) AS solicitud_mantenimiento,
             (SELECT MAX(l.fecha) FROM limpiezas l WHERE l.habitacion_id = h.id) AS ultima_limpieza,
             (SELECT COUNT(*) FROM notas n WHERE n.habitacion_id = h.id AND n.estado = 'abierta') AS notas_abiertas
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
    // El personal de limpieza no necesita ver datos de huéspedes ni precios
    if (req.usuario.rol === 'limpieza') {
      return res.json(filas.filter((f) => f.activa).map((f) => ({
        id: f.id, numero: f.numero, piso: f.piso, tipo: f.tipo, estado: f.estado, estado_desde: f.estado_desde,
        nota_estado: f.estado === 'mantenimiento' ? f.nota_estado : null, ultima_limpieza: f.ultima_limpieza, activa: f.activa,
      })));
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
    // Poner o quitar "Mantenimiento" es solo del administrador (la recepción puede solicitarlo)
    if ((nuevo === 'mantenimiento' || h.estado === 'mantenimiento') && req.usuario.rol !== 'admin') {
      throw new ErrorUsuario('Solo el administrador puede poner o quitar "Mantenimiento". Use "Solicitar mantenimiento".', 403);
    }
    if (nuevo === 'mantenimiento' && !nota) {
      throw new ErrorUsuario('Indique el motivo del mantenimiento (por ejemplo: "fuga en el baño").');
    }
    const t = ahora();
    // "Limpieza terminada" (En limpieza → Disponible) se registra como limpieza y se revisa si hubo estadía
    if (h.estado === 'limpieza' && nuevo === 'disponible') {
      const r = transaccion(db, () => registrarLimpieza(db, h, req.usuario));
      return res.json({ ok: true, alerta: r.alerta });
    }
    transaccion(db, () => {
      db.prepare('UPDATE habitaciones SET estado = ?, nota_estado = ?, estado_desde = ? WHERE id = ?')
        .run(nuevo, nuevo === 'mantenimiento' ? nota : null, t, h.id);
      // Si había una solicitud pendiente y el admin puso la habitación en mantenimiento, queda aprobada
      if (nuevo === 'mantenimiento') {
        db.prepare(`UPDATE solicitudes_mantenimiento SET estado = 'aprobada', resuelto_por = ?, resuelto_fecha = ?, comentario = 'Aprobada al poner en mantenimiento'
                    WHERE habitacion_id = ? AND estado = 'pendiente'`).run(req.usuario.id, t, h.id);
      }
      registrar(db, req.usuario.id, 'habitacion_estado', `Habitación ${h.numero}: ${ESTADOS[h.estado]} → ${ESTADOS[nuevo]}`, nota);
    });
    res.json({ ok: true });
  }));

  // ---------- "Limpié la habitación X" (rol limpieza, recepción y admin) ----------
  r.post('/:id/limpia', ruta((req, res) => {
    const h = buscarHab(req.params.id);
    if (!h.activa) throw new ErrorUsuario('Esta habitación está desactivada.');
    if (h.estado === 'mantenimiento') throw new ErrorUsuario(`La habitación ${h.numero} está en mantenimiento.`);
    const r2 = transaccion(db, () => registrarLimpieza(db, h, req.usuario));
    res.json({ ok: true, ...r2 });
  }));

  // ---------- Solicitudes de mantenimiento ----------
  const buscarSolicitud = (id) => {
    const s = db.prepare(`SELECT s.*, h.numero, h.estado AS estado_hab FROM solicitudes_mantenimiento s
                          JOIN habitaciones h ON h.id = s.habitacion_id WHERE s.id = ?`).get(Number(id));
    if (!s) throw new ErrorUsuario('Solicitud no encontrada.', 404);
    if (s.estado !== 'pendiente') throw new ErrorUsuario('Esta solicitud ya fue resuelta.');
    return s;
  };

  r.post('/:id/solicitar-mantenimiento', ruta((req, res) => {
    const h = buscarHab(req.params.id);
    const motivo = texto(req.body.motivo, 'Motivo', { requerido: true, max: 300 });
    if (h.estado === 'mantenimiento') throw new ErrorUsuario(`La habitación ${h.numero} ya está en mantenimiento.`);
    if (db.prepare("SELECT 1 FROM solicitudes_mantenimiento WHERE habitacion_id = ? AND estado = 'pendiente'").get(h.id)) {
      throw new ErrorUsuario(`Ya hay una solicitud de mantenimiento pendiente para la habitación ${h.numero}.`);
    }
    const t = ahora();
    const id = transaccion(db, () => {
      const info = db.prepare('INSERT INTO solicitudes_mantenimiento (habitacion_id, motivo, fecha, solicitado_por) VALUES (?, ?, ?, ?)')
        .run(h.id, motivo, t, req.usuario.id);
      registrar(db, req.usuario.id, 'mantenimiento_solicitar', `Habitación ${h.numero}: ${motivo}`);
      crearAlerta(db, {
        tipo: 'mantenimiento_solicitado', gravedad: 'baja',
        detalle: `${req.usuario.nombre} solicitó mantenimiento para la habitación ${h.numero}: ${motivo}`,
        usuarioId: req.usuario.id, habitacionId: h.id,
      });
      return Number(info.lastInsertRowid);
    });
    res.json({ ok: true, id });
  }));

  r.get('/solicitudes', ruta((req, res) => {
    const estado = ['pendiente', 'aprobada', 'rechazada'].includes(req.query.estado) ? req.query.estado : 'pendiente';
    res.json(db.prepare(`
      SELECT s.*, h.numero, u.nombre AS solicitante, r.nombre AS resolvio
      FROM solicitudes_mantenimiento s JOIN habitaciones h ON h.id = s.habitacion_id
      JOIN usuarios u ON u.id = s.solicitado_por LEFT JOIN usuarios r ON r.id = s.resuelto_por
      WHERE s.estado = ? ORDER BY s.id DESC LIMIT 200`).all(estado));
  }));

  r.post('/solicitudes/:id/aprobar', auth.requiereAdmin, ruta((req, res) => {
    const s = buscarSolicitud(req.params.id);
    const comentario = texto(req.body.comentario, 'Comentario', { max: 300 });
    if (s.estado_hab === 'ocupada') {
      throw new ErrorUsuario(`La habitación ${s.numero} está ocupada. Cambie al huésped de habitación o espere su salida, y luego apruebe.`);
    }
    const t = ahora();
    transaccion(db, () => {
      db.prepare("UPDATE solicitudes_mantenimiento SET estado = 'aprobada', resuelto_por = ?, resuelto_fecha = ?, comentario = ? WHERE id = ?")
        .run(req.usuario.id, t, comentario, s.id);
      db.prepare("UPDATE habitaciones SET estado = 'mantenimiento', nota_estado = ?, estado_desde = ? WHERE id = ?").run(s.motivo, t, s.habitacion_id);
      registrar(db, req.usuario.id, 'mantenimiento_aprobar', `Habitación ${s.numero}: ${s.motivo}`, comentario);
    });
    res.json({ ok: true });
  }));

  r.post('/solicitudes/:id/rechazar', auth.requiereAdmin, ruta((req, res) => {
    const s = buscarSolicitud(req.params.id);
    const comentario = texto(req.body.comentario, 'Comentario', { max: 300 });
    transaccion(db, () => {
      db.prepare("UPDATE solicitudes_mantenimiento SET estado = 'rechazada', resuelto_por = ?, resuelto_fecha = ?, comentario = ? WHERE id = ?")
        .run(req.usuario.id, ahora(), comentario, s.id);
      registrar(db, req.usuario.id, 'mantenimiento_rechazar', `Habitación ${s.numero}: ${s.motivo}`, comentario);
    });
    res.json({ ok: true });
  }));

  return r;
};

module.exports.ESTADOS = ESTADOS;
