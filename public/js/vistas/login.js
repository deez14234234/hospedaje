import { h, api, campo } from '../util.js';
import { icono } from '../iconos.js';

export function vistaLogin(alIngresar) {
  const usuario = h('input', { name: 'usuario', autocomplete: 'username', required: true, autofocus: true });
  const clave = h('input', { name: 'clave', type: 'password', autocomplete: 'current-password', required: true });
  const error = h('div', { class: 'error-form' });
  const boton = h('button', { type: 'submit', class: 'primario grande' }, 'Ingresar');

  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      error.textContent = '';
      boton.disabled = true;
      try {
        await api('POST', '/api/auth/login', { usuario: usuario.value, clave: clave.value });
        alIngresar();
      } catch (err) {
        error.textContent = err.message;
        clave.value = '';
        clave.focus();
      } finally {
        boton.disabled = false;
      }
    },
  },
  campo('Usuario', usuario),
  campo('Contraseña', clave),
  error,
  boton);

  setTimeout(() => usuario.focus(), 0);
  return h('div', { class: 'login' },
    h('div', { class: 'panel' },
      icono('hotel', 'login-logo'),
      h('h1', {}, 'Recepción'),
      h('p', { class: 'sub' }, 'Ingrese con su usuario y contraseña'),
      form));
}

export function vistaCambiarClave({ obligatorio, alTerminar, alSalir }) {
  const actual = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const nueva = h('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: 6 });
  const repetir = h('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: 6 });
  const error = h('div', { class: 'error-form' });
  const boton = h('button', { type: 'submit', class: 'primario grande' }, 'Cambiar contraseña');

  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      error.textContent = '';
      if (nueva.value !== repetir.value) {
        error.textContent = 'Las dos contraseñas nuevas no coinciden.';
        return;
      }
      boton.disabled = true;
      try {
        await api('POST', '/api/auth/cambiar-clave', { actual: actual.value, nueva: nueva.value });
        alTerminar();
      } catch (err) {
        error.textContent = err.message;
      } finally {
        boton.disabled = false;
      }
    },
  },
  campo('Contraseña actual', actual),
  campo('Contraseña nueva', nueva, 'Mínimo 6 caracteres.'),
  campo('Repita la contraseña nueva', repetir),
  error,
  h('div', { class: 'botones' },
    boton,
    h('button', { type: 'button', onclick: alSalir }, obligatorio ? 'Salir' : 'Cancelar')));

  setTimeout(() => actual.focus(), 0);
  const panel = h('div', { class: 'panel', style: { maxWidth: '480px', margin: obligatorio ? '0' : '0 auto' } },
    h('h1', {}, 'Cambiar contraseña'),
    obligatorio ? h('p', {}, 'Por seguridad, debe elegir una contraseña nueva antes de continuar.') : null,
    form);
  return obligatorio ? h('div', { class: 'login' }, panel) : panel;
}
