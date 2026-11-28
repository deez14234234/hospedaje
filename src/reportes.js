// Reportes para el administrador. Cada reporte devuelve:
// { titulo, subtitulo, tablas: [{ titulo, columnas: [{ clave, titulo, tipo }], filas: [...], total: {...} | null }] }
// Tipos de columna: texto, entero, soles (céntimos), porcentaje (0 a 1), fecha (AAAA-MM-DD), fechahora.
const { sumarDias, diasEntre, nocheDe } = require('./calculo');
const { leerConfig } = require('./db');
const { ahora, formatoFecha } = require('./tiempo');
const { totalesPorMetodo } = require('./caja');

const METODOS = { efectivo: 'Efectivo', yape: 'Yape', plin: 'Plin', tarjeta: 'Tarjeta', transferencia: 'Transferencia' };
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const CONCEPTOS = { adelanto: 'Adelanto', pago: 'Pago', devolucion: 'Devolución', consumo: 'Consumo' };
const TIPOS_DOC = { DNI: 'DNI', PASAPORTE: 'Pasaporte', CE: 'CE' };

/** Clave del grupo al que pertenece una fecha: el día, el lunes de esa semana o el mes. */
function claveGrupo(fecha, agrupar) {
  if (agrupar === 'mes') return fecha.slice(0, 7);
  if (agrupar === 'semana') {
    const dia = (new Date(`${fecha}T00:00:00Z`).getUTCDay() + 6) % 7; // lunes = 0
    return sumarDias(fecha, -dia);
  }
  return fecha;
}

function etiquetaGrupo(clave, agrupar) {
  if (agrupar === 'mes') return `${MESES[Number(clave.slice(5, 7)) - 1]} ${clave.slice(0, 4)}`;
  if (agrupar === 'semana') return `Semana del ${formatoFecha(clave)}`;
  return `${DIAS[new Date(`${clave}T00:00:00Z`).getUTCDay()]} ${formatoFecha(clave)}`;
}

function rangoTexto(desde, hasta) {
  return desde === hasta ? `del ${formatoFecha(desde)}` : `del ${formatoFecha(desde)} al ${formatoFecha(hasta)}`;
}

// ------------------------------------------------------------------
// Ocupación
// ------------------------------------------------------------------
function ocupacion(db, { desde, hasta, agrupar = 'dia' }) {
  const conf = leerConfig(db);
  const nocheHoy = nocheDe(ahora(), conf);
  // Las noches futuras no se cuentan (no hay reservas): se corta en la noche de hoy
  const hastaReal = hasta > nocheHoy ? nocheHoy : hasta;
  const totalHab = db.prepare('SELECT COUNT(*) n FROM habitaciones WHERE activa = 1').get().n;

  const porDia = new Map();
  for (let d = desde; d <= hastaReal; d = sumarDias(d, 1)) porDia.set(d, { ocupadas: 0, personas: 0 });

  const estadias = db.prepare(`SELECT noche_inicio, noches, estado, personas FROM estadias
                               WHERE estado <> 'anulada' AND noche_inicio <= ?`).all(hastaReal);
  const finRango = sumarDias(hastaReal, 1);
  for (const e of estadias) {
    // Noches de la estadía: [noche_inicio, fin)
    const fin = e.estado === 'cerrada' ? sumarDias(e.noche_inicio, e.noches) : sumarDias(nocheHoy, 1);
    const ini = e.noche_inicio > desde ? e.noche_inicio : desde;
    const fi = fin < finRango ? fin : finRango;
    for (let d = ini; d < fi; d = sumarDias(d, 1)) {
      const x = porDia.get(d);
      if (x) { x.ocupadas += 1; x.personas += e.personas; }
    }
  }

  const grupos = new Map();
  for (const [d, x] of porDia) {
    const k = claveGrupo(d, agrupar);
    if (!grupos.has(k)) grupos.set(k, { periodo: etiquetaGrupo(k, agrupar), dias: 0, ocupadas: 0, disponibles: 0, personas: 0 });
    const g = grupos.get(k);
    g.dias += 1;
    g.ocupadas += x.ocupadas;
    g.disponibles += totalHab;
    g.personas += x.personas;
  }
  const filas = [...grupos.values()].map((g) => ({ ...g, porcentaje: g.disponibles ? g.ocupadas / g.disponibles : 0 }));
  const tot = filas.reduce((t, f) => ({
    dias: t.dias + f.dias, ocupadas: t.ocupadas + f.ocupadas, disponibles: t.disponibles + f.disponibles, personas: t.personas + f.personas,
  }), { dias: 0, ocupadas: 0, disponibles: 0, personas: 0 });

  return {
    titulo: 'Ocupación',
    subtitulo: `${rangoTexto(desde, hasta)} · ${totalHab} habitaciones activas`
      + (hastaReal < hasta ? ` · solo hasta la noche de hoy (${formatoFecha(nocheHoy)})` : ''),
    tablas: [{
      titulo: 'Ocupación',
      columnas: [
        { clave: 'periodo', titulo: agrupar === 'dia' ? 'Noche' : 'Periodo', tipo: 'texto' },
        { clave: 'dias', titulo: 'Noches', tipo: 'entero' },
        { clave: 'ocupadas', titulo: 'Habitaciones-noche ocupadas', tipo: 'entero' },
        { clave: 'disponibles', titulo: 'Habitaciones-noche totales', tipo: 'entero' },
        { clave: 'porcentaje', titulo: 'Ocupación', tipo: 'porcentaje' },
        { clave: 'personas', titulo: 'Huéspedes-noche', tipo: 'entero' },
      ],
      filas,
      total: filas.length ? { periodo: 'TOTAL', ...tot, porcentaje: tot.disponibles ? tot.ocupadas / tot.disponibles : 0 } : null,
    }],
  };
}

// ------------------------------------------------------------------
// Ingresos (pagos recibidos, sin anulados; las devoluciones restan)
// ------------------------------------------------------------------
function ingresos(db, { desde, hasta, agrupar = 'dia' }) {
  const pagos = db.prepare(`
    SELECT p.fecha, p.monto, p.metodo, p.concepto, p.referencia, u.nombre AS usuario, COALESCE(h.numero, '—') AS habitacion,
           COALESCE(g.nombre, v.cliente, 'Venta rápida') AS huesped
    FROM pagos p JOIN usuarios u ON u.id = p.usuario_id
    LEFT JOIN ventas v ON v.id = p.venta_id
    LEFT JOIN estadias e ON e.id = COALESCE(p.estadia_id, v.estadia_id)
    LEFT JOIN habitaciones h ON h.id = e.habitacion_id LEFT JOIN huespedes g ON g.id = e.huesped_id
    WHERE p.anulado = 0 AND p.fecha >= ? AND p.fecha <= ? ORDER BY p.fecha`).all(`${desde} 00:00:00`, `${hasta} 23:59:59`);

  const colsMetodo = Object.entries(METODOS).map(([k, v]) => ({ clave: k, titulo: v, tipo: 'soles' }));
  const filaDe = (etiqueta, lista) => {
    const t = totalesPorMetodo(lista);
    const f = { periodo: etiqueta, cantidad: t.cantidad, total: t.total };
    for (const m of Object.keys(METODOS)) f[m] = t.porMetodo[m].neto;
    return f;
  };

  // Por periodo
  const grupos = new Map();
  for (const p of pagos) {
    const k = claveGrupo(p.fecha.slice(0, 10), agrupar);
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(p);
  }
  const filas = [...grupos.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, l]) => filaDe(etiquetaGrupo(k, agrupar), l));

  // Por recepcionista
  const porUsuario = new Map();
  for (const p of pagos) {
    if (!porUsuario.has(p.usuario)) porUsuario.set(p.usuario, []);
    porUsuario.get(p.usuario).push(p);
  }
  const filasUsuario = [...porUsuario.entries()].sort().map(([u, l]) => filaDe(u, l));

  const total = pagos.length ? filaDe('TOTAL', pagos) : null;
  return {
    titulo: 'Ingresos',
    subtitulo: `${rangoTexto(desde, hasta)} · ${pagos.length} pago(s) · las devoluciones se restan`,
    tablas: [
      {
        titulo: 'Por periodo',
        columnas: [{ clave: 'periodo', titulo: agrupar === 'dia' ? 'Día' : 'Periodo', tipo: 'texto' }, { clave: 'cantidad', titulo: 'Pagos', tipo: 'entero' }, ...colsMetodo, { clave: 'total', titulo: 'Total', tipo: 'soles' }],
        filas,
        total,
      },
      {
        titulo: 'Por recepcionista',
        columnas: [{ clave: 'periodo', titulo: 'Recepcionista', tipo: 'texto' }, { clave: 'cantidad', titulo: 'Pagos', tipo: 'entero' }, ...colsMetodo, { clave: 'total', titulo: 'Total', tipo: 'soles' }],
        filas: filasUsuario,
        total,
      },
      {
        titulo: 'Detalle de pagos',
        columnas: [
          { clave: 'fecha', titulo: 'Fecha y hora', tipo: 'fechahora' },
          { clave: 'habitacion', titulo: 'Hab.', tipo: 'texto' },
          { clave: 'huesped', titulo: 'Huésped', tipo: 'texto' },
          { clave: 'concepto', titulo: 'Concepto', tipo: 'texto' },
          { clave: 'metodo', titulo: 'Método', tipo: 'texto' },
          { clave: 'referencia', titulo: 'N.º operación', tipo: 'texto' },
          { clave: 'usuario', titulo: 'Registró', tipo: 'texto' },
          { clave: 'monto', titulo: 'Monto', tipo: 'soles' },
        ],
        filas: pagos.map((p) => ({ ...p, concepto: CONCEPTOS[p.concepto], metodo: METODOS[p.metodo] })),
        total: pagos.length ? { fecha: null, habitacion: 'TOTAL', monto: total.total } : null,
      },
    ],
  };
}

// ------------------------------------------------------------------
// Huéspedes actuales
// ------------------------------------------------------------------
function actuales(db) {
  const filas = db.prepare(`
    SELECT e.id, h.numero AS habitacion, g.nombre AS huesped, g.tipo_doc, g.num_doc, g.nacionalidad, g.procedencia, g.telefono,
           e.personas, e.entrada, e.salida_prevista, e.noche_inicio,
           (SELECT COALESCE(SUM(monto), 0) FROM pagos p WHERE p.estadia_id = e.id AND p.anulado = 0) AS pagado
    FROM estadias e JOIN habitaciones h ON h.id = e.habitacion_id JOIN huespedes g ON g.id = e.huesped_id
    WHERE e.estado = 'activa' ORDER BY CAST(h.numero AS INTEGER), h.numero`).all();
  const acomp = db.prepare(`SELECT g.nombre, g.tipo_doc, g.num_doc FROM estadia_acompanantes a JOIN huespedes g ON g.id = a.huesped_id WHERE a.estadia_id = ?`);
  for (const f of filas) {
    f.documento = `${TIPOS_DOC[f.tipo_doc]} ${f.num_doc}`;
    f.acompanantes = acomp.all(f.id).map((a) => `${a.nombre} (${TIPOS_DOC[a.tipo_doc]} ${a.num_doc})`).join('; ');
    f.noches = Math.max(1, diasEntre(f.noche_inicio, f.salida_prevista));
  }
  const personas = filas.reduce((s, f) => s + f.personas, 0);
  return {
    titulo: 'Huéspedes actuales',
    subtitulo: `${filas.length} habitación(es) ocupada(s) · ${personas} persona(s) · al ${formatoFecha(ahora())} ${ahora().slice(11, 16)}`,
    tablas: [{
      titulo: 'Huéspedes actuales',
      columnas: [
        { clave: 'habitacion', titulo: 'Hab.', tipo: 'texto' },
        { clave: 'huesped', titulo: 'Titular', tipo: 'texto' },
        { clave: 'documento', titulo: 'Documento', tipo: 'texto' },
        { clave: 'nacionalidad', titulo: 'Nacionalidad', tipo: 'texto' },
        { clave: 'procedencia', titulo: 'Procedencia', tipo: 'texto' },
        { clave: 'telefono', titulo: 'Teléfono', tipo: 'texto' },
        { clave: 'acompanantes', titulo: 'Acompañantes', tipo: 'texto' },
        { clave: 'personas', titulo: 'Personas', tipo: 'entero' },
        { clave: 'entrada', titulo: 'Entrada', tipo: 'fechahora' },
        { clave: 'salida_prevista', titulo: 'Salida prevista', tipo: 'fecha' },
        { clave: 'noches', titulo: 'Noches previstas', tipo: 'entero' },
        { clave: 'pagado', titulo: 'Pagado', tipo: 'soles' },
      ],
      filas,
      total: filas.length ? { habitacion: 'TOTAL', personas, pagado: filas.reduce((s, f) => s + f.pagado, 0) } : null,
    }],
  };
}

// ------------------------------------------------------------------
// Llegadas y salidas de un día
// ------------------------------------------------------------------
function movimientosDia(db, { fecha }) {
  const llegadas = db.prepare(`
    SELECT e.entrada, g.nombre AS huesped, g.tipo_doc, g.num_doc, g.nacionalidad, e.personas, e.salida_prevista,
           (SELECT h.numero FROM estadia_tramos t JOIN habitaciones h ON h.id = t.habitacion_id WHERE t.estadia_id = e.id ORDER BY t.id LIMIT 1) AS habitacion
    FROM estadias e JOIN huespedes g ON g.id = e.huesped_id
    WHERE e.estado <> 'anulada' AND substr(e.entrada, 1, 10) = ? ORDER BY e.entrada`).all(fecha);
  const salidas = db.prepare(`
    SELECT e.salida, h.numero AS habitacion, g.nombre AS huesped, e.noches, e.total, e.entrada
    FROM estadias e JOIN habitaciones h ON h.id = e.habitacion_id JOIN huespedes g ON g.id = e.huesped_id
    WHERE e.estado = 'cerrada' AND substr(e.salida, 1, 10) = ? ORDER BY e.salida`).all(fecha);
  const pendientes = db.prepare(`
    SELECT h.numero AS habitacion, g.nombre AS huesped, g.telefono, e.salida_prevista, e.entrada
    FROM estadias e JOIN habitaciones h ON h.id = e.habitacion_id JOIN huespedes g ON g.id = e.huesped_id
    WHERE e.estado = 'activa' AND e.salida_prevista <= ? ORDER BY e.salida_prevista, CAST(h.numero AS INTEGER)`).all(fecha);
  for (const l of llegadas) l.documento = `${TIPOS_DOC[l.tipo_doc]} ${l.num_doc}`;

  return {
    titulo: 'Llegadas y salidas',
    subtitulo: `${formatoFecha(fecha)} · ${llegadas.length} llegada(s) · ${salidas.length} salida(s) · ${pendientes.length} salida(s) pendiente(s)`,
    tablas: [
      {
        titulo: 'Llegadas',
        columnas: [
          { clave: 'entrada', titulo: 'Hora', tipo: 'fechahora' },
          { clave: 'habitacion', titulo: 'Hab.', tipo: 'texto' },
          { clave: 'huesped', titulo: 'Titular', tipo: 'texto' },
          { clave: 'documento', titulo: 'Documento', tipo: 'texto' },
          { clave: 'nacionalidad', titulo: 'Nacionalidad', tipo: 'texto' },
          { clave: 'personas', titulo: 'Personas', tipo: 'entero' },
          { clave: 'salida_prevista', titulo: 'Salida prevista', tipo: 'fecha' },
        ],
        filas: llegadas,
        total: null,
      },
      {
        titulo: 'Salidas realizadas',
        columnas: [
          { clave: 'salida', titulo: 'Hora', tipo: 'fechahora' },
          { clave: 'habitacion', titulo: 'Hab.', tipo: 'texto' },
          { clave: 'huesped', titulo: 'Titular', tipo: 'texto' },
          { clave: 'entrada', titulo: 'Entrada', tipo: 'fechahora' },
          { clave: 'noches', titulo: 'Noches', tipo: 'entero' },
          { clave: 'total', titulo: 'Total cobrado', tipo: 'soles' },
        ],
        filas: salidas,
        total: salidas.length ? { habitacion: 'TOTAL', noches: salidas.reduce((s, x) => s + x.noches, 0), total: salidas.reduce((s, x) => s + x.total, 0) } : null,
      },
      {
        titulo: 'Salidas pendientes',
        columnas: [
          { clave: 'habitacion', titulo: 'Hab.', tipo: 'texto' },
          { clave: 'huesped', titulo: 'Titular', tipo: 'texto' },
          { clave: 'telefono', titulo: 'Teléfono', tipo: 'texto' },
          { clave: 'entrada', titulo: 'Entrada', tipo: 'fechahora' },
          { clave: 'salida_prevista', titulo: 'Salida prevista', tipo: 'fecha' },
        ],
        filas: pendientes,
        total: null,
      },
    ],
  };
}

// ------------------------------------------------------------------
// Resumen de hoy (tarjetas en la parte superior)
// ------------------------------------------------------------------
function resumenHoy(db) {
  const hoy = ahora().slice(0, 10);
  const habs = db.prepare('SELECT estado, COUNT(*) n FROM habitaciones WHERE activa = 1 GROUP BY estado').all();
  const cuenta = { disponible: 0, ocupada: 0, limpieza: 0, mantenimiento: 0 };
  for (const x of habs) cuenta[x.estado] = x.n;
  const total = Object.values(cuenta).reduce((a, b) => a + b, 0);
  const personas = db.prepare("SELECT COALESCE(SUM(personas), 0) n FROM estadias WHERE estado = 'activa'").get().n;
  const llegadas = db.prepare("SELECT COUNT(*) n FROM estadias WHERE estado <> 'anulada' AND substr(entrada, 1, 10) = ?").get(hoy).n;
  const salidas = db.prepare("SELECT COUNT(*) n FROM estadias WHERE estado = 'cerrada' AND substr(salida, 1, 10) = ?").get(hoy).n;
  const pendientes = db.prepare("SELECT COUNT(*) n FROM estadias WHERE estado = 'activa' AND salida_prevista <= ?").get(hoy).n;
  const pagosHoy = db.prepare('SELECT monto, metodo, anulado FROM pagos WHERE anulado = 0 AND substr(fecha, 1, 10) = ?').all(hoy);
  const t = totalesPorMetodo(pagosHoy);
  return {
    fecha: hoy,
    habitaciones: { ...cuenta, total, porcentaje: total ? cuenta.ocupada / total : 0 },
    personas, llegadas, salidas, pendientes,
    ingresos: t.total,
    ingresosPorMetodo: Object.fromEntries(Object.entries(t.porMetodo).map(([k, v]) => [k, v.neto])),
  };
}

// ------------------------------------------------------------------
// Tickets emitidos (auditoría: numeración sin saltos, anulados, reimpresiones)
// ------------------------------------------------------------------
function tickets(db, { desde, hasta }) {
  const filas = db.prepare(`
    SELECT t.numero, t.tipo, t.fecha, t.anulado, t.motivo_anulacion, t.reimpresiones, t.contenido, u.nombre AS usuario
    FROM tickets t JOIN usuarios u ON u.id = t.usuario_id
    WHERE t.fecha >= ? AND t.fecha <= ? ORDER BY t.numero`).all(`${desde} 00:00:00`, `${hasta} 23:59:59`);
  const lista = filas.map((f) => {
    const c = JSON.parse(f.contenido);
    return {
      numero: `T-${String(f.numero).padStart(6, '0')}`, n: f.numero, fecha: f.fecha,
      tipo: f.tipo === 'checkin' ? 'Ingreso' : 'Salida', habitacion: c.habitacion, huesped: c.huesped,
      monto: f.tipo === 'checkout' ? c.total : (c.adelanto ? c.adelanto.monto : 0),
      usuario: f.usuario, estado: f.anulado ? `ANULADO: ${f.motivo_anulacion || ''}` : 'Válido', reimpresiones: f.reimpresiones,
    };
  });
  // Verificación: los números del periodo deben ser seguidos
  const saltos = [];
  for (let i = 1; i < lista.length; i++) if (lista[i].n !== lista[i - 1].n + 1) saltos.push(`${lista[i - 1].numero} → ${lista[i].numero}`);
  const anulados = lista.filter((x) => x.estado !== 'Válido').length;
  return {
    titulo: 'Tickets emitidos',
    subtitulo: `${rangoTexto(desde, hasta)} · ${lista.length} ticket(s)`
      + (lista.length ? ` · del ${lista[0].numero} al ${lista[lista.length - 1].numero}` : '')
      + ` · ${anulados} anulado(s) · ${saltos.length ? `¡SALTOS EN LA NUMERACIÓN: ${saltos.join(', ')}!` : 'numeración sin saltos'}`,
    tablas: [{
      titulo: 'Tickets',
      columnas: [
        { clave: 'numero', titulo: 'N.º', tipo: 'texto' },
        { clave: 'fecha', titulo: 'Fecha y hora', tipo: 'fechahora' },
        { clave: 'tipo', titulo: 'Tipo', tipo: 'texto' },
        { clave: 'habitacion', titulo: 'Hab.', tipo: 'texto' },
        { clave: 'huesped', titulo: 'Huésped', tipo: 'texto' },
        { clave: 'usuario', titulo: 'Atendió', tipo: 'texto' },
        { clave: 'estado', titulo: 'Estado', tipo: 'texto' },
        { clave: 'reimpresiones', titulo: 'Reimpresiones', tipo: 'entero' },
        { clave: 'monto', titulo: 'Monto', tipo: 'soles' },
      ],
      filas: lista,
      total: null,
    }],
  };
}

// ------------------------------------------------------------------
// Ventas de consumos por producto (con ganancia si se registró el costo)
// ------------------------------------------------------------------
const CATEGORIAS = { bebidas: 'Bebidas', snacks: 'Snacks', aseo: 'Aseo', otros: 'Otros' };
function ventas(db, { desde, hasta }) {
  const filas = db.prepare(`
    SELECT p.nombre AS producto, p.categoria, SUM(vi.cantidad) AS cantidad, SUM(vi.subtotal) AS ingreso,
           SUM(CASE WHEN vi.costo IS NULL THEN NULL ELSE vi.costo * vi.cantidad END) AS costo_total,
           SUM(CASE WHEN vi.costo IS NULL THEN 1 ELSE 0 END) AS sin_costo
    FROM venta_items vi JOIN ventas v ON v.id = vi.venta_id JOIN productos p ON p.id = vi.producto_id
    WHERE v.anulada = 0 AND v.fecha >= ? AND v.fecha <= ?
    GROUP BY p.id ORDER BY ingreso DESC`).all(`${desde} 00:00:00`, `${hasta} 23:59:59`);
  for (const f of filas) {
    f.categoria = CATEGORIAS[f.categoria] || f.categoria;
    // La ganancia solo se muestra si todas las unidades vendidas tenían costo registrado
    f.ganancia = f.sin_costo ? null : f.ingreso - f.costo_total;
    if (f.sin_costo) f.costo_total = null;
  }
  const sum = (k) => filas.reduce((s, f) => s + (f[k] || 0), 0);
  return {
    titulo: 'Ventas de consumos',
    subtitulo: `${rangoTexto(desde, hasta)} · ${sum('cantidad')} unidad(es) · la ganancia aparece solo si se registró el costo`,
    tablas: [{
      titulo: 'Por producto',
      columnas: [
        { clave: 'producto', titulo: 'Producto', tipo: 'texto' },
        { clave: 'categoria', titulo: 'Categoría', tipo: 'texto' },
        { clave: 'cantidad', titulo: 'Unidades', tipo: 'entero' },
        { clave: 'ingreso', titulo: 'Ingreso', tipo: 'soles' },
        { clave: 'costo_total', titulo: 'Costo', tipo: 'soles' },
        { clave: 'ganancia', titulo: 'Ganancia', tipo: 'soles' },
      ],
      filas,
      total: filas.length ? { producto: 'TOTAL', cantidad: sum('cantidad'), ingreso: sum('ingreso'), costo_total: sum('costo_total'), ganancia: sum('ganancia') } : null,
    }],
  };
}

module.exports = { ocupacion, ingresos, actuales, movimientosDia, resumenHoy, tickets, ventas, claveGrupo, etiquetaGrupo };
