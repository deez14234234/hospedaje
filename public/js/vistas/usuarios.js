import { h, api, aviso, ventana, campo, datosForm, fechaHora, llenar } from '../util.js';

const ROLES = { admin: 'Administrador', recepcion: 'Recepcionista', limpieza: 'Limpieza' };

function selectRol(valor) {
  return h('select', { name: 'rol', value: valor },
    h('option', { value: 'recepcion' }, 'Recepcionista'),
    h('option', { value: 'limpieza' }, 'Limpieza (solo marca habitaciones limpias, desde el celular)'),
    h('option', { value: 'admin' }, 'Administrador'));
}

export async function vistaUsuarios({ estado }) {
  const raiz = h('div');

  async function cargar() {
    const lista = await api('GET', '/api/usuarios');
    const filas = lista.map((u) => h('tr', { class: u.activo ? '' : 'inactivo' },
      h('td', {}, h('strong', {}, u.nombre)),
      h('td', {}, u.usuario),
      h('td', {}, ROLES[u.rol]),
      h('td', {},
        u.activo ? h('span', { class: 'etiqueta verde' }, 'Activo') : h('span', { class: 'etiqueta gris' }, 'Desactivado'),
        u.debe_cambiar_clave ? [' ', h('span', { class: 'etiqueta' }, 'Debe cambiar contraseña')] : null),
      h('td', {}, fechaHora(u.ultimo_ingreso) || '—'),
      h('td', {}, h('div', { class: 'botones' },
        h('button', { class: 'chico', onclick: () => editar(u) }, 'Editar'),
        h('button', { class: 'chico', onclick: () => restablecer(u) }, 'Restablecer contraseña'))),
    ));

    llenar(raiz, 
      h('div', { class: 'encabezado' },
        h('h1', {}, 'Usuarios'),
        h('button', { class: 'primario', onclick: nuevo }, '+ Nuevo usuario')),
      h('div', { class: 'tabla-cont' }, h('table', {},
        h('thead', {}, h('tr', {},
          h('th', {}, 'Nombre'), h('th', {}, 'Usuario'), h('th', {}, 'Rol'),
          h('th', {}, 'Estado'), h('th', {}, 'Último ingreso'), h('th', {}, ''))),
        h('tbody', {}, filas))),
      h('p', { class: 'texto-suave' },
        'Los usuarios no se borran: se desactivan para conservar el historial. ',
        'Un usuario desactivado no puede ingresar.'),
    );
  }

  async function nuevo() {
    const ok = await ventana({
      titulo: 'Nuevo usuario',
      contenido: [
        campo('Nombre completo', h('input', { name: 'nombre', required: true, maxlength: 100 })),
        campo('Usuario (para ingresar)', h('input', { name: 'usuario', required: true, minlength: 3, maxlength: 30, autocomplete: 'off' }),
          'Sin espacios ni tildes. Ejemplo: maria.lopez'),
        campo('Rol', selectRol('recepcion')),
        campo('Contraseña inicial', h('input', { name: 'clave', type: 'text', required: true, minlength: 6, autocomplete: 'off' }),
          'Mínimo 6 caracteres. El usuario deberá cambiarla en su primer ingreso.'),
      ],
      alGuardar: (form) => api('POST', '/api/usuarios', datosForm(form)),
    });
    if (ok) { aviso('Usuario creado.'); cargar(); }
  }

  async function editar(u) {
    const esYo = u.id === estado.usuario.id;
    const rol = selectRol(u.rol);
    if (esYo) rol.disabled = true;
    const ok = await ventana({
      titulo: `Editar usuario: ${u.usuario}`,
      contenido: [
        campo('Nombre completo', h('input', { name: 'nombre', required: true, maxlength: 100, value: u.nombre })),
        campo('Rol', rol, esYo ? 'No puede cambiar su propio rol.' : null),
        h('label', { class: 'check' },
          h('input', { type: 'checkbox', name: 'activo', checked: !!u.activo, disabled: esYo }),
          'Usuario activo (puede ingresar al sistema)'),
        campo('Motivo del cambio (opcional)', h('input', { name: 'motivo', maxlength: 300 })),
      ],
      alGuardar: (form) => {
        const d = datosForm(form);
        if (esYo) { d.rol = u.rol; d.activo = true; }
        return api('PUT', `/api/usuarios/${u.id}`, d);
      },
    });
    if (ok) { aviso('Cambios guardados.'); cargar(); }
  }

  async function restablecer(u) {
    const ok = await ventana({
      titulo: `Restablecer contraseña: ${u.usuario}`,
      contenido: [
        h('p', {}, `Escriba una contraseña temporal para ${u.nombre}. Deberá cambiarla al ingresar.`),
        campo('Contraseña temporal', h('input', { name: 'clave', type: 'text', required: true, minlength: 6, autocomplete: 'off' })),
      ],
      alGuardar: (form) => api('POST', `/api/usuarios/${u.id}/clave`, datosForm(form)),
    });
    if (ok) { aviso('Contraseña restablecida.'); cargar(); }
  }

  await cargar();
  return raiz;
}
