// Panel de alertas (solo admin): todo lo sospechoso, con filtros y "Revisada".
import { h, api, aviso, ventana, campo, fechaHora, hoyLima, llenar } from '../util.js';
import { abrirEstadia } from './estadia.js';

const GRAVEDAD = { alta: 'Alta', media: 'Media', baja: 'Baja' };

export async function vistaAlertas() {
  const [tipos, usuarios] = await Promise.all([api('GET', '/api/alertas/tipos'), api('GET', '/api/usuarios')]);
  const desde = h('input', { type: 'date', value: hoyLima(-30) });
  const hasta = h('input', { type: 'date', value: hoyLima() });
  const estadoSel = h('select', {}, h('option', { value: 'nuevas' }, 'Nuevas'), h('option', { value: 'revisadas' }, 'Revisadas'), h('option', { value: 'todas' }, 'Todas'));
  const gravedad = h('select', {}, h('option', { value: '' }, 'Todas'), Object.entries(GRAVEDAD).map(([k, v]) => h('option', { value: k }, v)));
  const tipo = h('select', {}, h('option', { value: '' }, 'Todos los tipos'),
    Object.entries(tipos).sort((a, b) => a[1].localeCompare(b[1])).map(([k, v]) => h('option', { value: k }, v)));
  const usuario = h('select', {}, h('option', { value: '' }, 'Todos'), usuarios.map((u) => h('option', { value: u.id }, u.nombre)));
  const zona = h('div');
  const seleccion = new Set();

  async function cargar() {
    const q = new URLSearchParams({ desde: desde.value, hasta: hasta.value, estado: estadoSel.value });
    if (gravedad.value) q.set('gravedad', gravedad.value);
    if (tipo.value) q.set('tipo', tipo.value);
    if (usuario.value) q.set('usuario_id', usuario.value);
    const lista = await api('GET', `/api/alertas?${q}`);
    seleccion.clear();
    const nuevas = lista.filter((a) => !a.revisada);
    const btnSel = h('button', { type: 'button', class: 'primario', disabled: true, onclick: () => revisar([...seleccion]) }, 'Marcar seleccionadas como revisadas');
    const actualizarSel = () => { btnSel.disabled = !seleccion.size; llenar(btnSel, seleccion.size ? `Marcar ${seleccion.size} como revisada(s)` : 'Marcar seleccionadas como revisadas'); };

    llenar(zona,
      nuevas.length ? h('div', { class: 'botones', style: { marginBottom: '1rem' } },
        h('label', { class: 'check', style: { margin: 0 } }, h('input', { type: 'checkbox', onchange: (e) => {
          zona.querySelectorAll('.alerta-check').forEach((c) => { c.checked = e.target.checked; c.dispatchEvent(new Event('change')); });
        } }), 'Seleccionar todas las nuevas'),
        btnSel) : null,
      lista.length ? lista.map((a) => {
        const check = a.revisada ? null : h('input', { type: 'checkbox', class: 'alerta-check', onchange: (e) => {
          if (e.target.checked) seleccion.add(a.id); else seleccion.delete(a.id);
          actualizarSel();
        } });
        return h('div', { class: `alerta ${a.gravedad} ${a.revisada ? 'revisada' : ''}` },
          check,
          h('div', { class: 'alerta-cuerpo' },
            h('div', { class: 'alerta-cabecera' },
              h('span', { class: `gravedad ${a.gravedad}` }, GRAVEDAD[a.gravedad]),
              h('strong', {}, a.titulo),
              h('span', { class: 'texto-suave' }, ` · ${fechaHora(a.fecha)}`),
              a.usuario ? h('span', { class: 'texto-suave' }, ` · ${a.usuario}`) : null,
              a.habitacion ? h('span', { class: 'etiqueta' }, `Hab. ${a.habitacion}`) : null),
            h('div', { class: 'alerta-detalle' }, a.detalle || ''),
            a.revisada ? h('div', { class: 'alerta-revisada' }, `✔ Revisada por ${a.revisada_por_nombre} el ${fechaHora(a.revisada_fecha)}${a.comentario ? `: ${a.comentario}` : ''}`) : null),
          h('div', { class: 'alerta-acciones' },
            a.estadia_id ? h('button', { type: 'button', class: 'chico', onclick: () => abrirEstadia(a.estadia_id) }, 'Ver estadía') : null,
            a.revisada ? null : h('button', { type: 'button', class: 'chico primario', onclick: () => revisar([a.id]) }, 'Revisada')));
      }) : h('div', { class: 'panel vacio' }, estadoSel.value === 'nuevas' ? '✔ No hay alertas nuevas con esos filtros.' : 'No hay alertas con esos filtros.'));
  }

  async function revisar(ids) {
    const comentario = h('textarea', { maxlength: 300, placeholder: 'Opcional: qué se averiguó o qué se hizo' });
    const ok = await ventana({
      titulo: ids.length === 1 ? 'Marcar alerta como revisada' : `Marcar ${ids.length} alertas como revisadas`,
      textoGuardar: 'Marcar como revisada',
      contenido: campo('Comentario', comentario),
      alGuardar: () => api('POST', '/api/alertas/revisar', { ids, comentario: comentario.value }),
    });
    if (ok) {
      aviso('Alerta(s) marcada(s) como revisada(s).');
      window.dispatchEvent(new Event('alertas-cambiaron'));
      cargar();
    }
  }

  await cargar();
  return h('div', {},
    h('div', { class: 'encabezado' }, h('div', {},
      h('h1', {}, 'Alertas'),
      h('p', { class: 'subtitulo' }, 'Todo lo que conviene revisar: descuentos, anulaciones, diferencias de caja e inventario, limpiezas sin estadía, rondas, respaldos…'))),
    h('div', { class: 'panel' }, h('form', { class: 'filtros', onsubmit: (e) => { e.preventDefault(); cargar(); } },
      campo('Desde', desde), campo('Hasta', hasta), campo('Estado', estadoSel), campo('Gravedad', gravedad), campo('Tipo', tipo), campo('Usuario', usuario),
      h('button', { type: 'submit', class: 'primario' }, 'Buscar'))),
    zona);
}
