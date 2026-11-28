// Ronda de control (admin, pensada para celular): marcar lo que se ve en la realidad y comparar con el tablero.
import { h, api, aviso, campo, fechaHora, llenar } from '../util.js';

const ESTADOS = { disponible: 'Disponible', ocupada: 'Ocupada', limpieza: 'En limpieza', mantenimiento: 'Mantenimiento' };

export async function vistaRonda() {
  const raiz = h('div', { class: 'ronda' });
  const marcas = new Map(); // habitacion_id -> 'ocupada' | 'vacia'

  async function cargar(resultado = null) {
    const [habs, anteriores] = await Promise.all([api('GET', '/api/habitaciones'), api('GET', '/api/rondas')]);
    const activas = habs.filter((x) => x.activa);
    const contador = h('strong');
    const nota = h('input', { maxlength: 300, placeholder: 'Opcional' });
    const actualizarContador = () => llenar(contador, `${marcas.size} de ${activas.length}`);

    const filas = activas.map((x) => {
      const botones = ['ocupada', 'vacia'].map((v) => h('button', {
        type: 'button',
        class: `ronda-btn ${v} ${marcas.get(x.id) === v ? 'activo' : ''}`,
        onclick: (ev) => {
          if (marcas.get(x.id) === v) marcas.delete(x.id); else marcas.set(x.id, v);
          ev.currentTarget.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('activo', b.classList.contains(marcas.get(x.id))));
          actualizarContador();
        },
      }, v === 'ocupada' ? 'Ocupada' : 'Vacía'));
      return h('div', { class: 'ronda-fila' }, h('span', { class: 'ronda-num' }, x.numero), h('div', { class: 'ronda-botones' }, botones));
    });
    actualizarContador();

    llenar(raiz,
      h('div', { class: 'encabezado' }, h('div', {},
        h('h1', {}, 'Ronda de control'),
        h('p', { class: 'subtitulo' }, 'Recorra el hotel y marque lo que VE en cada habitación, sin mirar el tablero. Al guardar, el sistema compara y avisa las diferencias.'))),
      resultado ? h('div', { class: `panel ronda-resultado ${resultado.diferencias.length ? 'con-diferencias' : 'ok'}` },
        h('h2', {}, resultado.diferencias.length ? `⚠ ${resultado.diferencias.length} diferencia(s) en la ronda #${resultado.id}` : `✔ Ronda #${resultado.id}: todo coincide con el sistema`),
        resultado.diferencias.map((d) => h('div', { class: `aviso-linea ${d.grave ? 'alerta' : ''}` },
          d.real === 'ocupada'
            ? `Habitación ${d.habitacion}: OCUPADA en la realidad, pero en el sistema figura "${ESTADOS[d.sistema]}".`
            : `Habitación ${d.habitacion}: VACÍA en la realidad, pero en el sistema figura ocupada${d.huesped ? ` por ${d.huesped}` : ''}.`)),
        resultado.diferencias.length ? h('p', { class: 'texto-suave' }, 'Las diferencias se guardaron en el panel de Alertas.') : null) : null,
      h('div', { class: 'panel' },
        h('div', { class: 'ronda-lista' }, filas),
        h('p', {}, 'Marcadas: ', contador),
        campo('Nota de la ronda', nota),
        h('button', { type: 'button', class: 'primario grande ronda-guardar', onclick: async () => {
          if (!marcas.size) { aviso('Marque al menos una habitación.', 'error'); return; }
          try {
            const r = await api('POST', '/api/rondas', { items: [...marcas].map(([habitacion_id, real]) => ({ habitacion_id, real })), nota: nota.value });
            marcas.clear();
            await cargar(r);
            window.scrollTo(0, 0);
            window.dispatchEvent(new Event('alertas-cambiaron'));
          } catch (e) { aviso(e.message, 'error'); }
        } }, 'Guardar ronda y comparar')),
      anteriores.length ? h('div', { class: 'panel' },
        h('h2', {}, 'Rondas anteriores'),
        h('div', { class: 'tabla-cont' }, h('table', {},
          h('thead', {}, h('tr', {}, h('th', {}, 'N.º'), h('th', {}, 'Fecha'), h('th', {}, 'Hizo'), h('th', { class: 'num' }, 'Revisadas'), h('th', { class: 'num' }, 'Diferencias'))),
          h('tbody', {}, anteriores.map((x) => h('tr', {},
            h('td', {}, `#${x.id}`), h('td', {}, fechaHora(x.fecha)), h('td', {}, x.usuario), h('td', { class: 'num' }, x.revisadas),
            h('td', { class: 'num' }, x.diferencias ? h('strong', { class: 'texto-peligro' }, x.diferencias) : '0'))))))) : null);
  }

  await cargar();
  return raiz;
}
