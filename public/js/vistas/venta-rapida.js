// Venta rápida: vender consumos a alguien que no está alojado (se cobra al momento).
import { h, llenar } from '../util.js';
import { crearPOS } from '../componentes/pos.js';

export async function vistaVentaRapida() {
  const raiz = h('div');
  async function cargar() {
    const pos = await crearPOS({ estadia: null, alTerminar: () => cargar() });
    llenar(raiz,
      h('div', { class: 'encabezado' },
        h('div', {}, h('h1', {}, 'Venta rápida'), h('p', { class: 'subtitulo' }, 'Para personas que no están alojadas. Para un huésped, use "Agregar consumo" en su habitación.'))),
      h('div', { class: 'panel' }, pos));
  }
  await cargar();
  return raiz;
}
