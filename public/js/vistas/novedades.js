// Cuaderno de novedades: notas entre turnos.
import { h, api, aviso, ventana, campo, fechaHora, llenar, confirmar } from '../util.js';

/** Muestra las notas no leídas (al iniciar sesión). */
export async function mostrarNoLeidas() {
  let notas;
  try { notas = await api('GET', '/api/notas/no-leidas'); } catch { return; }
  if (!notas.length) return;
  await ventana({
    titulo: `📝 Novedades del turno (${notas.length})`,
    textoGuardar: 'Entendido, marcar como leídas',
    contenido: h('div', {}, notas.map((n) => tarjetaNota(n, { compacta: true }))),
    alGuardar: () => api('POST', '/api/notas/leidas', { ids: notas.map((n) => n.id) }),
  });
  window.dispatchEvent(new Event('notas-cambiaron'));
}

function tarjetaNota(n, { compacta = false, alResolver } = {}) {
  return h('div', { class: `nota ${n.prioridad} ${n.estado}` },
    h('div', { class: 'nota-cabecera' },
      n.prioridad === 'urgente' ? h('span', { class: 'gravedad alta' }, 'Urgente') : null,
      n.habitacion ? h('span', { class: 'etiqueta' }, `Hab. ${n.habitacion}`) : null,
      h('span', { class: 'texto-suave' }, `${n.autor} · ${fechaHora(n.fecha)}`)),
    h('div', { class: 'nota-texto' }, n.texto),
    n.estado === 'resuelta' ? h('div', { class: 'alerta-revisada' }, `✔ Resuelta por ${n.resuelta_por_nombre} el ${fechaHora(n.resuelta_fecha)}${n.comentario ? `: ${n.comentario}` : ''}`) : null,
    !compacta && n.estado === 'abierta' ? h('button', { type: 'button', class: 'chico', onclick: alResolver }, '✔ Marcar como resuelta') : null);
}

export async function vistaNovedades() {
  const raiz = h('div');
  const habs = (await api('GET', '/api/habitaciones')).filter((x) => x.activa);
  let filtro = 'abiertas';
  const texto = h('textarea', { maxlength: 500, required: true, placeholder: 'Ejemplo: la ducha de la 118 gotea · el de la 110 paga mañana' });
  const prioridad = h('select', {}, h('option', { value: 'normal' }, 'Normal'), h('option', { value: 'urgente' }, 'Urgente'));
  const habitacion = h('select', {}, h('option', { value: '' }, '(ninguna)'), habs.map((x) => h('option', { value: x.id }, `Habitación ${x.numero}`)));
  const lista = h('div');
  const pestanas = h('div', { class: 'pestanas' });

  async function cargar() {
    const notas = await api('GET', `/api/notas?estado=${filtro}`);
    llenar(pestanas, [['abiertas', 'Pendientes'], ['resueltas', 'Resueltas'], ['todas', 'Todas']].map(([k, v]) =>
      h('button', { type: 'button', class: k === filtro ? 'primario' : '', onclick: () => { filtro = k; cargar(); } }, v)));
    // Las que se están viendo se marcan como leídas
    const noLeidas = notas.filter((n) => !n.leida).map((n) => n.id);
    if (noLeidas.length) api('POST', '/api/notas/leidas', { ids: noLeidas }).then(() => window.dispatchEvent(new Event('notas-cambiaron'))).catch(() => {});
    llenar(lista, notas.length ? notas.map((n) => tarjetaNota(n, { alResolver: () => resolver(n) }))
      : h('div', { class: 'panel vacio' }, filtro === 'abiertas' ? '✔ No hay novedades pendientes.' : 'No hay notas.'));
  }

  async function resolver(n) {
    const comentario = await confirmar(`¿Marcar como resuelta? "${n.texto}"`, { titulo: 'Resolver novedad', textoSi: 'Marcar como resuelta' });
    if (!comentario) return;
    try { await api('POST', `/api/notas/${n.id}/resolver`, {}); aviso('Novedad resuelta.'); cargar(); } catch (e) { aviso(e.message, 'error'); }
  }

  llenar(raiz,
    h('div', { class: 'encabezado' }, h('div', {}, h('h1', {}, 'Novedades'), h('p', { class: 'subtitulo' }, 'Cuaderno para dejar avisos entre turnos.'))),
    h('div', { class: 'panel' },
      h('form', { onsubmit: async (e) => {
        e.preventDefault();
        try {
          await api('POST', '/api/notas', { texto: texto.value, prioridad: prioridad.value, habitacion_id: habitacion.value || null });
          texto.value = ''; prioridad.value = 'normal'; habitacion.value = '';
          aviso('Nota guardada.');
          filtro = 'abiertas';
          cargar();
        } catch (err) { aviso(err.message, 'error'); }
      } },
      campo('Nueva nota', texto),
      h('div', { class: 'fila' }, campo('Prioridad', prioridad), campo('Habitación (opcional)', habitacion)),
      h('button', { type: 'submit', class: 'primario' }, 'Guardar nota'))),
    pestanas, lista);
  await cargar();
  return raiz;
}
