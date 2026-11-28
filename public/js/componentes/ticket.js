// Ticket numerado: vista previa e impresión (ticketera de 80 mm o A4), sin internet.
import { h, api, aviso, ventana, soles, fecha, fechaHora, confirmar } from '../util.js';
import { estado, esAdmin } from '../estado.js';

const fila = (etq, valor, clase = '') => h('div', { class: `tk-fila ${clase}` }, h('span', {}, etq), h('span', {}, valor));
const linea = () => h('div', { class: 'tk-linea' });

/** Arma el ticket (DOM) a partir de los datos guardados en el servidor. */
export function renderTicket(t, { copia = false, formato = estado.ticket?.formato || '80mm' } = {}) {
  const esCheckin = t.tipo === 'checkin';
  return h('div', { class: `ticket ${formato === 'a4' ? 'a4' : 'mm80'}` },
    t.anulado ? h('div', { class: 'tk-anulado' }, 'ANULADO') : null,
    copia ? h('div', { class: 'tk-copia' }, '*** COPIA ***') : null,
    h('div', { class: 'tk-hotel' }, t.hotel),
    (t.encabezado || []).map((l) => h('div', { class: 'tk-centro' }, l)),
    linea(),
    h('div', { class: 'tk-titulo' }, esCheckin ? 'TICKET DE INGRESO' : 'TICKET DE SALIDA'),
    h('div', { class: 'tk-numero' }, t.numero_texto),
    h('div', { class: 'tk-centro' }, fechaHora(t.fecha)),
    linea(),
    fila('Habitación', `${t.habitacion}${t.tipo_habitacion ? ` (${t.tipo_habitacion})` : ''}`),
    fila('Huésped', t.huesped),
    fila('Documento', t.documento),
    fila('Personas', t.personas),
    linea(),
    esCheckin ? [
      fila('Entrada', fechaHora(t.entrada)),
      fila('Salida prevista', fecha(t.salida_prevista)),
      fila('Noches previstas', t.noches_previstas),
      fila('Tarifa por noche', soles(t.tarifa)),
      fila('Estimado', soles(t.estimado), 'tk-negrita'),
      t.adelanto ? fila(`Adelanto (${t.adelanto.metodo})`, soles(t.adelanto.monto), 'tk-negrita') : fila('Adelanto', soles(0)),
      t.adelanto ? fila('Saldo estimado', soles(t.estimado - t.adelanto.monto)) : null,
    ] : [
      fila('Entrada', fechaHora(t.entrada)),
      fila('Salida', fechaHora(t.salida)),
      linea(),
      (t.detalle || []).map((d) => fila(`Hab. ${d.habitacion} · ${d.noches} × ${soles(d.tarifa)}`, soles(d.subtotal))),
      (t.consumos || []).map((c) => fila(`${c.cantidad} × ${c.nombre}`, soles(c.subtotal))),
      (t.danos || []).map((d) => fila(`Daño: ${d.descripcion}`, soles(d.monto))),
      t.ajuste ? fila(t.ajuste < 0 ? 'Descuento' : 'Recargo', soles(t.ajuste)) : null,
      linea(),
      fila('TOTAL', soles(t.total), 'tk-total'),
      (t.pagos || []).map((p) => fila(`${p.concepto === 'devolucion' ? 'Devolución' : p.concepto === 'adelanto' ? 'Adelanto' : 'Pago'} (${p.metodo})`, soles(p.monto))),
      fila('Pagado', soles(t.pagado), 'tk-negrita'),
    ],
    linea(),
    h('div', { class: 'tk-centro' }, `Atendido por: ${t.atendido_por}`),
    h('div', { class: 'tk-pie' }, t.pie),
    h('div', { class: 'tk-nota' }, 'Comprobante interno. No válido como boleta ni factura.'),
    t.anulado ? h('div', { class: 'tk-centro tk-negrita' }, `ANULADO: ${t.motivo_anulacion || ''}`) : null,
  );
}

/** Imprime el ticket con el tamaño de página adecuado (80 mm o A4). */
export function imprimirTicket(t, opciones = {}) {
  const formato = opciones.formato || estado.ticket?.formato || '80mm';
  document.querySelectorAll('#impresion, #estilo-pagina').forEach((x) => x.remove()); // restos de una impresión anterior
  const pagina = h('style', { id: 'estilo-pagina' },
    formato === 'a4' ? '@page { size: A4; margin: 15mm; }' : '@page { margin: 0; }');
  const zona = h('div', { id: 'impresion' }, renderTicket(t, { ...opciones, formato }));
  document.head.append(pagina);
  document.body.append(zona);
  document.body.classList.add('imprimiendo');
  const limpiar = () => {
    zona.remove(); pagina.remove(); document.body.classList.remove('imprimiendo');
    window.removeEventListener('afterprint', limpiar);
  };
  window.addEventListener('afterprint', limpiar);
  window.print();
  setTimeout(limpiar, 1500);
}

/** Muestra la vista previa del ticket con botones Imprimir / Reimprimir / Anular. */
export async function mostrarTicket(numero, { imprimirYa = false, alCambiar = () => {} } = {}) {
  let t;
  try { t = await api('GET', `/api/tickets/${numero}`); } catch (e) { aviso(e.message, 'error'); return; }
  if (imprimirYa) imprimirTicket(t);
  await ventana({
    titulo: `Ticket ${t.numero_texto}`,
    soloCerrar: true,
    contenido: (cerrar) => [
      h('div', { class: 'tk-vista' }, renderTicket(t)),
      h('div', { class: 'botones', style: { justifyContent: 'center', marginTop: '1rem' } },
        imprimirYa
          ? h('button', { type: 'button', class: 'primario', onclick: () => imprimirTicket(t) }, 'Imprimir otra vez')
          : h('button', { type: 'button', class: 'primario', onclick: async () => {
            const c = await api('POST', `/api/tickets/${numero}/reimprimir`, {});
            imprimirTicket(c, { copia: true });
          } }, 'Reimprimir (COPIA)'),
        esAdmin() && !t.anulado ? h('button', { type: 'button', class: 'peligro', onclick: async () => {
          const motivo = await confirmar(`¿Anular el ticket ${t.numero_texto}? Quedará como ANULADO (no se borra).`, { titulo: 'Anular ticket', textoSi: 'Anular', peligro: true, pedirMotivo: true });
          if (!motivo) return;
          try {
            await api('POST', `/api/tickets/${numero}/anular`, { motivo });
            aviso('Ticket anulado.');
            cerrar(true);
            alCambiar();
          } catch (e) { aviso(e.message, 'error'); }
        } }, 'Anular ticket') : null),
    ],
  });
}
