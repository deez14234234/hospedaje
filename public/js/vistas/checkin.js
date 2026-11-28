// Pantalla de check-in: huésped → personas y noches → habitación → (acompañantes) → (adelanto) → registrar.
import {
  h, api, aviso, campo, soles, fecha, fechaLarga, sumarDias, diasEntre, nocheActual, selectMetodo, aCentimos, llenar,
} from '../util.js';
import { estado } from '../estado.js';
import { formHuesped, buscadorHuesped } from '../componentes/huesped.js';
import { mostrarTicket } from '../componentes/ticket.js';

/** Título de paso con número en círculo. */
function paso(n, texto, nota) {
  return h('h2', { class: 'paso' }, h('span', { class: 'paso-num' }, n), texto, nota ? h('span', { class: 'paso-nota' }, nota) : null);
}

export async function vistaCheckin({ params }) {
  const habitaciones = (await api('GET', '/api/habitaciones')).filter((x) => x.activa);
  const disponibles = habitaciones.filter((x) => x.estado === 'disponible');
  const noche = nocheActual(estado.reglas);

  let habElegida = disponibles.find((x) => String(x.id) === params.get('hab')) || null;
  let personas = 1;
  let noches = 1;

  // ---------- 1. Huésped ----------
  const titular = formHuesped({ titulo: 'Titular' });
  const buscador = buscadorHuesped({
    alElegir: (x) => titular.cargar(x),
    alNoEncontrar: (texto) => {
      // Si parece un documento, lo pone en "Número de documento"; si no, en "Nombre"
      if (/^[A-Za-z0-9-]+$/.test(texto) && /\d/.test(texto)) {
        titular.limpiar(texto.toUpperCase());
        titular.enfocarNombre();
      } else {
        titular.limpiar();
        titular.ponerNombre(texto);
        titular.enfocar();
      }
    },
  });

  // ---------- 2. Personas y noches ----------
  const salida = h('input', { type: 'date', min: sumarDias(noche, 1), value: sumarDias(noche, 1), onchange: () => {
    if (!salida.value) return;
    noches = Math.max(1, diasEntre(noche, salida.value));
    salida.value = sumarDias(noche, noches);
    actualizar();
  } });
  const txtPersonas = h('span', { class: 'contador-valor' });
  const txtNoches = h('span', { class: 'contador-valor' });

  function contador(etiqueta, texto, menos, mas) {
    return h('div', { class: 'contador' },
      h('span', { class: 'contador-etq' }, etiqueta),
      h('div', { class: 'contador-ctrl' },
        h('button', { type: 'button', class: 'grande', onclick: menos, 'aria-label': `Menos ${etiqueta}` }, '−'),
        texto,
        h('button', { type: 'button', class: 'grande', onclick: mas, 'aria-label': `Más ${etiqueta}` }, '+')));
  }

  // ---------- 3. Habitación ----------
  const gridHab = h('div', { class: 'cuadricula elegir' });

  // ---------- 4. Acompañantes ----------
  const acompanantes = [];
  const zonaAcomp = h('div');
  const seccionAcomp = h('section', { class: 'panel' });

  function dibujarAcompanantes() {
    const max = personas - 1;
    while (acompanantes.length > max) acompanantes.pop();
    seccionAcomp.hidden = max < 1;
    llenar(zonaAcomp, ...acompanantes.map((a, i) => h('div', { class: 'acomp' },
      h('div', { class: 'encabezado' },
        h('h3', {}, `Acompañante ${i + 1}`),
        h('button', { type: 'button', class: 'chico', onclick: () => { acompanantes.splice(i, 1); dibujarAcompanantes(); } }, 'Quitar')),
      a.buscador.el,
      a.form.el)));
    if (acompanantes.length < max) {
      zonaAcomp.append(h('button', { type: 'button', onclick: () => {
        const form = formHuesped({ compacto: true, titulo: `Acompañante ${acompanantes.length + 1}` });
        const b = buscadorHuesped({ alElegir: (x) => form.cargar(x), alNoEncontrar: (t) => form.limpiar(t.toUpperCase()), placeholder: 'Buscar acompañante por documento o nombre…' });
        acompanantes.push({ form, buscador: b });
        dibujarAcompanantes();
        b.enfocar();
      } }, '+ Agregar acompañante'));
    }
  }

  // ---------- 5. Adelanto ----------
  const adelantoMonto = h('input', { type: 'number', min: 0, step: '0.01', placeholder: '0.00', oninput: () => actualizar() });
  const adelantoMetodo = selectMetodo('efectivo');
  const adelantoRef = h('input', { maxlength: 60, placeholder: 'Opcional' });
  const notas = h('input', { maxlength: 500, placeholder: 'Opcional' });

  // ---------- Resumen ----------
  const resumen = h('div', { class: 'res-cuerpo' });
  const error = h('div', { class: 'error-form' });
  const btnRegistrar = h('button', { type: 'button', class: 'primario grande', onclick: registrar }, 'Registrar check-in');

  function actualizar() {
    txtPersonas.textContent = personas;
    txtNoches.textContent = noches;
    salida.value = sumarDias(noche, noches);
    if (habElegida && habElegida.capacidad < personas) habElegida = null;

    const aptas = disponibles.filter((x) => x.capacidad >= personas);
    llenar(gridHab, ...(aptas.length ? aptas.map((x) => h('button', {
      type: 'button',
      class: `hab disponible ${habElegida && habElegida.id === x.id ? 'elegida' : ''}`,
      onclick: () => { habElegida = x; actualizar(); },
    },
    h('span', { class: 'hab-num' }, x.numero),
    h('span', { class: 'hab-tipo' }, `${x.tipo} · ${x.capacidad} pers.`),
    h('span', { class: 'hab-estado' }, soles(x.precio)))) : [h('p', {}, `No hay habitaciones disponibles para ${personas} persona(s).`)]));

    dibujarAcompanantes();

    const adelanto = aCentimos(adelantoMonto.value) || 0;
    const total = habElegida ? noches * habElegida.precio : 0;
    const filaRes = (etq, valor, clase = '') => h('div', { class: `res-fila ${clase}` }, h('span', {}, etq), h('strong', {}, valor));
    llenar(resumen,
      filaRes('Habitación', habElegida ? `${habElegida.numero} · ${habElegida.tipo}` : 'Elija una habitación', habElegida ? '' : 'pendiente'),
      filaRes('Personas', personas),
      filaRes('Noches', habElegida ? `${noches} × ${soles(habElegida.precio)}` : noches),
      filaRes('Salida', `${fechaLarga(salida.value)}, ${estado.reglas.hora_checkout}`),
      h('div', { class: 'res-total' }, h('span', {}, 'Total'), h('strong', {}, habElegida ? soles(total) : '—')),
      adelanto > 0 ? filaRes('Adelanto', `− ${soles(adelanto)}`) : null,
      adelanto > 0 && habElegida ? filaRes('Saldo', soles(total - adelanto), 'res-saldo') : null);
  }

  async function registrar() {
    error.textContent = '';
    try {
      if (!habElegida) throw new Error('Elija una habitación.');
      const datos = {
        huesped: titular.obtener(),
        personas,
        salida_prevista: salida.value,
        habitacion_id: habElegida.id,
        acompanantes: acompanantes.filter((a) => !a.form.vacio()).map((a) => a.form.obtener()),
        notas: notas.value,
      };
      const monto = aCentimos(adelantoMonto.value);
      if (adelantoMonto.value && (!(monto > 0))) throw new Error('El adelanto debe ser un monto mayor a cero (o déjelo vacío).');
      if (monto > 0) datos.adelanto = { monto: adelantoMonto.value, metodo: adelantoMetodo.value, referencia: adelantoRef.value };

      btnRegistrar.disabled = true;
      const r = await api('POST', '/api/estadias', datos);
      aviso(`Check-in registrado: habitación ${r.habitacion}.`);
      location.hash = '#/tablero';
      if (r.ticket) mostrarTicket(r.ticket, { imprimirYa: estado.ticket?.auto !== false });
    } catch (e) {
      error.textContent = e.message;
      if (e.estado && /ocupada|limpieza|mantenimiento/.test(e.message)) {
        // Alguien más ocupó la habitación: refrescar la lista
        const nuevas = (await api('GET', '/api/habitaciones')).filter((x) => x.activa && x.estado === 'disponible');
        disponibles.splice(0, disponibles.length, ...nuevas);
        habElegida = null;
        actualizar();
      }
    } finally {
      btnRegistrar.disabled = false;
    }
  }

  const raiz = h('div', { class: 'checkin' },
    h('div', { class: 'encabezado' },
      h('div', {},
        h('h1', {}, 'Check-in'),
        h('p', { class: 'subtitulo' }, `Primera noche: ${fechaLarga(noche)}`))),

    h('div', { class: 'checkin-layout' }, h('div', { class: 'checkin-pasos' },
    h('section', { class: 'panel' },
      paso(1, 'Huésped titular'),
      buscador.el,
      titular.el),

    h('section', { class: 'panel' },
      paso(2, 'Personas y noches'),
      h('div', { class: 'contadores' },
        contador('Personas', txtPersonas,
          () => { if (personas > 1) { personas--; actualizar(); } },
          () => { if (personas < 10) { personas++; actualizar(); } }),
        contador('Noches', txtNoches,
          () => { if (noches > 1) { noches--; actualizar(); } },
          () => { if (noches < 365) { noches++; actualizar(); } }),
        campo('Fecha de salida', salida))),

    h('section', { class: 'panel' },
      paso(3, 'Habitación'),
      h('p', { class: 'texto-suave' }, 'Solo se muestran las habitaciones disponibles con capacidad suficiente.'),
      gridHab),

    seccionAcomp,

    h('section', { class: 'panel' },
      paso(4, 'Adelanto', 'opcional'),
      h('div', { class: 'fila-dinero' },
        campo('Monto (S/)', adelantoMonto),
        campo('Método de pago', adelantoMetodo),
        campo('N.º de operación', adelantoRef)),
      campo('Notas de la estadía', notas))),

    // Resumen fijo a la derecha (en pantallas chicas, barra fija abajo)
    h('aside', { class: 'checkin-resumen' },
      h('h3', {}, 'Resumen'),
      resumen, error, btnRegistrar)),
  );

  seccionAcomp.append(paso('+', 'Acompañantes', 'opcional'),
    h('p', { class: 'texto-suave' }, 'Puede registrar a quienes vienen con el titular.'), zonaAcomp);

  actualizar();
  setTimeout(() => buscador.enfocar(), 0);
  return raiz;
}
