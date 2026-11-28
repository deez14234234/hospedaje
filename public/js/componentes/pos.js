// Punto de venta de consumos (estilo caja registradora moderna):
// buscador, más vendidos, pestañas por categoría, tarjetas grandes y carrito con + y −.
import { h, api, aviso, ventana, campo, soles, selectMetodo, llenar, confirmar } from '../util.js';

export const CATEGORIAS = { bebidas: 'Bebidas', snacks: 'Snacks', aseo: 'Aseo', otros: 'Otros' };
export const ICONO_CATEGORIA = { bebidas: '🥤', snacks: '🍫', aseo: '🧴', otros: '📦' };

/** Imagen del producto: foto, ícono elegido o el ícono de su categoría. */
export function imagenProducto(p, clase = 'pos-img') {
  if (p.foto) return h('img', { class: clase, src: p.foto, alt: '' });
  return h('span', { class: clase }, p.icono || ICONO_CATEGORIA[p.categoria] || '📦');
}

/**
 * Crea el punto de venta.
 *  estadia: { id, habitacion, huesped } para vender a un huésped (permite "Cargar a la habitación"), o null para venta rápida.
 *  alTerminar(): se llama después de una venta exitosa.
 */
export async function crearPOS({ estadia = null, alTerminar = () => {} } = {}) {
  const [productos, masVendidos] = await Promise.all([api('GET', '/api/productos'), api('GET', '/api/productos/mas-vendidos')]);
  const porId = new Map(productos.map((p) => [p.id, p]));
  const carrito = new Map(); // producto_id -> cantidad
  let categoria = 'todas';

  const buscador = h('input', { type: 'search', class: 'buscador', placeholder: 'Buscar producto…', autocomplete: 'off', oninput: () => dibujarProductos() });
  const pestanas = h('div', { class: 'pestanas pos-pestanas' });
  const zonaRapidos = h('div', { class: 'pos-rapidos' });
  const grilla = h('div', { class: 'pos-grilla' });
  const zonaCarrito = h('div', { class: 'pos-carrito-lineas' });
  const total = h('div', { class: 'pos-total' });
  const metodo = selectMetodo('efectivo');
  const referencia = h('input', { maxlength: 60, placeholder: 'N.º de operación (opcional)' });
  const cliente = h('input', { maxlength: 80, placeholder: 'Nombre (opcional)' });
  const error = h('div', { class: 'error-form' });
  const btnCargar = estadia ? h('button', { type: 'button', class: 'primario grande', onclick: () => vender('habitacion') }, `Cargar a la habitación ${estadia.habitacion}`) : null;
  const btnCobrar = h('button', { type: 'button', class: 'exito grande', onclick: () => vender('inmediato') }, 'Cobrar ahora');

  function agregar(p, delta = 1) {
    const actual = carrito.get(p.id) || 0;
    const nuevo = Math.max(0, Math.min(99, actual + delta));
    if (nuevo === 0) carrito.delete(p.id); else carrito.set(p.id, nuevo);
    dibujarCarrito();
    dibujarProductos();
  }

  function tarjeta(p) {
    const enCarrito = carrito.get(p.id) || 0;
    const bajo = p.stock <= p.stock_minimo;
    return h('button', { type: 'button', class: `pos-producto ${enCarrito ? 'en-carrito' : ''}`, onclick: () => agregar(p) },
      enCarrito ? h('span', { class: 'pos-cantidad' }, enCarrito) : null,
      imagenProducto(p),
      h('span', { class: 'pos-nombre' }, p.nombre),
      h('span', { class: 'pos-precio' }, soles(p.precio)),
      h('span', { class: `pos-stock ${p.stock <= 0 ? 'agotado' : bajo ? 'bajo' : ''}` }, p.stock <= 0 ? 'Sin stock' : `Stock: ${p.stock}`));
  }

  function dibujarProductos() {
    const q = buscador.value.trim().toLowerCase();
    const lista = productos.filter((p) => (categoria === 'todas' || p.categoria === categoria) && (!q || p.nombre.toLowerCase().includes(q)));
    llenar(pestanas, [['todas', 'Todos'], ...Object.entries(CATEGORIAS)].map(([k, v]) =>
      h('button', { type: 'button', class: k === categoria ? 'primario' : '', onclick: () => { categoria = k; dibujarProductos(); } }, v)));
    const rapidos = masVendidos.map((id) => porId.get(id)).filter(Boolean);
    llenar(zonaRapidos, rapidos.length && !q ? [h('span', { class: 'texto-suave' }, 'Más vendidos:'),
      rapidos.map((p) => h('button', { type: 'button', class: 'chico', onclick: () => agregar(p) }, imagenProducto(p, 'pos-img-mini'), ` ${p.nombre}`))] : null);
    llenar(grilla, lista.length ? lista.map(tarjeta)
      : h('p', { class: 'texto-suave' }, productos.length ? 'No hay productos con ese nombre.' : 'Todavía no hay productos. El administrador los crea en "Productos e inventario".'));
  }

  function totalCarrito() {
    let t = 0;
    for (const [id, c] of carrito) t += porId.get(id).precio * c;
    return t;
  }

  function dibujarCarrito() {
    if (!carrito.size) {
      llenar(zonaCarrito, h('p', { class: 'texto-suave pos-vacio' }, 'Toque un producto para agregarlo.'));
    } else {
      llenar(zonaCarrito, [...carrito].map(([id, c]) => {
        const p = porId.get(id);
        return h('div', { class: 'pos-linea' },
          h('div', { class: 'pos-linea-nombre' }, p.nombre, h('span', { class: 'texto-suave' }, ` ${soles(p.precio)}`)),
          h('div', { class: 'pos-linea-ctrl' },
            h('button', { type: 'button', class: 'chico', onclick: () => agregar(p, -1), 'aria-label': 'Quitar uno' }, '−'),
            h('strong', {}, c),
            h('button', { type: 'button', class: 'chico', onclick: () => agregar(p, 1), 'aria-label': 'Agregar uno' }, '+')),
          h('div', { class: 'pos-linea-sub' }, soles(p.precio * c)));
      }));
    }
    llenar(total, h('span', {}, 'Total'), h('strong', {}, soles(totalCarrito())));
    const vacio = !carrito.size;
    btnCobrar.disabled = vacio;
    if (btnCargar) btnCargar.disabled = vacio;
    llenar(btnCobrar, vacio ? 'Cobrar ahora' : `Cobrar ahora ${soles(totalCarrito())}`);
  }

  async function vender(modo, confirmarSinStock = false) {
    error.textContent = '';
    if (!carrito.size) return;
    const cuerpo = {
      modo,
      estadia_id: estadia ? estadia.id : null,
      items: [...carrito].map(([producto_id, cantidad]) => ({ producto_id, cantidad })),
      metodo: metodo.value,
      referencia: referencia.value,
      cliente: cliente.value,
      confirmar_sin_stock: confirmarSinStock,
    };
    btnCobrar.disabled = true;
    if (btnCargar) btnCargar.disabled = true;
    try {
      const r = await api('POST', '/api/ventas', cuerpo);
      aviso(modo === 'habitacion' ? `Consumo de ${soles(r.total)} cargado a la habitación ${estadia.habitacion}.` : `Venta cobrada: ${soles(r.total)}.`);
      carrito.clear();
      alTerminar(r);
    } catch (e) {
      if (e.datos && e.datos.requiereConfirmacion) {
        const ok = await confirmar(`${e.message} ¿Registrar la venta igual? (Se avisará al administrador.)`, { titulo: 'Stock insuficiente', textoSi: 'Sí, vender igual' });
        if (ok) return vender(modo, true);
      } else {
        error.textContent = e.message;
      }
    } finally {
      dibujarCarrito();
    }
  }

  dibujarProductos();
  dibujarCarrito();

  return h('div', { class: 'pos' },
    h('div', { class: 'pos-catalogo' }, buscador, zonaRapidos, pestanas, grilla),
    h('div', { class: 'pos-carrito' },
      h('h3', {}, estadia ? `Habitación ${estadia.habitacion} · ${estadia.huesped}` : 'Venta rápida'),
      zonaCarrito,
      total,
      estadia ? null : campo('Cliente', cliente),
      h('div', { class: 'pos-pago' }, campo('Método de pago (si cobra ahora)', metodo), campo('N.º de operación', referencia)),
      error,
      h('div', { class: 'pos-acciones' }, btnCargar, btnCobrar)));
}

/** Abre el punto de venta en una ventana para un huésped. Devuelve true si se vendió algo. */
export async function abrirConsumos(estadia) {
  let vendio = false;
  let pos;
  try {
    pos = await crearPOS({ estadia, alTerminar: () => { vendio = true; cerrarVentana(); } });
  } catch (e) { aviso(e.message, 'error'); return false; }
  let cerrarVentana = () => {};
  await ventana({
    titulo: `Consumos · Habitación ${estadia.habitacion}`,
    soloCerrar: true,
    ancha: true,
    contenido: (cerrar) => { cerrarVentana = () => cerrar(true); return pos; },
  });
  return vendio;
}
