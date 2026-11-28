// Caja: lo cobrado y aún no cerrado, cierre de caja e historial de cierres.
import {
  h, api, aviso, ventana, campo, soles, fecha, fechaHora, hoyLima, aCentimos, METODOS, llenar, imprimir, confirmar,
} from '../util.js';
import { estado, esAdmin } from '../estado.js';

const CONCEPTOS = { adelanto: 'Adelanto', pago: 'Pago', devolucion: 'Devolución', consumo: 'Consumo' };

/** Tabla de totales por método. porMetodo: { efectivo: { ingresos, devoluciones, neto, cantidad }, ... } */
function tablaTotales(porMetodo, total) {
  return h('table', { class: 'totales-caja' },
    h('thead', {}, h('tr', {},
      h('th', {}, 'Método'), h('th', { class: 'num' }, 'Pagos'), h('th', { class: 'num' }, 'Ingresos'),
      h('th', { class: 'num' }, 'Devoluciones'), h('th', { class: 'num' }, 'Neto'))),
    h('tbody', {}, Object.entries(METODOS).map(([k, nombre]) => {
      const t = porMetodo[k] || { ingresos: 0, devoluciones: 0, neto: 0, cantidad: 0 };
      return h('tr', { class: t.cantidad ? '' : 'inactivo' },
        h('td', {}, nombre), h('td', { class: 'num' }, t.cantidad), h('td', { class: 'num' }, soles(t.ingresos)),
        h('td', { class: 'num' }, t.devoluciones ? `− ${soles(t.devoluciones)}` : '—'), h('td', { class: 'num' }, h('strong', {}, soles(t.neto))));
    }),
    h('tr', { class: 'total' }, h('td', { colspan: 4 }, 'TOTAL'), h('td', { class: 'num' }, soles(total)))));
}

function tablaPagos(pagos) {
  return h('table', {},
    h('thead', {}, h('tr', {},
      h('th', {}, 'Fecha'), h('th', {}, 'Hab.'), h('th', {}, 'Huésped'), h('th', {}, 'Concepto'),
      h('th', {}, 'Método'), h('th', { class: 'num' }, 'Monto'))),
    h('tbody', {}, pagos.map((p) => h('tr', { class: p.anulado ? 'inactivo' : '' },
      h('td', {}, fechaHora(p.fecha)), h('td', {}, p.habitacion), h('td', {}, p.huesped),
      h('td', {}, CONCEPTOS[p.concepto], p.anulado ? h('span', { class: 'etiqueta gris' }, ' Anulado') : null),
      h('td', {}, METODOS[p.metodo], p.referencia ? h('span', { class: 'texto-suave' }, ` · op. ${p.referencia}`) : null),
      h('td', { class: 'num' }, soles(p.monto))))));
}

/** Contenido de un cierre (sirve para verlo y para imprimirlo). */
function documentoCierre(c) {
  return h('div', { class: 'doc-cierre' },
    h('h2', {}, `${estado.hotel} · Cierre de caja #${c.id}`),
    h('table', { class: 'datos' }, h('tbody', {},
      h('tr', {}, h('th', {}, 'Recepcionista'), h('td', {}, c.usuario)),
      h('tr', {}, h('th', {}, 'Fecha del cierre'), h('td', {}, fechaHora(c.fecha))),
      h('tr', {}, h('th', {}, 'Periodo'), h('td', {}, c.desde ? `${fechaHora(c.desde)} a ${fechaHora(c.hasta)}` : '—')),
      h('tr', {}, h('th', {}, 'Cantidad de pagos'), h('td', {}, c.cantidad_pagos)))),
    tablaTotales(c.totales, c.total),
    h('table', { class: 'datos', style: { marginTop: '1rem' } }, h('tbody', {},
      h('tr', {}, h('th', {}, 'Efectivo esperado'), h('td', {}, soles(c.efectivo_esperado))),
      h('tr', {}, h('th', {}, 'Efectivo contado'), h('td', {}, soles(c.efectivo_contado))),
      h('tr', {}, h('th', {}, 'Diferencia'), h('td', {}, h('strong', { class: c.diferencia ? 'texto-peligro' : '' },
        c.diferencia ? `${c.diferencia > 0 ? 'Sobra' : 'Falta'} ${soles(Math.abs(c.diferencia))}` : 'Sin diferencia'))),
      c.observacion ? h('tr', {}, h('th', {}, 'Observación'), h('td', {}, c.observacion)) : null)),
    c.cambios_posteriores ? h('div', { class: 'aviso-linea' }, 'Atención: algún pago de este cierre fue corregido o anulado después del cierre (ver bitácora). Los totales de arriba son los del momento del cierre.') : null,
    c.pagos ? [h('h3', {}, 'Detalle de pagos'), tablaPagos(c.pagos)] : null,
    h('div', { class: 'firmas' },
      h('div', {}, '______________________', h('br'), 'Recepcionista'),
      h('div', {}, '______________________', h('br'), 'Administrador')),
  );
}

export async function abrirCierre(id) {
  const c = await api('GET', `/api/caja/cierres/${id}`);
  await ventana({
    titulo: `Cierre de caja #${c.id}`,
    soloCerrar: true,
    contenido: [
      h('div', { class: 'botones', style: { justifyContent: 'flex-end' } },
        h('button', { type: 'button', class: 'primario', onclick: () => imprimir(documentoCierre(c)) }, 'Imprimir')),
      documentoCierre(c),
    ],
  });
}

export async function vistaCaja() {
  const raiz = h('div');
  const zonaActual = h('section', { class: 'panel' });
  const zonaAbiertas = h('section', { class: 'panel' });
  const zonaHistorial = h('div');

  // ---------- Mi caja abierta ----------
  async function cargarActual() {
    const c = await api('GET', '/api/caja/actual');
    if (!c.pagos.length) {
      llenar(zonaActual, h('h2', {}, 'Mi caja'), h('p', { class: 'texto-suave' }, 'No tiene pagos pendientes de cierre.'));
      return;
    }
    const contado = h('input', { type: 'number', min: 0, step: '0.01', required: true, placeholder: '0.00' });
    const observacion = h('textarea', { maxlength: 500, placeholder: 'Obligatoria si hay diferencia' });
    const difer = h('div', { class: 'saldo' });
    const calcular = () => {
      const v = aCentimos(contado.value);
      if (contado.value === '' || !Number.isFinite(v)) { llenar(difer); return; }
      const d = v - c.efectivo_esperado;
      difer.className = `saldo ${d === 0 ? 'cero' : 'devolver'}`;
      llenar(difer, d === 0 ? 'Cuadra: sin diferencia' : `${d > 0 ? 'Sobra' : 'Falta'} ${soles(Math.abs(d))}`);
    };
    contado.addEventListener('input', calcular);
    const antiguo = c.desde && c.desde.slice(0, 10) < hoyLima();

    llenar(zonaActual,
      h('h2', {}, 'Mi caja (pagos que aún no cerré)'),
      h('p', { class: 'texto-suave' }, `${c.cantidad} pago(s) · desde ${fechaHora(c.desde)} hasta ${fechaHora(c.hasta)}`),
      antiguo ? h('div', { class: 'aviso-linea' }, `Tiene pagos sin cerrar desde el ${fecha(c.desde)}. Recuerde hacer su cierre de caja cada día.`) : null,
      tablaTotales(c.porMetodo, c.total),
      h('details', { class: 'historial' }, h('summary', {}, `Ver los ${c.pagos.length} pagos`), tablaPagos(c.pagos)),
      h('div', { class: 'cierre-form' },
        h('h3', {}, 'Cerrar caja'),
        h('p', {}, 'Cuente el efectivo que tiene y escríbalo. Efectivo esperado: ', h('strong', {}, soles(c.efectivo_esperado))),
        h('div', { class: 'fila' }, campo('Efectivo contado (S/)', contado), h('div', {}, difer)),
        campo('Observación', observacion),
        h('button', { type: 'button', class: 'primario grande', onclick: async () => {
          if (contado.value === '') { aviso('Escriba el efectivo contado.', 'error'); contado.focus(); return; }
          const ok = await confirmar(`¿Cerrar su caja con ${c.cantidad} pago(s) por un total de ${soles(c.total)}? Después no podrá modificarse.`, { titulo: 'Cerrar caja', textoSi: 'Sí, cerrar caja' });
          if (!ok) return;
          try {
            const r = await api('POST', '/api/caja/cerrar', { efectivo_contado: contado.value, observacion: observacion.value, cantidad_vista: c.pagos.length });
            aviso('Caja cerrada.');
            await Promise.all([cargarActual(), cargarHistorial(), esAdmin() ? cargarAbiertas() : null]);
            abrirCierre(r.id);
          } catch (e) {
            aviso(e.message, 'error');
            if (e.estado === 409) cargarActual();
          }
        } }, 'Cerrar caja')),
    );
  }

  // ---------- Admin: cajas abiertas de todos ----------
  async function cargarAbiertas() {
    const lista = await api('GET', '/api/caja/abiertas');
    llenar(zonaAbiertas,
      h('h2', {}, 'Cajas sin cerrar (todos los usuarios)'),
      lista.length ? h('div', { class: 'tabla-cont' }, h('table', {},
        h('thead', {}, h('tr', {},
          h('th', {}, 'Usuario'), h('th', {}, 'Desde'), h('th', { class: 'num' }, 'Pagos'),
          ...Object.values(METODOS).map((m) => h('th', { class: 'num' }, m)), h('th', { class: 'num' }, 'Total'))),
        h('tbody', {}, lista.map((u) => h('tr', {},
          h('td', {}, h('strong', {}, u.nombre)), h('td', {}, fechaHora(u.desde)), h('td', { class: 'num' }, u.cantidad),
          ...Object.keys(METODOS).map((m) => h('td', { class: 'num' }, soles(u.porMetodo[m].neto))),
          h('td', { class: 'num' }, h('strong', {}, soles(u.total)))))))) : h('p', { class: 'texto-suave' }, 'Todas las cajas están cerradas.'));
  }

  // ---------- Historial de cierres ----------
  const desde = h('input', { type: 'date', value: hoyLima(-30) });
  const hasta = h('input', { type: 'date', value: hoyLima() });
  const usuario = h('select', {}, h('option', { value: '' }, 'Todos'));
  const resultado = h('div');

  async function cargarHistorial() {
    const q = new URLSearchParams({ desde: desde.value, hasta: hasta.value });
    if (usuario.value) q.set('usuario_id', usuario.value);
    const lista = await api('GET', `/api/caja/cierres?${q}`);
    llenar(resultado, lista.length ? h('div', { class: 'tabla-cont' }, h('table', {},
      h('thead', {}, h('tr', {},
        h('th', {}, 'N.º'), h('th', {}, 'Fecha'), h('th', {}, 'Recepcionista'), h('th', { class: 'num' }, 'Pagos'),
        h('th', { class: 'num' }, 'Total'), h('th', { class: 'num' }, 'Efectivo esperado'), h('th', { class: 'num' }, 'Contado'), h('th', { class: 'num' }, 'Diferencia'))),
      h('tbody', {}, lista.map((c) => h('tr', { class: 'clic', onclick: () => abrirCierre(c.id) },
        h('td', {}, `#${c.id}`), h('td', {}, fechaHora(c.fecha)), h('td', {}, c.usuario), h('td', { class: 'num' }, c.cantidad_pagos),
        h('td', { class: 'num' }, soles(c.total)), h('td', { class: 'num' }, soles(c.efectivo_esperado)), h('td', { class: 'num' }, soles(c.efectivo_contado)),
        h('td', { class: `num ${c.diferencia ? 'texto-peligro' : ''}` }, c.diferencia ? soles(c.diferencia) : '—'))))))
      : h('p', { class: 'texto-suave' }, 'No hay cierres en ese periodo.'));
  }

  if (esAdmin()) {
    const usuarios = await api('GET', '/api/usuarios');
    usuario.append(...usuarios.map((u) => h('option', { value: u.id }, u.nombre)));
  }

  llenar(raiz,
    h('div', { class: 'encabezado' }, h('h1', {}, 'Caja')),
    zonaActual,
    esAdmin() ? zonaAbiertas : null,
    h('section', { class: 'panel' },
      h('h2', {}, esAdmin() ? 'Historial de cierres' : 'Mis cierres anteriores'),
      h('form', { class: 'filtros', onsubmit: (e) => { e.preventDefault(); cargarHistorial(); } },
        campo('Desde', desde), campo('Hasta', hasta), esAdmin() ? campo('Recepcionista', usuario) : null,
        h('button', { type: 'submit', class: 'primario' }, 'Buscar')),
      resultado),
  );
  await Promise.all([cargarActual(), cargarHistorial(), esAdmin() ? cargarAbiertas() : null]);
  return raiz;
}
