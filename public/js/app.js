// Arranque de la interfaz: sesión, menú y navegación entre pantallas.
import { h, api, aviso, llenar } from './util.js';
import { estado, esAdmin } from './estado.js';
import { vistaLogin, vistaCambiarClave } from './vistas/login.js';
import { vistaTablero } from './vistas/tablero.js';
import { vistaCheckin } from './vistas/checkin.js';
import { vistaHuespedes } from './vistas/huespedes.js';
import { vistaCaja } from './vistas/caja.js';
import { vistaReportes } from './vistas/reportes.js';
import { vistaUsuarios } from './vistas/usuarios.js';
import { vistaBitacora } from './vistas/bitacora.js';
import { vistaAdminHabitaciones } from './vistas/admin-habitaciones.js';
import { vistaConfig } from './vistas/config.js';

const app = document.getElementById('app');

// Pantallas del menú. soloAdmin = solo las ve el administrador.
const pantallas = [
  { ruta: 'tablero', titulo: 'Tablero', vista: vistaTablero },
  { ruta: 'checkin', titulo: '+ Check-in', vista: vistaCheckin },
  { ruta: 'huespedes', titulo: 'Huéspedes', vista: vistaHuespedes },
  { ruta: 'caja', titulo: 'Caja', vista: vistaCaja },
  { ruta: 'reportes', titulo: 'Reportes', vista: vistaReportes, soloAdmin: true },
  { ruta: 'habitaciones', titulo: 'Habitaciones y precios', vista: vistaAdminHabitaciones, soloAdmin: true },
  { ruta: 'usuarios', titulo: 'Usuarios', vista: vistaUsuarios, soloAdmin: true },
  { ruta: 'bitacora', titulo: 'Bitácora', vista: vistaBitacora, soloAdmin: true },
  { ruta: 'config', titulo: 'Configuración', vista: vistaConfig, soloAdmin: true },
];

async function iniciar() {
  try {
    const yo = await api('GET', '/api/auth/yo');
    estado.usuario = yo.usuario;
    estado.hotel = yo.hotel || 'Hotel';
    estado.reglas = yo.reglas || estado.reglas;
    document.title = `Recepción · ${estado.hotel}`;
  } catch {
    estado.usuario = null;
  }
  if (!estado.usuario) return mostrarLogin();
  if (estado.usuario.debe_cambiar_clave) return mostrarCambioObligatorio();
  mostrarSistema();
}

function mostrarLogin() {
  llenar(app, vistaLogin(() => iniciar()));
}

function mostrarCambioObligatorio() {
  llenar(app, vistaCambiarClave({
    obligatorio: true,
    alTerminar: () => { aviso('Contraseña cambiada. ¡Bienvenido!'); iniciar(); },
    alSalir: salir,
  }));
}

async function salir() {
  try { await api('POST', '/api/auth/logout'); } catch { /* ignorar */ }
  estado.usuario = null;
  location.hash = '';
  mostrarLogin();
}

let contenedor;
let menu;

function mostrarSistema() {
  const u = estado.usuario;
  menu = h('nav', { class: 'menu' });
  contenedor = h('main');
  llenar(app, 
    h('header', { class: 'barra' },
      h('span', { class: 'hotel' }, estado.hotel),
      h('span', { class: 'quien' }, `${u.nombre} · ${u.rol === 'admin' ? 'Administrador' : 'Recepcionista'}`),
      h('button', { onclick: () => cambiarClaveVoluntario() }, 'Cambiar contraseña'),
      h('button', { onclick: salir }, 'Salir'),
    ),
    menu,
    contenedor,
  );
  navegar();
}

function cambiarClaveVoluntario() {
  llenar(contenedor, vistaCambiarClave({
    obligatorio: false,
    alTerminar: () => { aviso('Contraseña cambiada.'); location.hash = '#/tablero'; navegar(); },
    alSalir: () => navegar(),
  }));
}

async function navegar() {
  if (!estado.usuario || !contenedor) return;
  const disponibles = pantallas.filter((p) => !p.soloAdmin || esAdmin());
  const [ruta, consulta] = (location.hash.replace(/^#\/?/, '') || 'tablero').split('?');
  const pantalla = disponibles.find((p) => p.ruta === ruta) || disponibles[0];

  llenar(menu, ...disponibles.map((p) =>
    h('a', { href: `#/${p.ruta}`, class: p === pantalla ? 'activo' : '' }, p.titulo)));

  llenar(contenedor, h('p', { class: 'cargando' }, 'Cargando…'));
  try {
    const vista = await pantalla.vista({ estado, params: new URLSearchParams(consulta || '') });
    llenar(contenedor, vista);
  } catch (e) {
    llenar(contenedor, h('div', { class: 'panel' }, h('p', {}, e.message)));
  }
}

window.addEventListener('hashchange', navegar);

// Si el servidor dice que la sesión venció, volver al login
window.addEventListener('sesion-perdida', (e) => {
  if (!estado.usuario) return;
  if (e.detail.datos && e.detail.datos.cambiarClave) return mostrarCambioObligatorio();
  estado.usuario = null;
  document.querySelectorAll('dialog').forEach((d) => d.remove());
  aviso('Su sesión terminó. Ingrese de nuevo.', 'info');
  mostrarLogin();
});

iniciar();
