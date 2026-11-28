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
import { icono } from './iconos.js';
import { vistaCodigoPendiente } from './vistas/recuperacion.js';
import { vistaVentaRapida } from './vistas/venta-rapida.js';
import { vistaProductos } from './vistas/productos.js';
import { vistaLimpieza } from './vistas/limpieza.js';
import { vistaRonda } from './vistas/ronda.js';
import { vistaAlertas } from './vistas/alertas.js';
import { vistaIniciarTurno } from './vistas/turno.js';
import { vistaNovedades, mostrarNoLeidas } from './vistas/novedades.js';

/** ¿Puede el usuario actual ver esta pantalla? */
function puedeVer(p) {
  const rol = estado.usuario && estado.usuario.rol;
  if (p.soloAdmin) return rol === 'admin';
  return (p.roles || RECEPCION).includes(rol);
}

// Contador de alertas nuevas (solo admin): se actualiza cada minuto y cuando se revisa una alerta
let temporizadorAlertas = null;
async function actualizarContadorAlertas() {
  if (!esAdmin()) return;
  try {
    const c = await api('GET', '/api/alertas/contador');
    estado.alertasNuevas = c.nuevas;
    estado.alertasAltas = c.altas;
    document.querySelectorAll('.menu-contador').forEach((el) => {
      el.textContent = c.nuevas > 99 ? '99+' : String(c.nuevas);
      el.hidden = !c.nuevas;
      el.classList.toggle('alta', c.altas > 0);
    });
  } catch { /* sin conexión: se reintenta en el próximo minuto */ }
}
window.addEventListener('alertas-cambiaron', actualizarContadorAlertas);

const app = document.getElementById('app');

// Pantallas del menú. roles = quién la ve (por defecto: administrador y recepción). soloAdmin = solo el administrador.
const RECEPCION = ['admin', 'recepcion'];
const pantallas = [
  { ruta: 'limpieza', titulo: 'Limpieza', icono: 'limpieza', vista: vistaLimpieza, roles: ['limpieza'] },
  { ruta: 'tablero', titulo: 'Tablero', icono: 'tablero', vista: vistaTablero },
  { ruta: 'checkin', titulo: 'Check-in', icono: 'checkin', vista: vistaCheckin },
  { ruta: 'huespedes', titulo: 'Huéspedes', icono: 'huespedes', vista: vistaHuespedes },
  { ruta: 'venta', titulo: 'Venta rápida', icono: 'carrito', vista: vistaVentaRapida },
  { ruta: 'caja', titulo: 'Caja', icono: 'caja', vista: vistaCaja },
  { ruta: 'novedades', titulo: 'Novedades', icono: 'bitacora', vista: vistaNovedades },
  { ruta: 'alertas', titulo: 'Alertas', icono: 'campana', vista: vistaAlertas, soloAdmin: true, grupo: 'Administración', contador: true },
  { ruta: 'ronda', titulo: 'Ronda de control', icono: 'ronda', vista: vistaRonda, soloAdmin: true },
  { ruta: 'reportes', titulo: 'Reportes', icono: 'reportes', vista: vistaReportes, soloAdmin: true },
  { ruta: 'productos', titulo: 'Productos e inventario', icono: 'productos', vista: vistaProductos, soloAdmin: true },
  { ruta: 'habitaciones', titulo: 'Habitaciones y precios', icono: 'habitaciones', vista: vistaAdminHabitaciones, soloAdmin: true },
  { ruta: 'usuarios', titulo: 'Usuarios', icono: 'usuarios', vista: vistaUsuarios, soloAdmin: true },
  { ruta: 'bitacora', titulo: 'Bitácora', icono: 'bitacora', vista: vistaBitacora, soloAdmin: true },
  { ruta: 'config', titulo: 'Configuración', icono: 'config', vista: vistaConfig, soloAdmin: true },
];

async function iniciar() {
  try {
    const yo = await api('GET', '/api/auth/yo');
    estado.usuario = yo.usuario;
    estado.hotel = yo.hotel || 'Hotel';
    estado.reglas = yo.reglas || estado.reglas;
    estado.codigoPendiente = !!yo.codigo_pendiente;
    estado.turnoPendiente = !!yo.turno_pendiente;
    estado.fondoCaja = yo.fondo_caja || 0;
    estado.ticket = yo.ticket || { formato: '80mm', auto: true };
    document.title = `Recepción · ${estado.hotel}`;
  } catch {
    estado.usuario = null;
  }
  if (!estado.usuario) return mostrarLogin();
  if (estado.usuario.debe_cambiar_clave) return mostrarCambioObligatorio();
  if (estado.codigoPendiente) {
    return llenar(app, vistaCodigoPendiente({ alTerminar: () => { estado.codigoPendiente = false; iniciar(); } }));
  }
  if (estado.turnoPendiente) {
    return llenar(app, vistaIniciarTurno({ fondo: estado.fondoCaja, alTerminar: () => { estado.turnoPendiente = false; iniciar(); }, alSalir: salir }));
  }
  mostrarSistema();
  if (estado.usuario.rol !== 'limpieza') mostrarNoLeidas();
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
  const iniciales = u.nombre.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('');
  menu = h('nav', { class: 'menu' });
  contenedor = h('main');
  llenar(app, h('div', { class: 'layout' },
    h('aside', { class: 'lateral' },
      h('div', { class: 'marca' },
        icono('hotel', 'marca-icono'),
        h('div', { class: 'marca-texto' }, h('strong', {}, estado.hotel), h('span', {}, 'Recepción'))),
      menu,
      h('div', { class: 'usuario-caja' },
        h('div', { class: 'avatar' }, iniciales),
        h('div', { class: 'usuario-info' },
          h('strong', {}, u.nombre),
          h('span', {}, { admin: 'Administrador', recepcion: 'Recepcionista', limpieza: 'Limpieza' }[u.rol] || u.rol)),
        h('div', { class: 'usuario-acciones' },
          h('button', { class: 'btn-icono', title: 'Cambiar contraseña', 'aria-label': 'Cambiar contraseña', onclick: () => cambiarClaveVoluntario() }, icono('llave')),
          h('button', { class: 'btn-icono', title: 'Salir', 'aria-label': 'Salir', onclick: salir }, icono('salir'))))),
    contenedor,
  ));
  navegar();
  clearInterval(temporizadorAlertas);
  if (esAdmin()) {
    actualizarContadorAlertas();
    temporizadorAlertas = setInterval(actualizarContadorAlertas, 60000);
  }
}

function cambiarClaveVoluntario() {
  llenar(contenedor, vistaCambiarClave({
    obligatorio: false,
    alTerminar: () => { aviso('Contraseña cambiada.'); location.hash = ''; navegar(); },
    alSalir: () => navegar(),
  }));
}

async function navegar() {
  if (!estado.usuario || !contenedor) return;
  const disponibles = pantallas.filter(puedeVer);
  const [ruta, consulta] = (location.hash.replace(/^#\/?/, '') || disponibles[0].ruta).split('?');
  const pantalla = disponibles.find((p) => p.ruta === ruta) || disponibles[0];

  llenar(menu, disponibles.map((p) => [
    p.grupo ? h('div', { class: 'menu-grupo' }, p.grupo) : null,
    h('a', { href: `#/${p.ruta}`, class: p === pantalla ? 'activo' : '' }, icono(p.icono), h('span', {}, p.titulo),
      p.contador ? h('span', { class: `menu-contador ${estado.alertasAltas ? 'alta' : ''}`, hidden: !estado.alertasNuevas }, estado.alertasNuevas > 99 ? '99+' : String(estado.alertasNuevas || 0)) : null),
  ]));
  window.scrollTo(0, 0);
  // En celular el menú es una fila que se desliza: se muestra la opción activa
  const activo = menu.querySelector('a.activo');
  if (activo && menu.scrollWidth > menu.clientWidth) menu.scrollLeft = activo.offsetLeft - menu.clientWidth / 2 + activo.clientWidth / 2;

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
