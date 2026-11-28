// Tablero de habitaciones agrupadas por piso, con colores por estado.
import { h, api, aviso, ventana, campo, soles, fecha, fechaHora, llenar } from '../util.js';
import { abrirEstadia } from './estadia.js';

export const ESTADOS = {
  disponible: 'Disponible',
  ocupada: 'Ocupada',
  limpieza: 'En limpieza',
  mantenimiento: 'Mantenimiento',
};

let temporizador = null;

export async function vistaTablero() {
  const raiz = h('div');

  async function cargar() {
    const habitaciones = (await api('GET', '/api/habitaciones')).filter((x) => x.activa);

    // Contadores por estado
    const cuenta = { disponible: 0, ocupada: 0, limpieza: 0, mantenimiento: 0 };
    for (const x of habitaciones) cuenta[x.estado]++;

    // Agrupar por piso
    const pisos = new Map();
    for (const x of habitaciones) {
      if (!pisos.has(x.piso)) pisos.set(x.piso, []);
      pisos.get(x.piso).push(x);
    }

    const vencidas = habitaciones.filter((x) => x.vencida);
    llenar(raiz, 
      vencidas.length ? h('div', { class: 'aviso-linea alerta' },
        `Salida vencida en: ${vencidas.map((x) => `${x.numero} (${x.huesped})`).join(', ')}. Haga el check-out o extienda la estadía.`) : null,
      h('div', { class: 'encabezado' },
        h('h1', {}, 'Habitaciones'),
        h('div', { class: 'leyenda' },
          Object.entries(ESTADOS).map(([k, nombre]) =>
            h('span', { class: `chip ${k}` }, `${nombre}: ${cuenta[k]}`)))),
      [...pisos.entries()].sort((a, b) => a[0] - b[0]).map(([piso, lista]) =>
        h('section', { class: 'piso' },
          h('h2', {}, `Piso ${piso}`),
          h('div', { class: 'cuadricula' }, lista.map(tarjeta)))),
      habitaciones.length ? null : h('div', { class: 'panel' }, 'No hay habitaciones activas.'),
    );
  }

  function tarjeta(x) {
    const ocupada = x.estado === 'ocupada' && x.estadia_id;
    return h('button', {
      class: `hab ${x.estado} ${x.vencida ? 'vencida' : ''}`,
      onclick: () => (ocupada ? abrirEstadia(x.estadia_id, cargar) : detalle(x)),
      title: `Habitación ${x.numero}`,
    },
    h('span', { class: 'hab-num' }, x.numero),
    h('span', { class: 'hab-tipo' }, `${x.tipo} · ${x.capacidad} pers.`),
    ocupada ? h('span', { class: 'hab-huesped' }, x.huesped) : null,
    ocupada ? h('span', { class: 'hab-nota' }, x.vencida ? `¡Salida vencida! (${fecha(x.salida_prevista)})` : `Hasta ${fecha(x.salida_prevista)}`) : null,
    h('span', { class: 'hab-estado' }, ESTADOS[x.estado]),
    x.estado === 'mantenimiento' && x.nota_estado ? h('span', { class: 'hab-nota' }, x.nota_estado) : null,
    );
  }

  async function cambiarEstado(x, estado, cerrar) {
    let nota = null;
    if (estado === 'mantenimiento') {
      const motivo = h('textarea', { name: 'nota', required: true, maxlength: 300 });
      const ok = await ventana({
        titulo: `Mantenimiento · Habitación ${x.numero}`,
        contenido: campo('¿Qué problema tiene?', motivo, 'Ejemplo: no hay agua caliente, foco quemado…'),
        textoGuardar: 'Poner en mantenimiento',
        alGuardar: () => { if (!motivo.value.trim()) throw new Error('Escriba el motivo.'); return motivo.value.trim(); },
      });
      if (!ok) return;
      nota = ok;
    }
    try {
      await api('POST', `/api/habitaciones/${x.id}/estado`, { estado, nota });
      cerrar(true);
      aviso(`Habitación ${x.numero}: ${ESTADOS[estado]}`);
      cargar();
    } catch (e) {
      aviso(e.message, 'error');
    }
  }

  function detalle(x) {
    ventana({
      titulo: `Habitación ${x.numero}`,
      soloCerrar: true,
      contenido: (cerrar) => {
        const acciones = [];
        if (x.estado === 'disponible') {
          acciones.push(h('button', { type: 'button', class: 'primario grande', onclick: () => { cerrar(false); location.hash = `#/checkin?hab=${x.id}`; } },
            'Hacer check-in en esta habitación'));
        }
        if (x.estado === 'limpieza' || x.estado === 'mantenimiento') {
          acciones.push(h('button', { type: 'button', class: 'exito grande', onclick: () => cambiarEstado(x, 'disponible', cerrar) },
            x.estado === 'limpieza' ? '✔ Limpieza terminada: marcar disponible' : '✔ Reparada: marcar disponible'));
        }
        if (x.estado === 'disponible') {
          acciones.push(h('button', { type: 'button', class: 'grande', onclick: () => cambiarEstado(x, 'limpieza', cerrar) }, 'Pasar a limpieza'));
        }
        if (x.estado === 'disponible' || x.estado === 'limpieza') {
          acciones.push(h('button', { type: 'button', class: 'grande', onclick: () => cambiarEstado(x, 'mantenimiento', cerrar) }, 'Poner en mantenimiento'));
        }
        return [
          h('p', {}, h('span', { class: `chip ${x.estado}` }, ESTADOS[x.estado]),
            h('span', { class: 'texto-suave' }, ` desde ${fechaHora(x.estado_desde)}`)),
          h('table', { class: 'datos' }, h('tbody', {},
            h('tr', {}, h('th', {}, 'Tipo'), h('td', {}, x.tipo)),
            h('tr', {}, h('th', {}, 'Piso'), h('td', {}, x.piso)),
            h('tr', {}, h('th', {}, 'Capacidad'), h('td', {}, `${x.capacidad} persona(s)`)),
            h('tr', {}, h('th', {}, 'Precio por noche'), h('td', {}, soles(x.precio))),
            x.nota_estado ? h('tr', {}, h('th', {}, 'Motivo'), h('td', {}, x.nota_estado)) : null,
            x.notas ? h('tr', {}, h('th', {}, 'Notas'), h('td', {}, x.notas)) : null)),
          acciones.length ? h('div', { class: 'acciones-hab' }, acciones) : null,
        ];
      },
    });
  }

  await cargar();

  // Actualiza el tablero cada 20 segundos (por si otro equipo hizo cambios)
  clearInterval(temporizador);
  temporizador = setInterval(() => {
    if (!document.body.contains(raiz)) return clearInterval(temporizador);
    if (document.querySelector('dialog[open]')) return; // no refrescar con una ventana abierta
    cargar().catch(() => {});
  }, 20000);

  return raiz;
}
