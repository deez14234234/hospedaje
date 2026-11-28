// Estadías: check-in, extender, cambiar de habitación, check-out y anulación.
const express = require('express');
const auth = require('../auth');
const { registrar } = require('../bitacora');
const { leerConfig } = require('../db');
const { ruta, texto, entero, centimos, ErrorUsuario, transaccion } = require('../util');
const { ahora, formatoFecha, formatoFechaHora } = require('../tiempo');
const calculo = require('../calculo');
const { guardarHuesped, estadiaActivaDe } = require('./huespedes');
const { crearAlerta } = require('../alertas');
const { crearTicket } = require('../tickets');

const METODOS = { efectivo: 'Efectivo', yape: 'Yape', plin: 'Plin', tarjeta: 'Tarjeta', transferencia: 'Transferencia' };
const soles = (c) => `S/ ${(c / 100).toFixed(2)}`;

function fecha(valor, nombre) {
  const v = texto(valor, nombre, { requerido: true, max: 10 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`))) {
    throw new ErrorUsuario(`"${nombre}" no es una fecha válida.`);
  }
  return v;
}

/** Valida un pago: { metodo, monto (en soles, positivo), referencia } -> monto en céntimos */
function leerPago(p, nombre = 'Monto') {
  if (!p || !METODOS[p.metodo]) throw new ErrorUsuario('Elija el método de pago: efectivo, Yape, Plin, tarjeta o transferencia.');
  return {
    metodo: p.metodo,
    monto: centimos(p.monto, nombre, { min: 0.01, max: 100000 }),
    referencia: texto(p.referencia, 'N.º de operación', { max: 60 }),
  };
}

function rutasEstadias(db) {
  const r = express.Router();

  const insertarPago = db.prepare(`INSERT INTO pagos (estadia_id, fecha, usuario_id, monto, metodo, concepto, referencia)
                                   VALUES (?, ?, ?, ?, ?, ?, ?)`);
  const insertarMov = db.prepare(`INSERT INTO estadia_movimientos (estadia_id, tipo, fecha, usuario_id, detalle, motivo)
                                  VALUES (?, ?, ?, ?, ?, ?)`);
  const ponerEstadoHab = db.prepare('UPDATE habitaciones SET estado = ?, nota_estado = NULL, estado_desde = ? WHERE id = ?');

  const tramosDe = (id) => db.prepare(`
    SELECT t.*, h.numero FROM estadia_tramos t JOIN habitaciones h ON h.id = t.habitacion_id
    WHERE t.estadia_id = ? ORDER BY t.desde_noche, t.id`).all(id);
  const pagadoDe = (id) => db.prepare('SELECT COALESCE(SUM(monto), 0) AS s FROM pagos WHERE estadia_id = ? AND anulado = 0').get(id).s;

  function buscarEstadia(id, { activa = false } = {}) {
    const e = db.prepare(`
      SELECT e.*, h.numero AS habitacion, g.nombre AS huesped
      FROM estadias e JOIN habitaciones h ON h.id = e.habitacion_id JOIN huespedes g ON g.id = e.huesped_id
      WHERE e.id = ?`).get(Number(id));
    if (!e) throw new ErrorUsuario('Estadía no encontrada.', 404);
    if (activa && e.estado !== 'activa') throw new ErrorUsuario('Esta estadía ya no está activa (ya se hizo el check-out o fue anulada).');
    return e;
  }

  // Consumos cargados a la habitación (no anulados), agrupados por producto y precio
  const consumosDe = (id) => db.prepare(`
    SELECT vi.nombre, vi.precio, SUM(vi.cantidad) AS cantidad, SUM(vi.subtotal) AS subtotal
    FROM venta_items vi JOIN ventas v ON v.id = vi.venta_id
    WHERE v.estadia_id = ? AND v.modo = 'habitacion' AND v.anulada = 0
    GROUP BY vi.nombre, vi.precio ORDER BY MIN(vi.id)`).all(id);

  /** Cuenta de la estadía: noches + consumos cargados − pagos. */
  function liquidacion(e, salida) {
    const conf = leerConfig(db);
    const l = calculo.liquidar({ nocheInicio: e.noche_inicio, salida, tramos: tramosDe(e.id), conf });
    const consumos = consumosDe(e.id);
    const totalConsumos = consumos.reduce((s, c) => s + c.subtotal, 0);
    const total = l.total + totalConsumos;
    const pagado = pagadoDe(e.id);
    return { ...l, total_noches: l.total, consumos, total_consumos: totalConsumos, total, salida, pagado, saldo: total - pagado, salida_prevista: e.salida_prevista };
  }

  function detalle(id) {
    const e = db.prepare(`
      SELECT e.*, h.numero AS habitacion, h.capacidad,
             g.nombre AS huesped, g.tipo_doc, g.num_doc, g.telefono, g.nacionalidad, g.procedencia,
             ue.nombre AS usuario_entrada_nombre, us.nombre AS usuario_salida_nombre
      FROM estadias e
      JOIN habitaciones h ON h.id = e.habitacion_id
      JOIN huespedes g ON g.id = e.huesped_id
      LEFT JOIN usuarios ue ON ue.id = e.usuario_entrada
      LEFT JOIN usuarios us ON us.id = e.usuario_salida
      WHERE e.id = ?`).get(Number(id));
    if (!e) throw new ErrorUsuario('Estadía no encontrada.', 404);
    e.acompanantes = db.prepare(`
      SELECT g.id, g.nombre, g.tipo_doc, g.num_doc, g.nacionalidad FROM estadia_acompanantes a
      JOIN huespedes g ON g.id = a.huesped_id WHERE a.estadia_id = ? ORDER BY g.nombre`).all(e.id);
    e.tramos = tramosDe(e.id);
    e.pagos = db.prepare(`
      SELECT p.*, u.nombre AS usuario FROM pagos p JOIN usuarios u ON u.id = p.usuario_id
      WHERE p.estadia_id = ? ORDER BY p.id`).all(e.id);
    e.movimientos = db.prepare(`
      SELECT m.*, u.nombre AS usuario FROM estadia_movimientos m LEFT JOIN usuarios u ON u.id = m.usuario_id
      WHERE m.estadia_id = ? ORDER BY m.id`).all(e.id);
    e.pagado = pagadoDe(e.id);
    e.tickets = db.prepare('SELECT numero, tipo, fecha, anulado, reimpresiones FROM tickets WHERE estadia_id = ? ORDER BY numero').all(e.id);
    e.tarifa_actual = e.tramos[e.tramos.length - 1].tarifa;
    e.noches_previstas = calculo.nochesPrevistas(e.noche_inicio, e.salida_prevista);
    // Consumos (cargados y cobrados al momento) para la "cuenta de la habitación"
    e.ventas = db.prepare(`SELECT v.id, v.fecha, v.modo, v.total, v.anulada, v.motivo_anulacion, u.nombre AS usuario
                           FROM ventas v JOIN usuarios u ON u.id = v.usuario_id WHERE v.estadia_id = ? ORDER BY v.id`).all(e.id);
    for (const v of e.ventas) v.items = db.prepare('SELECT nombre, precio, cantidad, subtotal FROM venta_items WHERE venta_id = ? ORDER BY id').all(v.id);
    e.total_consumos = e.ventas.filter((v) => v.modo === 'habitacion' && !v.anulada).reduce((s, v) => s + v.total, 0);
    if (e.estado === 'activa') {
      const conf = leerConfig(db);
      const est = calculo.liquidar({ nocheInicio: e.noche_inicio, salida: `${e.salida_prevista} ${conf.hora_checkout}:00`, tramos: e.tramos, conf });
      e.estimado_noches = est.total;
      e.estimado = est.total + e.total_consumos;
      e.saldo_estimado = e.estimado - e.pagado;
    }
    return e;
  }

  /** Revisa que una habitación se pueda ocupar. */
  function habitacionLibre(habitacionId, personas) {
    const h = db.prepare('SELECT * FROM habitaciones WHERE id = ?').get(Number(habitacionId));
    if (!h || !h.activa) throw new ErrorUsuario('La habitación elegida no existe o está desactivada.');
    const motivos = {
      ocupada: `La habitación ${h.numero} ya está ocupada.`,
      limpieza: `La habitación ${h.numero} está en limpieza. Márquela como disponible cuando esté lista.`,
      mantenimiento: `La habitación ${h.numero} está en mantenimiento.`,
    };
    if (h.estado !== 'disponible') throw new ErrorUsuario(motivos[h.estado]);
    if (h.capacidad < personas) {
      throw new ErrorUsuario(`La habitación ${h.numero} es para ${h.capacidad} persona(s); usted registró ${personas}.`);
    }
    return h;
  }

  // ---------- Consultas ----------
  r.get('/activas', ruta((req, res) => {
    const filas = db.prepare(`
      SELECT e.id, e.entrada, e.salida_prevista, e.personas, e.noche_inicio,
             h.numero AS habitacion, g.nombre AS huesped, g.tipo_doc, g.num_doc, g.telefono, g.nacionalidad,
             (SELECT COALESCE(SUM(monto), 0) FROM pagos p WHERE p.estadia_id = e.id AND p.anulado = 0) AS pagado
      FROM estadias e JOIN habitaciones h ON h.id = e.habitacion_id JOIN huespedes g ON g.id = e.huesped_id
      WHERE e.estado = 'activa' ORDER BY CAST(h.numero AS INTEGER), h.numero`).all();
    for (const f of filas) {
      f.acompanantes = db.prepare(`SELECT g.nombre FROM estadia_acompanantes a JOIN huespedes g ON g.id = a.huesped_id WHERE a.estadia_id = ?`)
        .all(f.id).map((x) => x.nombre);
    }
    res.json(filas);
  }));

  r.get('/:id', ruta((req, res) => res.json(detalle(req.params.id))));

  r.get('/:id/liquidacion', ruta((req, res) => {
    const e = buscarEstadia(req.params.id, { activa: true });
    res.json(liquidacion(e, ahora()));
  }));

  // ---------- Check-in ----------
  r.post('/', ruta((req, res) => {
    const conf = leerConfig(db);
    const uid = req.usuario.id;
    const personas = entero(req.body.personas, 'Número de personas', { min: 1, max: 20 });
    const salidaPrevista = fecha(req.body.salida_prevista, 'Fecha prevista de salida');
    const habitacionId = entero(req.body.habitacion_id, 'Habitación', { min: 1 });
    const notas = texto(req.body.notas, 'Notas', { max: 500 });
    const acompanantes = Array.isArray(req.body.acompanantes) ? req.body.acompanantes : [];
    if (acompanantes.length > personas - 1) {
      throw new ErrorUsuario(`Registró ${acompanantes.length} acompañante(s) pero indicó ${personas} persona(s) en total. Aumente el número de personas.`);
    }
    const adelanto = req.body.adelanto && Number(req.body.adelanto.monto) > 0 ? leerPago(req.body.adelanto, 'Adelanto') : null;
    if (!req.body.huesped) throw new ErrorUsuario('Falta elegir o registrar al huésped.');

    const t = ahora();
    const noche = calculo.nocheDe(t, conf);
    if (salidaPrevista <= noche) {
      throw new ErrorUsuario(`La fecha de salida debe ser posterior al ${formatoFecha(noche)} (mínimo 1 noche).`);
    }
    if (calculo.diasEntre(noche, salidaPrevista) > 365) throw new ErrorUsuario('La estadía no puede ser mayor a un año.');

    const resultado = transaccion(db, () => {
      const hab = habitacionLibre(habitacionId, personas);

      const huespedId = guardarHuesped(db, req.body.huesped, uid);
      const ocupado = estadiaActivaDe(db, huespedId);
      if (ocupado) throw new ErrorUsuario(`Este huésped ya está alojado en la habitación ${ocupado.numero}.`);

      const idsAcomp = [];
      for (const a of acompanantes) {
        const id = guardarHuesped(db, a, uid);
        if (id === huespedId) throw new ErrorUsuario('El titular no puede figurar también como acompañante.');
        if (idsAcomp.includes(id)) throw new ErrorUsuario('Hay un acompañante repetido.');
        const o = estadiaActivaDe(db, id);
        if (o) throw new ErrorUsuario(`Un acompañante ya está alojado en la habitación ${o.numero}.`);
        idsAcomp.push(id);
      }

      const info = db.prepare(`INSERT INTO estadias (huesped_id, habitacion_id, personas, entrada, noche_inicio, salida_prevista, notas, usuario_entrada)
                               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(huespedId, hab.id, personas, t, noche, salidaPrevista, notas, uid);
      const eid = Number(info.lastInsertRowid);
      db.prepare('INSERT INTO estadia_tramos (estadia_id, habitacion_id, tarifa, desde_noche, fecha, usuario_id) VALUES (?, ?, ?, ?, ?, ?)')
        .run(eid, hab.id, hab.precio, noche, t, uid);
      for (const id of idsAcomp) db.prepare('INSERT INTO estadia_acompanantes (estadia_id, huesped_id) VALUES (?, ?)').run(eid, id);
      if (adelanto) insertarPago.run(eid, t, uid, adelanto.monto, adelanto.metodo, 'adelanto', adelanto.referencia);
      ponerEstadoHab.run('ocupada', t, hab.id);

      const nombre = db.prepare('SELECT nombre FROM huespedes WHERE id = ?').get(huespedId).nombre;
      const noches = calculo.nochesPrevistas(noche, salidaPrevista);
      const txt = `Habitación ${hab.numero} · ${nombre} · ${personas} persona(s) · ${noches} noche(s) prevista(s) hasta el ${formatoFecha(salidaPrevista)} · tarifa ${soles(hab.precio)}`
        + (adelanto ? ` · adelanto ${soles(adelanto.monto)} (${METODOS[adelanto.metodo]})` : '');
      insertarMov.run(eid, 'checkin', t, uid, txt, null);
      registrar(db, uid, 'checkin', txt);

      // Ticket de check-in (número correlativo dentro de la misma transacción)
      const g = db.prepare('SELECT tipo_doc, num_doc FROM huespedes WHERE id = ?').get(huespedId);
      const tipoHab = db.prepare('SELECT nombre FROM tipos_habitacion WHERE id = ?').get(hab.tipo_id).nombre;
      const ticket = crearTicket(db, {
        tipo: 'checkin', estadiaId: eid, usuarioId: uid, usuarioNombre: req.usuario.nombre,
        contenido: {
          habitacion: hab.numero, tipo_habitacion: tipoHab, huesped: nombre, documento: `${g.tipo_doc} ${g.num_doc}`,
          personas, entrada: t, salida_prevista: salidaPrevista, noches_previstas: noches,
          tarifa: hab.precio, estimado: noches * hab.precio,
          adelanto: adelanto ? { monto: adelanto.monto, metodo: METODOS[adelanto.metodo], referencia: adelanto.referencia } : null,
        },
      });
      return { id: eid, habitacion: hab.numero, ticket };
    });
    res.json({ ok: true, ...resultado });
  }));

  // ---------- Pago parcial durante la estadía ----------
  r.post('/:id/pagos', ruta((req, res) => {
    const e = buscarEstadia(req.params.id, { activa: true });
    const p = leerPago(req.body);
    const t = ahora();
    const id = transaccion(db, () => {
      const info = insertarPago.run(e.id, t, req.usuario.id, p.monto, p.metodo, 'pago', p.referencia);
      registrar(db, req.usuario.id, 'pago', `Habitación ${e.habitacion} · ${e.huesped}: ${soles(p.monto)} (${METODOS[p.metodo]})${p.referencia ? ` op. ${p.referencia}` : ''}`);
      return Number(info.lastInsertRowid);
    });
    res.json({ ok: true, id, pagado: pagadoDe(e.id) });
  }));

  // ---------- Extender estadía ----------
  r.post('/:id/extender', ruta((req, res) => {
    const e = buscarEstadia(req.params.id, { activa: true });
    const nueva = fecha(req.body.salida_prevista, 'Nueva fecha de salida');
    const motivo = texto(req.body.motivo, 'Motivo', { max: 300 });
    if (nueva <= e.salida_prevista) {
      throw new ErrorUsuario(`La nueva fecha debe ser posterior a la salida actual (${formatoFecha(e.salida_prevista)}).`);
    }
    if (calculo.diasEntre(e.noche_inicio, nueva) > 365) throw new ErrorUsuario('La estadía no puede ser mayor a un año.');
    const t = ahora();
    transaccion(db, () => {
      db.prepare('UPDATE estadias SET salida_prevista = ? WHERE id = ?').run(nueva, e.id);
      const txt = `Habitación ${e.habitacion} · ${e.huesped}: salida ${formatoFecha(e.salida_prevista)} → ${formatoFecha(nueva)}`;
      insertarMov.run(e.id, 'extension', t, req.usuario.id, txt, motivo);
      registrar(db, req.usuario.id, 'extension', txt, motivo);
    });
    res.json({ ok: true });
  }));

  // ---------- Cambiar de habitación ----------
  r.post('/:id/cambiar-habitacion', ruta((req, res) => {
    const e = buscarEstadia(req.params.id, { activa: true });
    const motivo = texto(req.body.motivo, 'Motivo', { max: 300 });
    const conf = leerConfig(db);
    const t = ahora();
    transaccion(db, () => {
      const nueva = habitacionLibre(req.body.habitacion_id, e.personas);
      if (nueva.id === e.habitacion_id) throw new ErrorUsuario('Es la misma habitación.');
      const tramos = tramosDe(e.id);
      const tarifaActual = tramos[tramos.length - 1].tarifa;
      // Se cobra la tarifa de la habitación nueva. Mantener la anterior (si es distinta) solo lo decide el admin.
      const mantener = req.body.tarifa === 'mantener' && nueva.precio !== tarifaActual;
      if (mantener && req.usuario.rol !== 'admin') {
        throw new ErrorUsuario('Solo el administrador puede mantener la tarifa anterior. Se cobra la tarifa de la nueva habitación.', 403);
      }
      const tarifa = mantener ? tarifaActual : nueva.precio;
      const nocheCambio = [calculo.nocheDe(t, conf), e.noche_inicio].sort().pop();

      db.prepare('INSERT INTO estadia_tramos (estadia_id, habitacion_id, tarifa, desde_noche, fecha, usuario_id) VALUES (?, ?, ?, ?, ?, ?)')
        .run(e.id, nueva.id, tarifa, nocheCambio, t, req.usuario.id);
      db.prepare('UPDATE estadias SET habitacion_id = ? WHERE id = ?').run(nueva.id, e.id);
      ponerEstadoHab.run('limpieza', t, e.habitacion_id);
      ponerEstadoHab.run('ocupada', t, nueva.id);

      const txt = `${e.huesped}: habitación ${e.habitacion} → ${nueva.numero} · tarifa ${soles(tarifa)}`
        + (tarifa !== tarifaActual ? ` (antes ${soles(tarifaActual)}, desde la noche del ${formatoFecha(nocheCambio)})` : ' (se mantiene)');
      insertarMov.run(e.id, 'cambio_habitacion', t, req.usuario.id, txt, motivo);
      registrar(db, req.usuario.id, 'cambio_habitacion', txt, motivo);
    });
    res.json({ ok: true });
  }));

  // ---------- Check-out ----------
  r.post('/:id/checkout', ruta((req, res) => {
    const e = buscarEstadia(req.params.id, { activa: true });
    const t = ahora();
    const liq = liquidacion(e, t);

    // Si el monto cambió desde que se mostró (por ejemplo, pasó la tolerancia), se pide revisar
    if (Number(req.body.total_visto) !== liq.total) {
      throw new ErrorUsuario('El monto cambió desde que abrió la pantalla (puede que haya pasado la hora de tolerancia). Revise el nuevo cálculo.', 409, { liquidacion: liq });
    }

    const total = req.body.total === undefined || req.body.total === null || req.body.total === ''
      ? liq.total : centimos(req.body.total, 'Total a cobrar', { min: 0, max: 1000000 });
    const ajuste = total - liq.total;
    const motivoAjuste = texto(req.body.motivo_ajuste, 'Motivo del ajuste', { max: 300 });
    if (ajuste !== 0 && !motivoAjuste) throw new ErrorUsuario('Cambió el monto: debe escribir el motivo del ajuste.');
    // Bajar el total (descuento) necesita la autorización del administrador. Subirlo solo necesita el motivo.
    const autorizador = ajuste < 0 ? auth.autorizacionAdmin(db, req, req.body.autorizacion, { registrar }) : null;

    const pendiente = total - liq.pagado; // > 0 cobrar, < 0 devolver
    const pagos = (Array.isArray(req.body.pagos) ? req.body.pagos : [])
      .filter((p) => p && Number(p.monto) !== 0 && p.monto !== '')
      .map((p) => leerPago(p));
    const suma = pagos.reduce((s, p) => s + p.monto, 0);
    if (suma !== Math.abs(pendiente)) {
      if (pendiente > 0) throw new ErrorUsuario(`Debe cobrar ${soles(pendiente)}. Los pagos ingresados suman ${soles(suma)}.`);
      if (pendiente < 0) throw new ErrorUsuario(`Debe devolver ${soles(-pendiente)} al huésped. Ingresó ${soles(suma)}.`);
      throw new ErrorUsuario('No hay saldo pendiente: no ingrese pagos.');
    }

    const ticket = transaccion(db, () => {
      for (const p of pagos) {
        if (pendiente > 0) insertarPago.run(e.id, t, req.usuario.id, p.monto, p.metodo, 'pago', p.referencia);
        else insertarPago.run(e.id, t, req.usuario.id, -p.monto, p.metodo, 'devolucion', p.referencia);
      }
      db.prepare(`UPDATE estadias SET estado = 'cerrada', salida = ?, noches = ?, total_calculado = ?, ajuste = ?,
                  motivo_ajuste = ?, total = ?, usuario_salida = ?, autorizado_por = ? WHERE id = ?`)
        .run(t, liq.noches, liq.total, ajuste, ajuste ? motivoAjuste : null, total, req.usuario.id, autorizador ? autorizador.id : null, e.id);
      ponerEstadoHab.run('limpieza', t, e.habitacion_id);

      let txt = `Habitación ${e.habitacion} · ${e.huesped} · ${liq.noches} noche(s) · total ${soles(total)}`;
      if (pendiente > 0) txt += ` · cobrado ${soles(pendiente)} (${pagos.map((p) => METODOS[p.metodo]).join(', ')})`;
      if (pendiente < 0) txt += ` · devuelto ${soles(-pendiente)}`;
      insertarMov.run(e.id, 'checkout', t, req.usuario.id, txt, null);
      registrar(db, req.usuario.id, 'checkout', txt);
      if (ajuste) {
        const aj = `Habitación ${e.habitacion} · ${e.huesped}: calculado ${soles(liq.total)} → cobrado ${soles(total)} (ajuste ${ajuste > 0 ? '+' : '−'}${soles(Math.abs(ajuste))})`
          + (autorizador ? ` · autorizado por ${autorizador.nombre}` : '');
        insertarMov.run(e.id, 'ajuste', t, req.usuario.id, aj, motivoAjuste);
        registrar(db, req.usuario.id, 'ajuste_monto', aj, motivoAjuste);
        crearAlerta(db, {
          tipo: ajuste < 0 ? 'descuento' : 'recargo',
          gravedad: ajuste < 0 ? 'alta' : 'baja',
          detalle: `${aj}. Motivo: ${motivoAjuste}`,
          usuarioId: req.usuario.id, habitacionId: e.habitacion_id, estadiaId: e.id,
        });
      }
      // Salida mucho antes de lo previsto (puede esconder una estadía cobrada "por fuera")
      const conf = leerConfig(db);
      const diasAntes = calculo.diasEntre(t.slice(0, 10), e.salida_prevista);
      if (diasAntes >= Math.max(1, Number(conf.dias_checkout_anticipado) || 1)) {
        crearAlerta(db, {
          tipo: 'checkout_anticipado',
          gravedad: 'media',
          detalle: `Habitación ${e.habitacion} · ${e.huesped}: salió el ${formatoFecha(t)} y su salida prevista era el ${formatoFecha(e.salida_prevista)} (${diasAntes} día(s) antes).`,
          usuarioId: req.usuario.id, habitacionId: e.habitacion_id, estadiaId: e.id,
        });
      }

      // Ticket de check-out con el detalle completo
      const g = db.prepare('SELECT tipo_doc, num_doc FROM huespedes WHERE id = ?').get(e.huesped_id);
      const todosPagos = db.prepare('SELECT fecha, concepto, metodo, monto, referencia FROM pagos WHERE estadia_id = ? AND anulado = 0 ORDER BY id').all(e.id);
      return crearTicket(db, {
        tipo: 'checkout', estadiaId: e.id, usuarioId: req.usuario.id, usuarioNombre: req.usuario.nombre,
        contenido: {
          habitacion: e.habitacion, huesped: e.huesped, documento: `${g.tipo_doc} ${g.num_doc}`, personas: e.personas,
          entrada: e.entrada, salida: t, noches: liq.noches,
          detalle: liq.detalle.map((d) => ({ habitacion: d.habitacion, noches: d.noches, tarifa: d.tarifa, subtotal: d.subtotal })),
          consumos: liq.consumos.map((c) => ({ nombre: c.nombre, cantidad: c.cantidad, precio: c.precio, subtotal: c.subtotal })),
          total_calculado: liq.total, ajuste, total,
          pagos: todosPagos.map((p) => ({ ...p, metodo: METODOS[p.metodo] })),
          pagado: todosPagos.reduce((s, p) => s + p.monto, 0),
        },
      });
    });
    res.json({ ok: true, habitacion: e.habitacion, ticket });
  }));

  // ---------- Anular check-in (solo admin) ----------
  r.post('/:id/anular', auth.requiereAdmin, ruta((req, res) => {
    const e = buscarEstadia(req.params.id, { activa: true });
    const motivo = texto(req.body.motivo, 'Motivo', { requerido: true, max: 300 });
    const t = ahora();
    transaccion(db, () => {
      const pagos = db.prepare('SELECT * FROM pagos WHERE estadia_id = ? AND anulado = 0').all(e.id);
      db.prepare('UPDATE pagos SET anulado = 1, anulado_por = ?, anulado_fecha = ?, motivo_anulacion = ? WHERE estadia_id = ? AND anulado = 0')
        .run(req.usuario.id, t, `Check-in anulado: ${motivo}`, e.id);
      db.prepare("UPDATE estadias SET estado = 'anulada', salida = ?, motivo_anulacion = ?, usuario_salida = ? WHERE id = ?")
        .run(t, motivo, req.usuario.id, e.id);
      ponerEstadoHab.run('disponible', t, e.habitacion_id);
      // Sus tickets quedan como ANULADO (nunca se borran)
      db.prepare('UPDATE tickets SET anulado = 1, anulado_por = ?, anulado_fecha = ?, motivo_anulacion = ? WHERE estadia_id = ? AND anulado = 0')
        .run(req.usuario.id, t, `Check-in anulado: ${motivo}`, e.id);
      const txt = `Habitación ${e.habitacion} · ${e.huesped} (entrada ${formatoFechaHora(e.entrada)})`
        + (pagos.length ? ` · se anularon ${pagos.length} pago(s) por ${soles(pagos.reduce((s, p) => s + p.monto, 0))}` : '');
      insertarMov.run(e.id, 'anulacion', t, req.usuario.id, txt, motivo);
      registrar(db, req.usuario.id, 'checkin_anular', txt, motivo);
      crearAlerta(db, {
        tipo: 'checkin_anulado', gravedad: 'media', detalle: `${txt}. Motivo: ${motivo}`,
        usuarioId: req.usuario.id, habitacionId: e.habitacion_id, estadiaId: e.id,
      });
    });
    res.json({ ok: true });
  }));

  return r;
}

module.exports = rutasEstadias;
module.exports.METODOS = METODOS;
module.exports.leerPago = leerPago;
