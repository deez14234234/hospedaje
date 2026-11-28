// Huéspedes: alojados ahora, búsqueda, ficha con historial y edición.
import { h, api, aviso, ventana, soles, fecha, fechaHora, llenar } from '../util.js';
import { formHuesped, TIPOS_DOC } from '../componentes/huesped.js';
import { abrirEstadia } from './estadia.js';

const ESTADOS_EST = { activa: 'Alojado', cerrada: 'Terminada', anulada: 'Anulada' };

export async function vistaHuespedes() {
  const raiz = h('div');
  const zonaActuales = h('div');
  const zonaBusqueda = h('div');
  const entrada = h('input', { type: 'search', class: 'buscador', placeholder: 'Buscar por documento o nombre…', autocomplete: 'off' });
  let temporizador;

  async function cargarActuales() {
    const lista = await api('GET', '/api/estadias/activas');
    const personas = lista.reduce((s, x) => s + x.personas, 0);
    llenar(zonaActuales, 
      h('h2', {}, `Alojados ahora: ${lista.length} habitación(es), ${personas} persona(s)`),
      lista.length ? h('div', { class: 'tabla-cont' }, h('table', {},
        h('thead', {}, h('tr', {},
          h('th', {}, 'Hab.'), h('th', {}, 'Titular'), h('th', {}, 'Documento'), h('th', {}, 'Acompañantes'),
          h('th', {}, 'Entrada'), h('th', {}, 'Salida prevista'), h('th', { class: 'num' }, 'Pagado'))),
        h('tbody', {}, lista.map((x) => h('tr', { class: 'clic', onclick: () => abrirEstadia(x.id, cargarActuales) },
          h('td', {}, h('strong', {}, x.habitacion)),
          h('td', {}, x.huesped, x.telefono ? h('div', { class: 'texto-suave' }, x.telefono) : null),
          h('td', {}, `${x.tipo_doc} ${x.num_doc}`),
          h('td', {}, x.acompanantes.join(', ') || (x.personas > 1 ? `(${x.personas - 1} sin registrar)` : '—')),
          h('td', {}, fechaHora(x.entrada)),
          h('td', {}, fecha(x.salida_prevista)),
          h('td', { class: 'num' }, soles(x.pagado))))))) : h('p', { class: 'texto-suave' }, 'No hay huéspedes alojados.'),
    );
  }

  async function buscar() {
    const q = entrada.value.trim();
    const lista = await api('GET', `/api/huespedes${q ? `?q=${encodeURIComponent(q)}` : ''}`);
    llenar(zonaBusqueda, lista.length ? h('div', { class: 'tabla-cont' }, h('table', {},
      h('thead', {}, h('tr', {},
        h('th', {}, 'Nombre'), h('th', {}, 'Documento'), h('th', {}, 'Nacionalidad'), h('th', {}, 'Teléfono'),
        h('th', { class: 'num' }, 'Visitas'), h('th', {}, 'Última visita'), h('th', {}, ''))),
      h('tbody', {}, lista.map((x) => h('tr', { class: 'clic', onclick: () => ficha(x.id) },
        h('td', {}, h('strong', {}, x.nombre)),
        h('td', {}, `${TIPOS_DOC[x.tipo_doc]} ${x.num_doc}`),
        h('td', {}, x.nacionalidad || ''),
        h('td', {}, x.telefono || ''),
        h('td', { class: 'num' }, x.visitas),
        h('td', {}, fecha(x.ultima_visita) || '—'),
        h('td', {}, x.alojado_en ? h('span', { class: 'etiqueta roja' }, `En la ${x.alojado_en}`) : null))))))
      : h('p', { class: 'texto-suave' }, q ? 'No se encontraron huéspedes.' : 'Aún no hay huéspedes registrados.'));
  }

  async function ficha(id) {
    const g = await api('GET', `/api/huespedes/${id}`);
    const form = formHuesped();
    form.cargar(g);
    const notas = h('textarea', { maxlength: 500, value: g.notas || '' });
    const ok = await ventana({
      titulo: g.nombre,
      textoGuardar: 'Guardar cambios',
      contenido: [
        form.el,
        h('label', { class: 'campo' }, 'Notas sobre el huésped', notas),
        h('h3', {}, `Estadías (${g.estadias.length})`),
        g.estadias.length ? h('table', {},
          h('thead', {}, h('tr', {}, h('th', {}, 'Entrada'), h('th', {}, 'Salida'), h('th', {}, 'Hab.'), h('th', {}, 'Como'), h('th', {}, 'Estado'), h('th', { class: 'num' }, 'Total'))),
          h('tbody', {}, g.estadias.map((e) => h('tr', { class: 'clic', onclick: () => abrirEstadia(e.id) },
            h('td', {}, fecha(e.entrada)),
            h('td', {}, e.salida ? fecha(e.salida) : `prev. ${fecha(e.salida_prevista)}`),
            h('td', {}, e.habitacion),
            h('td', {}, e.rol),
            h('td', {}, ESTADOS_EST[e.estado]),
            h('td', { class: 'num' }, e.total !== null ? soles(e.total) : '—'))))) : h('p', { class: 'texto-suave' }, 'Sin estadías.'),
      ],
      alGuardar: async () => {
        await api('PUT', `/api/huespedes/${id}`, { ...form.obtener(), notas: notas.value });
        aviso('Datos del huésped guardados.');
      },
    });
    if (ok) buscar();
  }

  entrada.addEventListener('input', () => { clearTimeout(temporizador); temporizador = setTimeout(buscar, 250); });

  raiz.append(
    h('div', { class: 'encabezado' }, h('h1', {}, 'Huéspedes')),
    h('section', { class: 'panel' }, zonaActuales),
    h('section', { class: 'panel' }, h('h2', {}, 'Buscar huésped'), entrada, zonaBusqueda),
  );
  await Promise.all([cargarActuales(), buscar()]);
  return raiz;
}
