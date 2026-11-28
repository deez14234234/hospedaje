// Administración de habitaciones y tipos (solo admin).
import { h, api, aviso, ventana, campo, datosForm, soles, llenar } from '../util.js';
import { ESTADOS } from './tablero.js';

const aSoles = (c) => (c / 100).toFixed(2);

export async function vistaAdminHabitaciones() {
  const raiz = h('div');
  let tipos = [];

  async function cargar() {
    const [habs, ts] = await Promise.all([api('GET', '/api/habitaciones'), api('GET', '/api/habitaciones/tipos')]);
    tipos = ts;

    llenar(raiz, 
      h('div', { class: 'encabezado' },
        h('h1', {}, 'Tipos y precios'),
        h('button', { class: 'primario', onclick: () => editarTipo(null) }, '+ Nuevo tipo')),
      h('div', { class: 'tabla-cont' }, h('table', {},
        h('thead', {}, h('tr', {},
          h('th', {}, 'Tipo'), h('th', {}, 'Descripción'), h('th', { class: 'num' }, 'Capacidad'),
          h('th', { class: 'num' }, 'Precio por noche'), h('th', { class: 'num' }, 'Habitaciones'), h('th', {}, ''))),
        h('tbody', {}, tipos.map((t) => h('tr', { class: t.activo ? '' : 'inactivo' },
          h('td', {}, h('strong', {}, t.nombre), t.activo ? null : [' ', h('span', { class: 'etiqueta gris' }, 'Desactivado')]),
          h('td', {}, t.descripcion || ''),
          h('td', { class: 'num' }, t.capacidad),
          h('td', { class: 'num' }, soles(t.precio)),
          h('td', { class: 'num' }, t.habitaciones),
          h('td', {}, h('button', { class: 'chico', onclick: () => editarTipo(t) }, 'Editar'))))))),

      h('div', { class: 'encabezado', style: { marginTop: '2rem' } },
        h('h1', {}, 'Habitaciones'),
        h('button', { class: 'primario', onclick: () => editarHab(null) }, '+ Nueva habitación')),
      h('div', { class: 'tabla-cont' }, h('table', {},
        h('thead', {}, h('tr', {},
          h('th', {}, 'Número'), h('th', { class: 'num' }, 'Piso'), h('th', {}, 'Tipo'),
          h('th', { class: 'num' }, 'Capacidad'), h('th', { class: 'num' }, 'Precio por noche'),
          h('th', {}, 'Estado'), h('th', {}, ''))),
        h('tbody', {}, habs.map((x) => h('tr', { class: x.activa ? '' : 'inactivo' },
          h('td', {}, h('strong', {}, x.numero)),
          h('td', { class: 'num' }, x.piso),
          h('td', {}, x.tipo),
          h('td', { class: 'num' }, x.capacidad),
          h('td', { class: 'num' }, soles(x.precio)),
          h('td', {}, x.activa ? h('span', { class: `chip ${x.estado}` }, ESTADOS[x.estado]) : h('span', { class: 'etiqueta gris' }, 'Desactivada')),
          h('td', {}, h('button', { class: 'chico', onclick: () => editarHab(x) }, 'Editar'))))))),
      h('p', { class: 'texto-suave' },
        'Cambiar un precio no afecta a los huéspedes que ya están alojados: ellos mantienen la tarifa de su check-in.'),
    );
  }

  async function editarTipo(t) {
    const nuevo = !t;
    const ok = await ventana({
      titulo: nuevo ? 'Nuevo tipo de habitación' : `Editar tipo: ${t.nombre}`,
      contenido: [
        campo('Nombre', h('input', { name: 'nombre', required: true, maxlength: 50, value: t?.nombre || '' })),
        campo('Descripción', h('input', { name: 'descripcion', maxlength: 200, value: t?.descripcion || '' })),
        h('div', { class: 'fila' },
          campo('Capacidad (personas)', h('input', { name: 'capacidad', type: 'number', min: 1, max: 20, required: true, value: t?.capacidad ?? 1 })),
          campo('Precio por noche (S/)', h('input', { name: 'precio', type: 'number', min: 0, step: '0.01', required: true, value: t ? aSoles(t.precio) : '' }))),
        nuevo ? null : h('label', { class: 'check' },
          h('input', { type: 'checkbox', name: 'aplicar_a_habitaciones' }),
          `Aplicar esta capacidad y precio a las ${t.habitaciones} habitación(es) de este tipo`),
        nuevo ? null : h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'activo', checked: !!t.activo }), 'Tipo activo'),
        nuevo ? null : campo('Motivo del cambio (opcional)', h('input', { name: 'motivo', maxlength: 300 })),
      ],
      alGuardar: (form) => nuevo
        ? api('POST', '/api/habitaciones/tipos', datosForm(form))
        : api('PUT', `/api/habitaciones/tipos/${t.id}`, datosForm(form)),
    });
    if (ok) { aviso('Guardado.'); cargar(); }
  }

  async function editarHab(x) {
    const nuevo = !x;
    const activos = tipos.filter((t) => t.activo || (x && t.id === x.tipo_id));
    const capacidad = h('input', { name: 'capacidad', type: 'number', min: 1, max: 20, required: true, value: x?.capacidad ?? activos[0]?.capacidad ?? 1 });
    const precio = h('input', { name: 'precio', type: 'number', min: 0, step: '0.01', required: true, value: x ? aSoles(x.precio) : aSoles(activos[0]?.precio ?? 0) });
    const tipo = h('select', {
      name: 'tipo_id',
      value: x?.tipo_id ?? activos[0]?.id,
      // Al elegir otro tipo, sugiere su capacidad y precio
      onchange: () => {
        const t = tipos.find((y) => y.id === Number(tipo.value));
        if (t) { capacidad.value = t.capacidad; precio.value = aSoles(t.precio); }
      },
    }, activos.map((t) => h('option', { value: t.id }, t.nombre)));

    const ok = await ventana({
      titulo: nuevo ? 'Nueva habitación' : `Editar habitación ${x.numero}`,
      contenido: [
        h('div', { class: 'fila' },
          campo('Número', h('input', { name: 'numero', required: true, maxlength: 10, value: x?.numero || '' })),
          campo('Piso', h('input', { name: 'piso', type: 'number', required: true, min: -5, max: 50, value: x?.piso ?? 1 }))),
        campo('Tipo', tipo),
        h('div', { class: 'fila' },
          campo('Capacidad (personas)', capacidad),
          campo('Precio por noche (S/)', precio)),
        campo('Notas', h('input', { name: 'notas', maxlength: 300, value: x?.notas || '' })),
        nuevo ? null : h('label', { class: 'check' },
          h('input', { type: 'checkbox', name: 'activa', checked: !!x.activa }),
          'Habitación activa (aparece en el tablero)'),
        nuevo ? null : campo('Motivo del cambio (opcional)', h('input', { name: 'motivo', maxlength: 300 })),
      ],
      alGuardar: (form) => nuevo
        ? api('POST', '/api/habitaciones', datosForm(form))
        : api('PUT', `/api/habitaciones/${x.id}`, datosForm(form)),
    });
    if (ok) { aviso('Guardado.'); cargar(); }
  }

  await cargar();
  return raiz;
}
