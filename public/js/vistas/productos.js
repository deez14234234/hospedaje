// Productos e inventario (solo admin): productos, ingreso de mercadería, conteo físico y movimientos.
import { h, api, aviso, ventana, campo, datosForm, soles, fechaHora, llenar } from '../util.js';
import { CATEGORIAS, imagenProducto } from '../componentes/pos.js';

const ICONOS = ['🥤', '🧃', '💧', '🍺', '☕', '🍫', '🍪', '🥜', '🍟', '🍬', '🧴', '🧼', '🪥', '🧻', '🪒', '🔋', '🩹', '💊', '🚬', '📦'];
const aSoles = (c) => (c === null || c === undefined ? '' : (c / 100).toFixed(2));
const TIPOS_MOV = { venta: 'Venta', anulacion: 'Anulación', ingreso: 'Ingreso', conteo: 'Conteo' };

/** Reduce una foto a 160 px y la convierte en texto (para guardarla en la base de datos). */
function reducirFoto(archivo) {
  return new Promise((resolver, rechazar) => {
    const lector = new FileReader();
    lector.onerror = () => rechazar(new Error('No se pudo leer la imagen.'));
    lector.onload = () => {
      const img = new Image();
      img.onerror = () => rechazar(new Error('El archivo no es una imagen válida.'));
      img.onload = () => {
        const lado = 160;
        const escala = Math.min(1, lado / Math.max(img.width, img.height));
        const lienzo = document.createElement('canvas');
        lienzo.width = Math.round(img.width * escala);
        lienzo.height = Math.round(img.height * escala);
        lienzo.getContext('2d').drawImage(img, 0, 0, lienzo.width, lienzo.height);
        resolver(lienzo.toDataURL('image/jpeg', 0.8));
      };
      img.src = lector.result;
    };
    lector.readAsDataURL(archivo);
  });
}

export async function vistaProductos() {
  const raiz = h('div');

  async function cargar() {
    const lista = await api('GET', '/api/productos?todos=1');
    const bajos = lista.filter((p) => p.activo && p.stock <= p.stock_minimo);
    llenar(raiz,
      h('div', { class: 'encabezado' },
        h('h1', {}, 'Productos e inventario'),
        h('div', { class: 'botones' },
          h('button', { class: 'primario', onclick: () => editar(null) }, '+ Nuevo producto'),
          h('button', { onclick: () => conteo(lista) }, '📋 Conteo físico'),
          h('button', { onclick: () => movimientos() }, 'Movimientos'))),
      bajos.length ? h('div', { class: 'aviso-linea' }, `Stock bajo: ${bajos.map((p) => `${p.nombre} (${p.stock})`).join(', ')}`) : null,
      h('div', { class: 'tabla-cont' }, h('table', {},
        h('thead', {}, h('tr', {},
          h('th', {}, ''), h('th', {}, 'Producto'), h('th', {}, 'Categoría'), h('th', { class: 'num' }, 'Precio'),
          h('th', { class: 'num' }, 'Costo'), h('th', { class: 'num' }, 'Stock'), h('th', { class: 'num' }, 'Mínimo'), h('th', {}, ''))),
        h('tbody', {}, lista.length ? lista.map((p) => h('tr', { class: p.activo ? '' : 'inactivo' },
          h('td', {}, imagenProducto(p, 'tabla-img')),
          h('td', {}, h('strong', {}, p.nombre), p.activo ? null : h('span', { class: 'etiqueta gris' }, ' Desactivado')),
          h('td', {}, CATEGORIAS[p.categoria]),
          h('td', { class: 'num' }, soles(p.precio)),
          h('td', { class: 'num' }, p.costo === null ? '—' : soles(p.costo)),
          h('td', { class: 'num' }, h('span', { class: p.stock <= 0 ? 'texto-peligro' : p.stock <= p.stock_minimo ? 'etiqueta ambar' : '' }, p.stock)),
          h('td', { class: 'num' }, p.stock_minimo),
          h('td', {}, h('div', { class: 'botones' },
            h('button', { class: 'chico', onclick: () => ingreso(p) }, '+ Ingreso'),
            h('button', { class: 'chico', onclick: () => editar(p) }, 'Editar')))))
          : h('tr', {}, h('td', { colspan: 8, class: 'vacio' }, 'Aún no hay productos. Cree el primero con "+ Nuevo producto".'))))),
      h('p', { class: 'texto-suave' }, 'El stock solo cambia con ventas, ingresos de mercadería y conteos físicos (todo queda registrado en "Movimientos").'),
    );
  }

  async function editar(p) {
    const nuevo = !p;
    let foto = p?.foto || null;
    let icono = p?.icono || '';
    const vista = h('div', { class: 'producto-vista' });
    const dibujarVista = () => llenar(vista, imagenProducto({ foto, icono, categoria: categoria.value }, 'pos-img'));
    const categoria = h('select', { name: 'categoria', value: p?.categoria || 'bebidas', onchange: dibujarVista },
      Object.entries(CATEGORIAS).map(([k, v]) => h('option', { value: k }, v)));
    const iconos = h('div', { class: 'selector-iconos' }, ICONOS.map((ic) => h('button', {
      type: 'button', class: 'chico', onclick: () => { icono = ic; foto = null; dibujarVista(); },
    }, ic)));
    const archivo = h('input', { type: 'file', accept: 'image/*', onchange: async () => {
      if (!archivo.files[0]) return;
      try { foto = await reducirFoto(archivo.files[0]); dibujarVista(); } catch (e) { aviso(e.message, 'error'); }
    } });
    dibujarVista();

    const ok = await ventana({
      titulo: nuevo ? 'Nuevo producto' : `Editar: ${p.nombre}`,
      contenido: [
        h('div', { class: 'producto-cabecera' }, vista, h('div', { style: { flex: 1 } },
          campo('Nombre', h('input', { name: 'nombre', required: true, maxlength: 60, value: p?.nombre || '' })),
          campo('Categoría', categoria))),
        h('div', { class: 'fila-dinero' },
          campo('Precio de venta (S/)', h('input', { name: 'precio', type: 'number', min: 0, step: '0.01', required: true, value: aSoles(p?.precio) })),
          campo('Costo (S/, opcional)', h('input', { name: 'costo', type: 'number', min: 0, step: '0.01', value: aSoles(p?.costo) }), 'Para calcular la ganancia.')),
        h('div', { class: 'fila-dinero' },
          nuevo ? campo('Stock inicial', h('input', { name: 'stock', type: 'number', min: 0, value: 0 })) : null,
          campo('Stock mínimo', h('input', { name: 'stock_minimo', type: 'number', min: 0, value: p?.stock_minimo ?? 0 }), 'Avisa cuando quede esta cantidad o menos.')),
        h('div', { class: 'campo' }, h('strong', {}, 'Ícono o foto (opcional)'), iconos,
          h('div', { class: 'botones', style: { marginTop: '.5rem' } }, archivo,
            h('button', { type: 'button', class: 'chico', onclick: () => { foto = null; icono = ''; dibujarVista(); } }, 'Quitar imagen'))),
        nuevo ? null : h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'activo', checked: !!p.activo }), 'Producto activo (aparece en la venta)'),
      ],
      alGuardar: async (form) => {
        const d = { ...datosForm(form), icono, foto };
        if (nuevo) await api('POST', '/api/productos', d);
        else await api('PUT', `/api/productos/${p.id}`, d);
      },
    });
    if (ok) { aviso('Producto guardado.'); cargar(); }
  }

  async function ingreso(p) {
    const ok = await ventana({
      titulo: `Ingreso de mercadería · ${p.nombre}`,
      textoGuardar: 'Registrar ingreso',
      contenido: [
        h('p', {}, `Stock actual: `, h('strong', {}, p.stock)),
        h('div', { class: 'fila-dinero' },
          campo('Cantidad que entra', h('input', { name: 'cantidad', type: 'number', min: 1, required: true })),
          campo('Costo unitario (S/, opcional)', h('input', { name: 'costo', type: 'number', min: 0, step: '0.01', value: aSoles(p.costo) }))),
        campo('Nota (proveedor, factura…)', h('input', { name: 'nota', maxlength: 200 })),
      ],
      alGuardar: (form) => api('POST', `/api/productos/${p.id}/ingreso`, datosForm(form)),
    });
    if (ok) { aviso('Ingreso registrado.'); cargar(); }
  }

  async function conteo(lista) {
    const activos = lista.filter((p) => p.activo);
    const entradas = new Map();
    const resultado = await ventana({
      titulo: 'Conteo físico de inventario',
      textoGuardar: 'Guardar conteo',
      ancha: true,
      contenido: [
        h('p', {}, 'Cuente lo que hay en la realidad y anótelo. Deje en blanco los productos que no contó. Las diferencias se guardan como alerta.'),
        h('div', { class: 'tabla-cont' }, h('table', {},
          h('thead', {}, h('tr', {}, h('th', {}, 'Producto'), h('th', { class: 'num' }, 'Según sistema'), h('th', {}, 'Contado'), h('th', { class: 'num' }, 'Diferencia'))),
          h('tbody', {}, activos.map((p) => {
            const dif = h('td', { class: 'num' });
            const inp = h('input', { type: 'number', min: 0, style: { width: '110px' }, oninput: () => {
              const v = inp.value === '' ? null : Number(inp.value);
              llenar(dif, v === null ? '' : h('strong', { class: v - p.stock < 0 ? 'texto-peligro' : '' }, `${v - p.stock > 0 ? '+' : ''}${v - p.stock}`));
            } });
            entradas.set(p.id, inp);
            return h('tr', {}, h('td', {}, p.nombre), h('td', { class: 'num' }, p.stock), h('td', {}, inp), dif);
          })))),
        campo('Nota', h('input', { name: 'nota', maxlength: 300 })),
      ],
      alGuardar: async (form) => api('POST', '/api/productos/conteos', {
        nota: datosForm(form).nota,
        items: [...entradas].map(([producto_id, inp]) => ({ producto_id, contado: inp.value })),
      }),
    });
    if (resultado) {
      aviso(resultado.diferencias.length ? `Conteo guardado con ${resultado.diferencias.length} diferencia(s). Se creó una alerta.` : 'Conteo guardado: todo cuadra.', resultado.diferencias.length ? 'info' : 'ok');
      cargar();
    }
  }

  async function movimientos() {
    const lista = await api('GET', '/api/productos/movimientos');
    await ventana({
      titulo: 'Movimientos de stock (últimos 300)',
      soloCerrar: true,
      ancha: true,
      contenido: h('div', { class: 'tabla-cont' }, h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'Fecha'), h('th', {}, 'Producto'), h('th', {}, 'Tipo'), h('th', { class: 'num' }, 'Cantidad'), h('th', { class: 'num' }, 'Stock'), h('th', {}, 'Usuario'), h('th', {}, 'Nota'))),
        h('tbody', {}, lista.map((m) => h('tr', {},
          h('td', {}, fechaHora(m.fecha)), h('td', {}, m.producto), h('td', {}, TIPOS_MOV[m.tipo]),
          h('td', { class: 'num' }, `${m.cantidad > 0 ? '+' : ''}${m.cantidad}`), h('td', { class: 'num' }, m.stock_resultante),
          h('td', {}, m.usuario || ''), h('td', {}, m.nota || '')))))),
    });
  }

  await cargar();
  return raiz;
}
