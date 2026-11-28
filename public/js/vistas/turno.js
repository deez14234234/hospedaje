// Inicio de turno: la recepcionista cuenta el efectivo (fondo de caja) que recibe.
import { h, api, campo, soles, aCentimos } from '../util.js';
import { icono } from '../iconos.js';

export function vistaIniciarTurno({ fondo, alTerminar, alSalir }) {
  const contado = h('input', { type: 'number', min: 0, step: '0.01', required: true, placeholder: (fondo / 100).toFixed(2) });
  const observacion = h('textarea', { maxlength: 300, placeholder: 'Obligatoria si no coincide con el fondo' });
  const difer = h('div', { class: 'saldo' });
  const error = h('div', { class: 'error-form' });
  const boton = h('button', { type: 'submit', class: 'primario grande' }, 'Iniciar mi turno');
  contado.addEventListener('input', () => {
    const v = aCentimos(contado.value);
    if (contado.value === '' || !Number.isFinite(v)) { difer.textContent = ''; return; }
    const d = v - fondo;
    difer.className = `saldo ${d === 0 ? 'cero' : 'devolver'}`;
    difer.textContent = d === 0 ? '✔ Coincide con el fondo' : `${d > 0 ? 'Sobra' : 'Falta'} ${soles(Math.abs(d))}`;
  });
  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      error.textContent = '';
      boton.disabled = true;
      try {
        await api('POST', '/api/turnos/iniciar', { efectivo_contado: contado.value, observacion: observacion.value });
        alTerminar();
      } catch (err) { error.textContent = err.message; } finally { boton.disabled = false; }
    },
  },
  h('p', {}, 'Antes de empezar, cuente el efectivo que recibe en la caja.'),
  h('div', { class: 'fondo-esperado' }, h('span', {}, 'Fondo de caja'), h('strong', {}, soles(fondo))),
  campo('Efectivo que recibí (S/)', contado), difer,
  campo('Observación', observacion),
  error,
  h('div', { class: 'botones' }, boton, h('button', { type: 'button', onclick: alSalir }, 'Salir')));
  setTimeout(() => contado.focus(), 0);
  return h('div', { class: 'login' }, h('div', { class: 'panel', style: { maxWidth: '480px' } },
    icono('caja', 'login-logo'), h('h1', {}, 'Iniciar turno'), form));
}
