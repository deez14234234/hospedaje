// Ficha de una estadía: datos, check-out, extender, cambiar de habitación, anular e historial.
import {
  h, api, aviso, ventana, campo, soles, fecha, fechaHora, fechaLarga, sumarDias, diasEntre,
  selectMetodo, aCentimos, confirmar, METODOS, llenar,
} from '../util.js';
import { estado, esAdmin } from '../estado.js';
import { solicitarMantenimiento } from './tablero.js';
import { mostrarTicket } from '../componentes/ticket.js';
import { abrirConsumos } from '../componentes/pos.js';
import { TIPOS_DOC } from '../componentes/huesped.js';

const TIPOS_MOV = {
  checkin: 'Check-in', extension: 'Extensión', cambio_habitacion: 'Cambio de habitación',
  checkout: 'Check-out', ajuste: 'Ajuste de monto', anulacion: 'Anulación',
};
const CONCEPTOS = { adelanto: 'Adelanto', pago: 'Pago', devolucion: 'Devolución', consumo: 'Consumo' };

const fila = (etq, valor) => h('tr', {}, h('th', {}, etq), h('td', {}, valor));

/** Abre la ficha de la estadía. alCambiar() se llama si algo cambió (para refrescar el tablero). */
export async function abrirEstadia(id, alCambiar = () => {}) {
  let e;
  try {
    e = await api('GET', `/api/estadias/${id}`);
  } catch (err) {
    aviso(err.message, 'error');
    return;
  }
  const activa = e.estado === 'activa';
  const hecho = (cerrar) => { cerrar(true); alCambiar(); };
  // Después de un pago o corrección, se vuelve a abrir la ficha con los datos actualizados
  const reabrir = (cerrar) => { cerrar(true); alCambiar(); abrirEstadia(id, alCambiar); };

  await ventana({
    titulo: `Habitación ${e.habitacion} · ${e.huesped}`,
    soloCerrar: true,
    contenido: (cerrar) => [
      h('p', {},
        activa ? h('span', { class: 'chip ocupada' }, 'Alojado')
          : h('span', { class: `chip ${e.estado === 'anulada' ? 'mantenimiento' : 'disponible'}` }, e.estado === 'anulada' ? 'Anulada' : 'Check-out hecho')),
      h('table', { class: 'datos' }, h('tbody', {},
        fila('Titular', h('strong', {}, e.huesped)),
        fila('Documento', `${TIPOS_DOC[e.tipo_doc]} ${e.num_doc}`),
        e.nacionalidad ? fila('Nacionalidad', e.nacionalidad) : null,
        e.telefono ? fila('Teléfono', e.telefono) : null,
        e.procedencia ? fila('Procedencia', e.procedencia) : null,
        e.acompanantes.length ? fila('Acompañantes', h('div', {}, e.acompanantes.map((a) => h('div', {}, `${a.nombre} (${a.tipo_doc} ${a.num_doc})`)))) : null,
        fila('Personas', e.personas),
        fila('Entrada', `${fechaHora(e.entrada)} (registró: ${e.usuario_entrada_nombre})`),
        activa
          ? fila('Salida prevista', h('strong', {}, `${fechaLarga(e.salida_prevista)} · ${e.noches_previstas} noche(s)`))
          : fila('Salida', `${fechaHora(e.salida)}${e.usuario_salida_nombre ? ` (${e.usuario_salida_nombre})` : ''}`),
        fila('Tarifa por noche', soles(e.tarifa_actual)),
        e.total_consumos ? fila('Consumos cargados', soles(e.total_consumos)) : null,
        fila('Pagado hasta ahora', soles(e.pagado)),
        activa ? fila('Estimado al salir', `${soles(e.estimado)} · saldo ${soles(e.saldo_estimado)}`) : null,
        !activa && e.total !== null ? fila('Total cobrado', `${soles(e.total)} (${e.noches} noche(s))${e.ajuste ? ` · ajuste ${soles(e.ajuste)}: ${e.motivo_ajuste}` : ''}`) : null,
        e.motivo_anulacion ? fila('Motivo de anulación', e.motivo_anulacion) : null,
        e.notas ? fila('Notas', e.notas) : null)),

      activa ? h('div', { class: 'acciones-hab' },
        h('button', { type: 'button', class: 'primario grande', onclick: async () => { if (await checkout(e)) hecho(cerrar); } }, 'Check-out (salida)'),
        h('div', { class: 'botones dos' },
          h('button', { type: 'button', class: 'exito grande', onclick: async () => { if (await registrarPago(e)) reabrir(cerrar); } }, 'Registrar pago'),
          h('button', { type: 'button', class: 'grande', onclick: async () => {
            if (await abrirConsumos({ id: e.id, habitacion: e.habitacion, huesped: e.huesped })) reabrir(cerrar);
          } }, '🛒 Agregar consumo')),
        h('div', { class: 'botones dos' },
          h('button', { type: 'button', class: 'grande', onclick: async () => { if (await extender(e)) hecho(cerrar); } }, 'Extender estadía'),
          h('button', { type: 'button', class: 'grande', onclick: async () => { if (await cambiarHabitacion(e)) hecho(cerrar); } }, 'Cambiar de habitación')),
        h('button', { type: 'button', onclick: () => solicitarMantenimiento({ id: e.habitacion_id, numero: e.habitacion }) }, '🔧 Reportar un problema (solicitar mantenimiento)'),
        esAdmin() ? h('button', { type: 'button', class: 'peligro', onclick: async () => { if (await anular(e)) hecho(cerrar); } }, 'Anular check-in (registro equivocado)') : null,
      ) : null,

      e.ventas && e.ventas.length ? h('div', { class: 'consumos-estadia' },
        h('h3', {}, 'Consumos'),
        e.ventas.map((v) => h('div', { class: `consumo ${v.anulada ? 'anulado' : ''}` },
          h('div', { class: 'consumo-texto' },
            h('strong', {}, v.items.map((i) => `${i.cantidad} × ${i.nombre}`).join(', ')),
            h('div', { class: 'texto-suave' },
              `${fechaHora(v.fecha)} · ${v.usuario} · ${v.modo === 'habitacion' ? 'cargado a la habitación' : 'cobrado al momento'}`,
              v.anulada ? ` · QUITADO: ${v.motivo_anulacion}` : '')),
          h('div', { class: 'consumo-monto' }, soles(v.total)),
          !v.anulada && ((activa && v.modo === 'habitacion') || esAdmin())
            ? h('button', { type: 'button', class: 'chico', onclick: async () => { if (await quitarConsumo(v)) reabrir(cerrar); } }, 'Quitar')
            : null))) : null,

      e.tickets && e.tickets.length ? h('div', { class: 'tickets-estadia' },
        h('h3', {}, 'Tickets'),
        h('div', { class: 'botones' }, e.tickets.map((t) => h('button', {
          type: 'button', class: `chico ${t.anulado ? 'tachado' : ''}`,
          onclick: () => mostrarTicket(t.numero, { alCambiar: () => reabrir(cerrar) }),
        }, `🧾 T-${String(t.numero).padStart(6, '0')} · ${t.tipo === 'checkin' ? 'Ingreso' : 'Salida'}${t.anulado ? ' (ANULADO)' : ''}`)))) : null,

      h('details', { class: 'historial' },
        h('summary', {}, `Pagos (${e.pagos.length}) e historial (${e.movimientos.length})`),
        e.pagos.length ? h('table', {},
          h('thead', {}, h('tr', {}, h('th', {}, 'Fecha'), h('th', {}, 'Concepto'), h('th', {}, 'Método'), h('th', { class: 'num' }, 'Monto'), h('th', {}, 'Usuario'), esAdmin() ? h('th', {}, '') : null)),
          h('tbody', {}, e.pagos.map((p) => h('tr', { class: p.anulado ? 'inactivo' : '' },
            h('td', {}, fechaHora(p.fecha)),
            h('td', {}, CONCEPTOS[p.concepto], p.anulado ? h('div', {}, h('span', { class: 'etiqueta gris' }, 'Anulado'), h('div', { class: 'texto-suave' }, p.motivo_anulacion)) : null),
            h('td', {}, METODOS[p.metodo], p.referencia ? h('div', { class: 'texto-suave' }, `Op. ${p.referencia}`) : null),
            h('td', { class: 'num' }, soles(p.monto)),
            h('td', {}, p.usuario),
            esAdmin() ? h('td', {}, p.anulado ? null : h('div', { class: 'botones' },
              h('button', { type: 'button', class: 'chico', onclick: async () => { if (await corregirPago(p)) reabrir(cerrar); } }, 'Corregir'),
              activa ? h('button', { type: 'button', class: 'chico', onclick: async () => { if (await anularPago(p)) reabrir(cerrar); } }, 'Anular') : null)) : null)))) : h('p', { class: 'texto-suave' }, 'Sin pagos.'),
        h('table', {},
          h('thead', {}, h('tr', {}, h('th', {}, 'Fecha'), h('th', {}, 'Qué pasó'), h('th', {}, 'Usuario'))),
          h('tbody', {}, e.movimientos.map((m) => h('tr', {},
            h('td', {}, fechaHora(m.fecha)),
            h('td', {}, h('strong', {}, TIPOS_MOV[m.tipo] || m.tipo), h('div', {}, m.detalle), m.motivo ? h('div', { class: 'texto-suave' }, `Motivo: ${m.motivo}`) : null),
            h('td', {}, m.usuario || '')))))),
    ],
  });
}

// ---------------- Quitar un consumo ----------------
async function quitarConsumo(v) {
  const motivo = await confirmar(
    `Se quitará: ${v.items.map((i) => `${i.cantidad} × ${i.nombre}`).join(', ')} (${soles(v.total)}). Los productos vuelven al stock.`,
    { titulo: 'Quitar consumo', textoSi: 'Quitar', peligro: true, pedirMotivo: true });
  if (!motivo) return false;
  try {
    await api('POST', `/api/ventas/${v.id}/anular`, { motivo });
    aviso('Consumo quitado.');
    return true;
  } catch (err) { aviso(err.message, 'error'); return false; }
}

// ---------------- Pago parcial ----------------
async function registrarPago(e) {
  const sugerido = Math.max(0, e.saldo_estimado);
  const monto = h('input', { type: 'number', min: '0.01', step: '0.01', required: true, value: sugerido ? (sugerido / 100).toFixed(2) : '' });
  const metodo = selectMetodo('efectivo');
  const ref = h('input', { maxlength: 60, placeholder: 'Opcional' });
  return ventana({
    titulo: `Registrar pago · Habitación ${e.habitacion} · ${e.huesped}`,
    textoGuardar: 'Registrar pago',
    claseGuardar: 'exito',
    contenido: [
      h('table', { class: 'datos' }, h('tbody', {},
        fila('Pagado hasta ahora', soles(e.pagado)),
        fila(`Estimado (${e.noches_previstas} noche(s) hasta el ${fecha(e.salida_prevista)})`, soles(e.estimado)),
        fila('Saldo estimado', h('strong', {}, soles(e.saldo_estimado))))),
      h('div', { class: 'fila-dinero', style: { marginTop: '1rem' } },
        campo('Monto (S/)', monto), campo('Método de pago', metodo), campo('N.º de operación', ref)),
    ],
    alGuardar: async () => {
      if (!(aCentimos(monto.value) > 0)) throw new Error('Escriba un monto mayor a cero.');
      await api('POST', `/api/estadias/${e.id}/pagos`, { monto: monto.value, metodo: metodo.value, referencia: ref.value });
      aviso(`Pago de ${soles(aCentimos(monto.value))} registrado.`);
    },
  });
}

// ---------------- Corregir / anular pago (admin) ----------------
async function corregirPago(p) {
  const metodo = selectMetodo(p.metodo);
  const ref = h('input', { maxlength: 60, value: p.referencia || '' });
  const motivo = h('textarea', { maxlength: 300, required: true });
  return ventana({
    titulo: `Corregir pago de ${soles(Math.abs(p.monto))} (${fechaHora(p.fecha)})`,
    textoGuardar: 'Guardar corrección',
    contenido: [
      p.cierre_id ? h('div', { class: 'aviso-linea' }, `Este pago ya está en el cierre de caja #${p.cierre_id}. El cierre mostrará que hubo un cambio posterior.`) : null,
      h('div', { class: 'fila' }, campo('Método de pago', metodo), campo('N.º de operación', ref)),
      campo('Motivo (obligatorio)', motivo),
    ],
    alGuardar: async () => {
      if (!motivo.value.trim()) throw new Error('Escriba el motivo.');
      await api('POST', `/api/pagos/${p.id}/corregir`, { metodo: metodo.value, referencia: ref.value, motivo: motivo.value });
      aviso('Pago corregido.');
    },
  });
}

async function anularPago(p) {
  const motivo = await confirmar(
    `Se anulará el pago de ${soles(Math.abs(p.monto))} (${METODOS[p.metodo]}, ${fechaHora(p.fecha)}). Ya no contará en la caja ni en el saldo del huésped.`
    + (p.cierre_id ? ` Este pago ya está en el cierre de caja #${p.cierre_id}.` : ''),
    { titulo: 'Anular pago', textoSi: 'Anular pago', peligro: true, pedirMotivo: true });
  if (!motivo) return false;
  try {
    await api('POST', `/api/pagos/${p.id}/anular`, { motivo });
    aviso('Pago anulado.');
    return true;
  } catch (err) { aviso(err.message, 'error'); return false; }
}

// ---------------- Check-out ----------------
async function checkout(e) {
  let liq;
  try {
    liq = await api('GET', `/api/estadias/${e.id}/liquidacion`);
  } catch (err) { aviso(err.message, 'error'); return false; }

  const zona = h('div');
  const ajustar = h('input', { type: 'checkbox', onchange: () => dibujar() });
  const totalFinal = h('input', { type: 'number', min: 0, step: '0.01', oninput: () => dibujarPagos() });
  const motivo = h('textarea', { maxlength: 300, placeholder: 'Ejemplo: consumo de frigobar no registrado' });
  // Bajar el total (descuento) necesita la autorización del admin en esta misma pantalla
  const authUsuario = h('input', { autocomplete: 'off', placeholder: 'Usuario' });
  const authClave = h('input', { type: 'password', autocomplete: 'new-password', placeholder: 'Contraseña' });
  const zonaAutorizacion = h('div', { class: 'autorizacion', hidden: true },
    h('div', { class: 'autorizacion-titulo' }, '🔒 Bajar el total necesita la autorización del administrador'),
    h('p', { class: 'texto-suave' }, 'El administrador debe escribir su usuario y contraseña aquí. Quedará registrado quién autorizó.'),
    h('div', { class: 'fila' }, campo('Usuario del administrador', authUsuario), campo('Contraseña del administrador', authClave)));
  const zonaAjuste = h('div', { class: 'ajuste' },
    h('div', { class: 'fila-dinero' }, campo('Total a cobrar (S/)', totalFinal)),
    campo('Motivo del ajuste (obligatorio)', motivo),
    zonaAutorizacion);
  const zonaPagos = h('div');
  let filasPago = [];

  const totalACobrar = () => (ajustar.checked ? aCentimos(totalFinal.value) : liq.total);
  const necesitaAutorizacion = () => {
    const t = totalACobrar();
    return !esAdmin() && ajustar.checked && Number.isFinite(t) && t < liq.total;
  };

  function nuevaFila(monto, metodo = 'efectivo') {
    const m = h('input', { type: 'number', min: 0, step: '0.01', value: (monto / 100).toFixed(2) });
    const met = selectMetodo(metodo);
    const ref = h('input', { maxlength: 60, placeholder: 'Opcional' });
    return { m, met, ref };
  }

  function dibujarPagos() {
    zonaAutorizacion.hidden = !necesitaAutorizacion();
    const total = totalACobrar();
    if (!Number.isFinite(total) || total < 0) {
      llenar(zonaPagos, h('p', { class: 'error-form' }, 'Escriba un total válido.'));
      return;
    }
    const pendiente = total - liq.pagado;
    if (pendiente === 0) {
      filasPago = [];
      llenar(zonaPagos, h('div', { class: 'saldo cero' }, 'No hay saldo pendiente.'));
      return;
    }
    const devolver = pendiente < 0;
    if (!filasPago.length || filasPago.devolver !== devolver) {
      filasPago = [nuevaFila(Math.abs(pendiente))];
      filasPago.devolver = devolver;
    } else if (filasPago.length === 1) {
      filasPago[0].m.value = (Math.abs(pendiente) / 100).toFixed(2);
    }
    llenar(zonaPagos, 
      h('div', { class: `saldo ${devolver ? 'devolver' : ''}` },
        devolver ? `Devolver al huésped: ${soles(-pendiente)}` : `Cobrar: ${soles(pendiente)}`),
      ...filasPago.map((f, i) => h('div', { class: 'fila-pago' },
        campo(i === 0 ? 'Método' : `Método ${i + 1}`, f.met),
        campo('Monto (S/)', f.m),
        devolver ? null : campo('N.º operación', f.ref),
        filasPago.length > 1 ? h('button', { type: 'button', class: 'chico', onclick: () => { filasPago.splice(i, 1); dibujarPagos(); } }, 'Quitar') : null)),
      devolver ? null : h('button', { type: 'button', class: 'chico', onclick: () => {
        const suma = filasPago.reduce((s, f) => s + (aCentimos(f.m.value) || 0), 0);
        const nueva = nuevaFila(Math.max(0, pendiente - suma), 'yape');
        nueva.devolver = devolver;
        filasPago.push(nueva);
        filasPago.devolver = devolver;
        dibujarPagos();
      } }, '+ Pagar una parte con otro método'),
    );
  }

  function dibujar() {
    const avisos = [];
    if (liq.nocheExtraPorHora) avisos.push(`La salida es después de las ${liq.horaLimite}: se cobra también la noche de hoy.`);
    if (liq.minimoAplicado) avisos.push('Se cobra el mínimo de 1 noche.');
    if (liq.salida.slice(0, 10) < liq.salida_prevista) avisos.push(`Sale antes de lo previsto (${fecha(liq.salida_prevista)}).`);
    if (liq.salida.slice(0, 10) > liq.salida_prevista) avisos.push(`Se quedó más de lo previsto (${fecha(liq.salida_prevista)}).`);

    llenar(zona, 
      h('p', { class: 'texto-suave' }, `Hora de salida: ${fechaHora(liq.salida)}`),
      avisos.map((a) => h('div', { class: 'aviso-linea' }, a)),
      h('table', { class: 'desglose' }, h('tbody', {},
        liq.detalle.map((d) => h('tr', {},
          h('td', {}, `Hab. ${d.habitacion}: ${d.noches} noche(s) × ${soles(d.tarifa)}`,
            h('div', { class: 'texto-suave' }, d.noches === 1 ? `noche del ${fecha(d.desde)}` : `noches del ${fecha(d.desde)} al ${fecha(d.hasta)}`)),
          h('td', { class: 'num' }, soles(d.subtotal)))),
        (liq.consumos || []).map((c) => h('tr', {},
          h('td', {}, `🛒 ${c.cantidad} × ${c.nombre}`, h('div', { class: 'texto-suave' }, `${soles(c.precio)} c/u`)),
          h('td', { class: 'num' }, soles(c.subtotal)))),
        h('tr', { class: 'total' }, h('td', {}, `Total (${liq.noches} noche(s)${liq.total_consumos ? ' + consumos' : ''})`), h('td', { class: 'num' }, soles(liq.total))),
        h('tr', {}, h('td', {}, '− Adelantos y pagos'), h('td', { class: 'num' }, soles(liq.pagado))),
        h('tr', { class: 'total' }, h('td', {}, 'Saldo'), h('td', { class: 'num' }, soles(liq.saldo))))),
      h('label', { class: 'check' }, ajustar, 'Ajustar el monto (descuento o recargo)'),
      ajustar.checked ? zonaAjuste : null,
      zonaPagos,
    );
    if (ajustar.checked && !totalFinal.value) totalFinal.value = (liq.total / 100).toFixed(2);
    dibujarPagos();
  }

  dibujar();

  return ventana({
    titulo: `Check-out · Habitación ${e.habitacion} · ${e.huesped}`,
    textoGuardar: 'Confirmar check-out',
    contenido: zona,
    alGuardar: async () => {
      const total = totalACobrar();
      if (!Number.isFinite(total) || total < 0) throw new Error('Escriba un total válido.');
      if (ajustar.checked && total !== liq.total && !motivo.value.trim()) throw new Error('Escriba el motivo del ajuste.');
      if (necesitaAutorizacion() && (!authUsuario.value.trim() || !authClave.value)) {
        authUsuario.focus();
        throw new Error('Falta la autorización del administrador (usuario y contraseña).');
      }
      const cuerpo = {
        total_visto: liq.total,
        total: ajustar.checked ? (total / 100).toFixed(2) : null,
        motivo_ajuste: motivo.value,
        pagos: filasPago.map((f) => ({ metodo: f.met.value, monto: f.m.value, referencia: f.ref.value })),
        autorizacion: necesitaAutorizacion() ? { usuario: authUsuario.value.trim(), clave: authClave.value } : undefined,
      };
      let resultado;
      try {
        resultado = await api('POST', `/api/estadias/${e.id}/checkout`, cuerpo);
      } catch (err) {
        if (err.datos && err.datos.requiereAutorizacion) { authClave.value = ''; zonaAutorizacion.hidden = false; }
        if (err.estado === 409 && err.datos && err.datos.liquidacion) {
          liq = err.datos.liquidacion;
          filasPago = [];
          dibujar();
        }
        throw err;
      }
      aviso(`Check-out hecho. La habitación ${e.habitacion} pasó a limpieza.`);
      if (resultado && resultado.ticket) setTimeout(() => mostrarTicket(resultado.ticket, { imprimirYa: estado.ticket?.auto !== false }), 50);
      return true;
    },
  });
}

// ---------------- Extender ----------------
async function extender(e) {
  const nueva = h('input', { type: 'date', min: sumarDias(e.salida_prevista, 1), value: sumarDias(e.salida_prevista, 1), required: true });
  const info = h('p', { class: 'resumen-texto' });
  const motivo = h('input', { maxlength: 300, placeholder: 'Opcional' });
  const calcular = () => {
    if (!nueva.value) return;
    const n = Math.max(1, diasEntre(e.noche_inicio, nueva.value));
    const extra = diasEntre(e.salida_prevista, nueva.value);
    llenar(info, `${extra > 0 ? `+${extra} noche(s)` : ''} · Total previsto: ${n} noche(s) · nueva salida ${fechaLarga(nueva.value)}`);
  };
  nueva.addEventListener('change', calcular);
  calcular();
  return ventana({
    titulo: `Extender estadía · Habitación ${e.habitacion}`,
    textoGuardar: 'Extender',
    contenido: [
      h('p', {}, `Salida actual: ${fechaLarga(e.salida_prevista)}`),
      campo('Nueva fecha de salida', nueva), info, campo('Motivo', motivo)],
    alGuardar: async () => {
      await api('POST', `/api/estadias/${e.id}/extender`, { salida_prevista: nueva.value, motivo: motivo.value });
      aviso(`Estadía extendida hasta el ${fecha(nueva.value)}.`);
    },
  });
}

// ---------------- Cambiar de habitación ----------------
async function cambiarHabitacion(e) {
  const libres = (await api('GET', '/api/habitaciones')).filter((x) => x.activa && x.estado === 'disponible' && x.capacidad >= e.personas);
  if (!libres.length) { aviso(`No hay habitaciones disponibles para ${e.personas} persona(s).`, 'error'); return false; }
  let elegida = null;
  const grid = h('div', { class: 'cuadricula elegir' });
  const opcionTarifa = h('div');
  const motivo = h('input', { maxlength: 300, placeholder: 'Ejemplo: no funciona la ducha' });
  // Por defecto se cobra la tarifa de la nueva habitación. Solo el admin puede mantener la anterior.
  const nuevaTarifa = h('input', { type: 'radio', name: 'tarifa', value: 'nueva', checked: true });
  const mantener = h('input', { type: 'radio', name: 'tarifa', value: 'mantener' });

  function dibujar() {
    llenar(grid, ...libres.map((x) => h('button', {
      type: 'button',
      class: `hab disponible ${elegida === x ? 'elegida' : ''}`,
      onclick: () => { elegida = x; dibujar(); },
    }, h('span', { class: 'hab-num' }, x.numero), h('span', { class: 'hab-tipo' }, `${x.tipo} · ${x.capacidad} pers.`), h('span', { class: 'hab-estado' }, soles(x.precio)))));
    if (elegida && elegida.precio !== e.tarifa_actual) {
      llenar(opcionTarifa, esAdmin()
        ? [h('p', {}, h('strong', {}, 'La nueva habitación tiene otro precio. ¿Qué tarifa se cobra desde ahora?')),
          h('label', { class: 'check' }, nuevaTarifa, `Tarifa de la habitación ${elegida.numero} (${soles(elegida.precio)})`),
          h('label', { class: 'check' }, mantener, `Mantener la tarifa actual (${soles(e.tarifa_actual)})`)]
        : h('div', { class: 'aviso-linea' }, `Desde esta noche se cobrará la tarifa de la habitación ${elegida.numero}: ${soles(elegida.precio)} por noche (antes ${soles(e.tarifa_actual)}).`));
    } else llenar(opcionTarifa);
  }
  dibujar();

  return ventana({
    titulo: `Cambiar de habitación · ${e.huesped} (ahora en la ${e.habitacion})`,
    textoGuardar: 'Cambiar habitación',
    contenido: [grid, opcionTarifa, campo('Motivo', motivo),
      h('p', { class: 'texto-suave' }, `La habitación ${e.habitacion} pasará a "En limpieza".`)],
    alGuardar: async () => {
      if (!elegida) throw new Error('Elija la nueva habitación.');
      await api('POST', `/api/estadias/${e.id}/cambiar-habitacion`, {
        habitacion_id: elegida.id, tarifa: esAdmin() && mantener.checked ? 'mantener' : 'nueva', motivo: motivo.value,
      });
      aviso(`Cambio hecho: ahora en la habitación ${elegida.numero}.`);
    },
  });
}

// ---------------- Anular (admin) ----------------
async function anular(e) {
  const motivo = await confirmar(
    `Se anulará el check-in de ${e.huesped} en la habitación ${e.habitacion}${e.pagado ? ` y sus pagos (${soles(e.pagado)})` : ''}. La habitación quedará disponible. Use esto solo si el registro fue un error.`,
    { titulo: 'Anular check-in', textoSi: 'Anular', peligro: true, pedirMotivo: true });
  if (!motivo) return false;
  try {
    await api('POST', `/api/estadias/${e.id}/anular`, { motivo });
    aviso('Check-in anulado.');
    return true;
  } catch (err) { aviso(err.message, 'error'); return false; }
}
