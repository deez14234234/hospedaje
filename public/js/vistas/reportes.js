// Reportes para el administrador: resumen de hoy, ocupación, ingresos, huéspedes actuales, llegadas y salidas.
import {
  h, api, aviso, campo, soles, fecha, fechaHora, hoyLima, sumarDias, llenar, descargar, METODOS,
} from '../util.js';

const REPORTES = [
  { id: 'ocupacion', titulo: 'Ocupación', filtros: 'rango' },
  { id: 'ingresos', titulo: 'Ingresos', filtros: 'rango' },
  { id: 'actuales', titulo: 'Huéspedes actuales', filtros: 'ninguno' },
  { id: 'llegadas-salidas', titulo: 'Llegadas y salidas', filtros: 'dia' },
  { id: 'ventas', titulo: 'Ventas de consumos', filtros: 'rango' },
  { id: 'tickets', titulo: 'Tickets', filtros: 'rango' },
];

const pct = (x) => `${(x * 100).toLocaleString('es-PE', { maximumFractionDigits: 1 })}%`;

/** Muestra un valor según el tipo de columna. */
function celda(col, v) {
  if (v === null || v === undefined || v === '') return '';
  switch (col.tipo) {
    case 'soles': return soles(v);
    case 'porcentaje': return h('div', { class: 'barra-pct' },
      h('span', { class: 'pista' }, h('span', { class: 'relleno', style: { width: `${Math.min(100, v * 100)}%` } })),
      h('b', {}, pct(v)));
    case 'fecha': return fecha(v);
    case 'fechahora': return fechaHora(v);
    case 'entero': return Number(v).toLocaleString('es-PE');
    default: return String(v);
  }
}

const numerica = (c) => ['soles', 'entero', 'porcentaje'].includes(c.tipo);

function tablaReporte(t) {
  const MAX = 300;
  const filas = t.filas.slice(0, MAX);
  return h('div', { class: 'panel' },
    h('h2', {}, t.titulo),
    t.filas.length ? h('div', { class: 'tabla-cont' }, h('table', {},
      h('thead', {}, h('tr', {}, t.columnas.map((c) => h('th', { class: numerica(c) ? 'num' : '' }, c.titulo)))),
      h('tbody', {},
        filas.map((f) => h('tr', {}, t.columnas.map((c) => h('td', { class: numerica(c) ? 'num' : '' }, celda(c, f[c.clave]))))),
        t.total ? h('tr', { class: 'total' }, t.columnas.map((c) => h('td', { class: numerica(c) ? 'num' : '' }, celda(c, t.total[c.clave])))) : null)))
      : h('p', { class: 'texto-suave' }, 'Sin datos.'),
    t.filas.length > MAX ? h('p', { class: 'texto-suave' }, `Se muestran ${MAX} de ${t.filas.length} filas. Exporte a Excel para verlas todas.`) : null);
}

function tarjeta(titulo, valor, detalle, clase = '') {
  return h('div', { class: `kpi ${clase}` }, h('span', { class: 'kpi-titulo' }, titulo), h('span', { class: 'kpi-valor' }, valor), detalle ? h('span', { class: 'kpi-detalle' }, detalle) : null);
}

async function resumenHoy() {
  const r = await api('GET', '/api/reportes/hoy');
  const metodos = Object.entries(r.ingresosPorMetodo).filter(([, v]) => v).map(([k, v]) => `${METODOS[k]} ${soles(v)}`).join(' · ');
  return h('div', { class: 'kpis' },
    tarjeta('Ocupación ahora', pct(r.habitaciones.porcentaje), `${r.habitaciones.ocupada} de ${r.habitaciones.total} habitaciones`, 'ocupada'),
    tarjeta('Personas alojadas', r.personas),
    tarjeta('Llegadas hoy', r.llegadas),
    tarjeta('Salidas hoy', r.salidas, r.pendientes ? `${r.pendientes} pendiente(s)` : 'ninguna pendiente', r.pendientes ? 'alerta' : ''),
    tarjeta('Ingresos hoy', soles(r.ingresos), metodos || 'sin pagos'),
    tarjeta('Disponibles', r.habitaciones.disponible, `${r.habitaciones.limpieza} en limpieza · ${r.habitaciones.mantenimiento} en mantenimiento`, 'disponible'));
}

export async function vistaReportes({ params }) {
  let actual = REPORTES.find((x) => x.id === params.get('r')) || REPORTES[0];
  const zonaKpi = h('div');
  const pestanas = h('div', { class: 'pestanas' });
  const zonaFiltros = h('div', { class: 'panel' });
  const zonaResultado = h('div');

  // Filtros
  const desde = h('input', { type: 'date', value: hoyLima().slice(0, 8) + '01' });
  const hasta = h('input', { type: 'date', value: hoyLima() });
  const dia = h('input', { type: 'date', value: hoyLima() });
  const agrupar = h('select', {}, h('option', { value: 'dia' }, 'Por día'), h('option', { value: 'semana' }, 'Por semana'), h('option', { value: 'mes' }, 'Por mes'));

  function preset(nombre) {
    const hoy = hoyLima();
    const lunes = sumarDias(hoy, -((new Date(`${hoy}T12:00:00Z`).getUTCDay() + 6) % 7));
    const inicioMes = `${hoy.slice(0, 8)}01`;
    const finMesAnterior = sumarDias(inicioMes, -1);
    const opciones = {
      hoy: [hoy, hoy, 'dia'],
      semana: [lunes, hoy, 'dia'],
      mes: [inicioMes, hoy, 'dia'],
      'mes-anterior': [`${finMesAnterior.slice(0, 8)}01`, finMesAnterior, 'dia'],
      anio: [`${hoy.slice(0, 4)}-01-01`, hoy, 'mes'],
    };
    [desde.value, hasta.value, agrupar.value] = opciones[nombre];
    ver();
  }

  function consulta(excel = false) {
    const q = new URLSearchParams();
    if (actual.filtros === 'rango') { q.set('desde', desde.value); q.set('hasta', hasta.value); q.set('agrupar', agrupar.value); }
    if (actual.filtros === 'dia') q.set('fecha', dia.value);
    if (excel) q.set('formato', 'xlsx');
    return `/api/reportes/${actual.id}?${q}`;
  }

  async function ver() {
    llenar(zonaResultado, h('p', { class: 'cargando' }, 'Generando reporte…'));
    try {
      const rep = await api('GET', consulta());
      llenar(zonaResultado, h('p', { class: 'subtitulo-rep' }, rep.subtitulo), rep.tablas.map(tablaReporte));
    } catch (e) {
      llenar(zonaResultado, h('div', { class: 'panel' }, h('p', { class: 'error-form' }, e.message)));
    }
  }

  async function exportar(boton) {
    boton.disabled = true;
    try {
      const nombre = await descargar(consulta(true));
      aviso(`Excel descargado: ${nombre} (carpeta Descargas).`);
    } catch (e) {
      aviso(e.message, 'error');
    } finally {
      boton.disabled = false;
    }
  }

  function dibujarFiltros() {
    llenar(pestanas, REPORTES.map((x) => h('button', {
      type: 'button',
      class: x === actual ? 'primario' : '',
      onclick: () => { actual = x; history.replaceState(null, '', `#/reportes?r=${x.id}`); dibujarFiltros(); ver(); },
    }, x.titulo)));

    const btnExcel = h('button', { type: 'button', class: 'exito', onclick: () => exportar(btnExcel) }, 'Exportar a Excel');
    llenar(zonaFiltros,
      actual.filtros === 'rango' ? h('div', { class: 'botones', style: { marginBottom: '.8rem' } },
        h('span', { class: 'texto-suave' }, 'Rápido:'),
        ...[['hoy', 'Hoy'], ['semana', 'Esta semana'], ['mes', 'Este mes'], ['mes-anterior', 'Mes anterior'], ['anio', 'Este año']]
          .map(([k, t]) => h('button', { type: 'button', class: 'chico', onclick: () => preset(k) }, t))) : null,
      h('form', { class: 'filtros', onsubmit: (e) => { e.preventDefault(); ver(); } },
        actual.filtros === 'rango' ? [campo('Desde', desde), campo('Hasta', hasta), campo('Agrupar', agrupar)] : null,
        actual.filtros === 'dia' ? campo('Día', dia) : null,
        h('button', { type: 'submit', class: 'primario' }, actual.filtros === 'ninguno' ? 'Actualizar' : 'Ver reporte'),
        btnExcel));
  }

  const raiz = h('div', {},
    h('div', { class: 'encabezado' }, h('h1', {}, 'Reportes')),
    zonaKpi, pestanas, zonaFiltros, zonaResultado);

  dibujarFiltros();
  const [kpi] = await Promise.all([resumenHoy().catch((e) => h('p', { class: 'error-form' }, e.message)), ver()]);
  llenar(zonaKpi, kpi);
  return raiz;
}
