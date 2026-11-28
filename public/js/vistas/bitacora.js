import { h, api, campo, fechaHora, hoyLima, llenar } from '../util.js';

// Nombres amigables para las acciones registradas
const ACCIONES = {
  sistema: 'Sistema',
  login: 'Ingreso',
  login_fallido: 'Ingreso fallido',
  logout: 'Salida',
  cambiar_clave: 'Cambio de contraseña',
  usuario_crear: 'Usuario creado',
  usuario_editar: 'Usuario editado',
  usuario_clave: 'Contraseña restablecida',
  tipo_crear: 'Tipo de habitación creado',
  tipo_editar: 'Tipo de habitación editado',
  habitacion_crear: 'Habitación creada',
  habitacion_editar: 'Habitación editada',
  habitacion_estado: 'Estado de habitación',
  config_editar: 'Configuración',
  huesped_crear: 'Huésped registrado',
  huesped_editar: 'Huésped editado',
  checkin: 'Check-in',
  checkout: 'Check-out',
  extension: 'Extensión de estadía',
  cambio_habitacion: 'Cambio de habitación',
  ajuste_monto: 'Ajuste de monto',
  checkin_anular: 'Check-in anulado',
  pago: 'Pago',
  pago_corregir: 'Pago corregido',
  pago_anular: 'Pago anulado',
  caja_cierre: 'Cierre de caja',
  reporte_excel: 'Reporte exportado',
  respaldo: 'Respaldo',
  autorizacion_fallida: 'Autorización fallida',
  mantenimiento_solicitar: 'Mantenimiento solicitado',
  mantenimiento_aprobar: 'Mantenimiento aprobado',
  mantenimiento_rechazar: 'Mantenimiento rechazado',
  codigo_recuperacion_generar: 'Código de recuperación generado',
  codigo_recuperacion_fallido: 'Código de recuperación incorrecto',
  respaldo_restaurado: 'Respaldo restaurado',
};

export async function vistaBitacora() {
  const usuarios = await api('GET', '/api/usuarios');
  const desde = h('input', { type: 'date', value: hoyLima(-7) });
  const hasta = h('input', { type: 'date', value: hoyLima() });
  const usuario = h('select', {},
    h('option', { value: '' }, 'Todos'),
    usuarios.map((u) => h('option', { value: u.id }, `${u.nombre} (${u.usuario})`)));
  const texto = h('input', { type: 'search', placeholder: 'Palabra a buscar…' });
  const resultado = h('div');

  async function buscar() {
    const q = new URLSearchParams();
    if (desde.value) q.set('desde', desde.value);
    if (hasta.value) q.set('hasta', hasta.value);
    if (usuario.value) q.set('usuario_id', usuario.value);
    if (texto.value.trim()) q.set('texto', texto.value.trim());
    llenar(resultado, h('p', { class: 'cargando' }, 'Buscando…'));
    const filas = await api('GET', `/api/bitacora?${q}`);
    if (!filas.length) {
      llenar(resultado, h('div', { class: 'tabla-cont' }, h('p', { class: 'vacio' }, 'No hay registros con esos filtros.')));
      return;
    }
    llenar(resultado, 
      h('div', { class: 'tabla-cont' }, h('table', {},
        h('thead', {}, h('tr', {},
          h('th', {}, 'Fecha y hora'), h('th', {}, 'Usuario'), h('th', {}, 'Acción'),
          h('th', {}, 'Detalle'), h('th', {}, 'Motivo'))),
        h('tbody', {}, filas.map((f) => h('tr', {},
          h('td', { style: { whiteSpace: 'nowrap' } }, fechaHora(f.fecha)),
          h('td', {}, f.nombre || '—'),
          h('td', {}, ACCIONES[f.accion] || f.accion),
          h('td', {}, f.detalle || ''),
          h('td', {}, f.motivo || '')))))),
      filas.length >= 1000 ? h('p', { class: 'texto-suave' }, 'Se muestran los 1000 registros más recientes. Use los filtros para acotar.') : null,
    );
  }

  const raiz = h('div', {},
    h('div', { class: 'encabezado' }, h('h1', {}, 'Bitácora')),
    h('div', { class: 'panel' },
      h('form', { class: 'filtros', onsubmit: (e) => { e.preventDefault(); buscar(); } },
        campo('Desde', desde), campo('Hasta', hasta), campo('Usuario', usuario), campo('Buscar', texto),
        h('button', { type: 'submit', class: 'primario' }, 'Buscar'))),
    resultado);
  await buscar();
  return raiz;
}
