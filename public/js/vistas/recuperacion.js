// Código de recuperación del administrador: se muestra UNA sola vez para que lo anote.
import { h, api, aviso, campo, ventana } from '../util.js';
import { icono } from '../iconos.js';

/** Bloque que muestra el código grande con instrucciones y la casilla "Ya lo anoté". */
function bloqueCodigo(codigo, alConfirmar) {
  const check = h('input', { type: 'checkbox' });
  const boton = h('button', { type: 'button', class: 'primario grande', disabled: true, onclick: alConfirmar }, 'Continuar');
  check.addEventListener('change', () => { boton.disabled = !check.checked; });
  return h('div', { class: 'codigo-rec' },
    h('p', {}, 'Este es su ', h('strong', {}, 'código de recuperación'), '. Sirve para restablecer la contraseña del administrador o restaurar un respaldo si algún día lo necesita.'),
    h('div', { class: 'codigo-rec-valor' }, codigo),
    h('ul', { class: 'codigo-rec-lista' },
      h('li', {}, 'Escríbalo en un papel y guárdelo en un lugar seguro, fuera de la recepción.'),
      h('li', {}, h('strong', {}, 'No se volverá a mostrar.'), ' Si lo pierde, puede generar uno nuevo desde Configuración.'),
      h('li', {}, 'No lo comparta con las recepcionistas.')),
    h('label', { class: 'check' }, check, 'Ya lo anoté en un lugar seguro'),
    boton);
}

/** Pantalla obligatoria la primera vez que el admin ingresa con esta versión. */
export function vistaCodigoPendiente({ alTerminar }) {
  const zona = h('div', {},
    h('p', {}, 'Por seguridad, el sistema necesita crear un código de recuperación para el administrador.'),
    h('button', { type: 'button', class: 'primario grande', onclick: generar }, 'Crear mi código de recuperación'));

  async function generar() {
    try {
      const r = await api('POST', '/api/recuperacion/generar', {});
      zona.replaceChildren(bloqueCodigo(r.codigo, alTerminar));
    } catch (e) {
      aviso(e.message, 'error');
    }
  }

  return h('div', { class: 'login' },
    h('div', { class: 'panel', style: { maxWidth: '560px' } },
      icono('llave', 'login-logo'),
      h('h1', {}, 'Código de recuperación'),
      zona));
}

/** Desde Configuración: genera un código nuevo (pide la contraseña del admin). */
export async function regenerarCodigo() {
  const clave = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const codigo = await ventana({
    titulo: 'Generar un código de recuperación nuevo',
    textoGuardar: 'Generar código nuevo',
    contenido: [
      h('p', {}, 'El código anterior dejará de funcionar. Escriba su contraseña de administrador para continuar.'),
      campo('Su contraseña', clave),
    ],
    alGuardar: async () => (await api('POST', '/api/recuperacion/generar', { clave: clave.value })).codigo,
  });
  if (!codigo) return;
  await ventana({
    titulo: 'Su nuevo código de recuperación',
    soloCerrar: true,
    contenido: (cerrar) => bloqueCodigo(codigo, () => cerrar(true)),
  });
}
