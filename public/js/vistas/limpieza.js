// Pantalla para el personal de limpieza (pensada para celular): "Limpié la habitación X".
import { h, api, aviso, confirmar, fechaHora, llenar } from '../util.js';
import { estado } from '../estado.js';

const ESTADOS = { disponible: 'Disponible', ocupada: 'Ocupada', limpieza: 'Por limpiar', mantenimiento: 'Mantenimiento' };
let temporizador = null;

/** "hace 45 min", "hace 3 h" */
function hace(texto) {
  if (!texto) return '';
  const lima = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(new Date()).replace(', ', 'T');
  const min = Math.max(0, Math.round((Date.parse(`${lima}:00Z`) - Date.parse(`${texto.replace(' ', 'T')}Z`)) / 60000));
  if (min < 60) return `hace ${min} min`;
  if (min < 48 * 60) return `hace ${Math.floor(min / 60)} h`;
  return `hace ${Math.floor(min / 1440)} días`;
}

export async function vistaLimpieza() {
  const raiz = h('div', { class: 'limpieza' });
  let filtro = 'pendientes';

  async function marcar(x) {
    const ok = await confirmar(`¿Confirma que terminó de limpiar la habitación ${x.numero}?`, { titulo: `Habitación ${x.numero}`, textoSi: 'Sí, ya la limpié' });
    if (!ok) return;
    try {
      const r = await api('POST', `/api/habitaciones/${x.id}/limpia`, {});
      aviso(r.nuevoEstado === 'disponible' ? `¡Listo! La habitación ${x.numero} quedó disponible.` : `Limpieza de la habitación ${x.numero} registrada.`);
      cargar();
    } catch (e) { aviso(e.message, 'error'); }
  }

  async function cargar() {
    const habs = (await api('GET', '/api/habitaciones')).filter((x) => x.activa);
    const pendientes = habs.filter((x) => x.estado === 'limpieza');
    const lista = filtro === 'pendientes' ? pendientes : habs;
    llenar(raiz,
      h('div', { class: 'limpieza-cabecera' },
        h('h1', {}, `Hola, ${estado.usuario.nombre.split(' ')[0]}`),
        h('p', { class: 'subtitulo' }, pendientes.length ? `Hay ${pendientes.length} habitación(es) por limpiar.` : '¡Todo limpio! No hay habitaciones pendientes.')),
      h('div', { class: 'pestanas limpieza-pestanas' },
        h('button', { type: 'button', class: filtro === 'pendientes' ? 'primario' : '', onclick: () => { filtro = 'pendientes'; cargar(); } }, `Por limpiar (${pendientes.length})`),
        h('button', { type: 'button', class: filtro === 'todas' ? 'primario' : '', onclick: () => { filtro = 'todas'; cargar(); } }, `Todas (${habs.length})`)),
      lista.length ? h('div', { class: 'limpieza-lista' }, lista.map((x) => h('div', { class: `limpieza-tarjeta ${x.estado}` },
        h('div', { class: 'limpieza-info' },
          h('span', { class: 'limpieza-num' }, x.numero),
          h('div', {},
            h('span', { class: `chip ${x.estado}` }, ESTADOS[x.estado]),
            h('div', { class: 'texto-suave limpieza-detalle' },
              x.estado === 'limpieza' ? `Por limpiar desde ${fechaHora(x.estado_desde).slice(11)} (${hace(x.estado_desde)})`
                : x.estado === 'mantenimiento' ? (x.nota_estado || 'En mantenimiento')
                  : x.ultima_limpieza ? `Última limpieza: ${fechaHora(x.ultima_limpieza)}` : 'Sin limpiezas registradas'))),
        x.estado === 'limpieza'
          ? h('button', { type: 'button', class: 'exito grande', onclick: () => marcar(x) }, `✔ Limpié la ${x.numero}`)
          : x.estado === 'ocupada'
            ? h('button', { type: 'button', onclick: () => marcar(x) }, 'Limpié (con huésped)')
            : x.estado === 'disponible'
              ? h('button', { type: 'button', class: 'chico', onclick: () => marcar(x) }, 'Limpié de nuevo')
              : null)))
        : h('div', { class: 'panel limpieza-vacio' }, '🧹 No hay habitaciones por limpiar en este momento.'));
  }

  await cargar();
  clearInterval(temporizador);
  temporizador = setInterval(() => {
    if (!document.body.contains(raiz)) return clearInterval(temporizador);
    if (document.querySelector('dialog[open]')) return;
    cargar().catch(() => {});
  }, 30000);
  return raiz;
}
