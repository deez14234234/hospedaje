// Configuración general, respaldos y datos de red (solo admin).
import { h, api, aviso, campo, datosForm, fechaHora, llenar } from '../util.js';
import { regenerarCodigo } from './recuperacion.js';
import { estado } from '../estado.js';

const kb = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

function formulario(campos, alGuardar, textoBoton = 'Guardar') {
  const error = h('div', { class: 'error-form' });
  const boton = h('button', { type: 'submit', class: 'primario grande' }, textoBoton);
  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      error.textContent = '';
      boton.disabled = true;
      try { await alGuardar(datosForm(form)); } catch (err) { error.textContent = err.message; } finally { boton.disabled = false; }
    },
  }, campos, error, boton);
  return form;
}

export async function vistaConfig() {
  const [c, red] = await Promise.all([api('GET', '/api/config'), api('GET', '/api/config/red')]);
  const zonaRespaldos = h('div');

  async function cargarRespaldos() {
    const r = await api('GET', '/api/config/respaldos');
    const btn = h('button', { type: 'button', class: 'exito grande', onclick: async () => {
      btn.disabled = true;
      llenar(btn, 'Respaldando…');
      try {
        const x = await api('POST', '/api/config/respaldos', {});
        aviso(x.aviso ? 'Respaldo guardado en la carpeta local (la carpeta configurada no estaba disponible).' : `Respaldo guardado: ${x.archivo}`, x.aviso ? 'error' : 'ok');
      } catch (e) {
        aviso(e.message, 'error');
      }
      cargarRespaldos();
    } }, 'Respaldar ahora');

    llenar(zonaRespaldos,
      r.error ? h('div', { class: 'aviso-linea alerta' }, r.error) : null,
      h('table', { class: 'datos' }, h('tbody', {},
        h('tr', {}, h('th', {}, 'Último respaldo'), h('td', {}, r.ultimo ? fechaHora(r.ultimo) : h('strong', { class: 'texto-peligro' }, 'Nunca'))),
        r.ultimo_archivo ? h('tr', {}, h('th', {}, 'Archivo'), h('td', { class: 'ruta' }, r.ultimo_archivo)) : null,
        h('tr', {}, h('th', {}, 'Carpeta de respaldos'), h('td', { class: 'ruta' }, r.carpeta)))),
      h('div', { class: 'botones', style: { margin: '1rem 0' } }, btn),
      h('details', { class: 'historial' },
        h('summary', {}, `Respaldos guardados (${r.lista.length})`),
        r.lista.length ? h('table', {},
          h('thead', {}, h('tr', {}, h('th', {}, 'Fecha'), h('th', {}, 'Archivo'), h('th', { class: 'num' }, 'Tamaño'), h('th', {}, 'Carpeta'))),
          h('tbody', {}, r.lista.map((x) => h('tr', {},
            h('td', {}, fechaHora(x.fecha)), h('td', { class: 'ruta' }, x.archivo), h('td', { class: 'num' }, kb(x.tamano)), h('td', { class: 'ruta' }, x.carpeta)))))
          : h('p', { class: 'texto-suave' }, 'Aún no hay respaldos.')),
      h('p', { class: 'texto-suave' }, 'Para restaurar un respaldo, cierre el sistema y haga doble clic en "restaurar.bat" en la carpeta del sistema (ver LEEME.md).'));
  }

  const general = formulario([
    campo('Nombre del hotel', h('input', { name: 'nombre_hotel', required: true, maxlength: 80, value: c.nombre_hotel }),
      'Aparece en la barra superior, en los reportes y en los cierres de caja. Recargue la página (F5) para verlo.'),
    h('div', { class: 'fila' },
      campo('Hora de salida (check-out)', h('input', { name: 'hora_checkout', type: 'time', required: true, value: c.hora_checkout }),
        'Las noches se cuentan con corte a esta hora.'),
      campo('Tolerancia (minutos)', h('input', { name: 'tolerancia_minutos', type: 'number', min: 0, max: 600, required: true, value: c.tolerancia_minutos }),
        'Si sale después de la hora de salida + tolerancia, se cobra una noche más.'),
      campo('Hora límite de madrugada', h('input', { name: 'hora_madrugada', type: 'time', required: true, value: c.hora_madrugada }),
        'Si entra antes de esta hora, cuenta como la noche anterior. Si entra después (y antes de la hora de salida), es entrada temprana sin cobro extra.')),
  ], async (d) => { await api('PUT', '/api/config', d); aviso('Configuración guardada.'); }, 'Guardar configuración');

  const confRespaldos = formulario([
    campo('Carpeta de respaldos', h('input', { name: 'carpeta_respaldos', maxlength: 260, value: c.carpeta_respaldos, placeholder: 'Vacío = carpeta "respaldos" del sistema' }),
      'Recomendado: un USB o disco externo, por ejemplo F:\\RespaldosHotel. Si no está conectado, el respaldo se guarda en la carpeta local y se muestra un aviso.'),
    h('div', { class: 'fila' },
      campo('Hora del respaldo automático', h('input', { name: 'hora_respaldo', type: 'time', required: true, value: c.hora_respaldo }),
        'Una vez al día. Si la PC está apagada a esa hora, se respalda al encenderla.'),
      campo('Respaldos a guardar', h('input', { name: 'respaldos_a_guardar', type: 'number', min: 1, max: 365, required: true, value: c.respaldos_a_guardar }),
        'Los más antiguos se borran solos.')),
  ], async (d) => { await api('PUT', '/api/config', d); aviso('Configuración de respaldos guardada.'); cargarRespaldos(); }, 'Guardar');

  const confTicket = formulario([
    h('div', { class: 'fila' },
      campo('Formato del ticket', h('select', { name: 'ticket_formato', value: c.ticket_formato || '80mm' },
        h('option', { value: '80mm' }, 'Ticketera térmica de 80 mm'),
        h('option', { value: 'a4' }, 'Impresora normal (hoja A4)')),
        'Elija según la impresora de la recepción.'),
      h('div', {}, h('label', { class: 'check', style: { marginTop: '1.8rem' } },
        h('input', { type: 'checkbox', name: 'ticket_imprimir_auto', checked: c.ticket_imprimir_auto !== '0' }),
        'Abrir la impresión automáticamente al terminar el check-in y el check-out'))),
    campo('Encabezado (dirección, teléfono, RUC…)', h('textarea', { name: 'ticket_encabezado', maxlength: 300, value: c.ticket_encabezado || '', placeholder: 'Av. Principal 123 – Cusco\nTel. 984 000 000' }),
      'Una línea por renglón. Aparece debajo del nombre del hotel.'),
    campo('Mensaje al pie', h('input', { name: 'ticket_pie', maxlength: 120, value: c.ticket_pie || 'Gracias por su visita' })),
    h('div', { class: 'fila-dinero' }, campo('Fondo de caja (S/)', h('input', { name: 'fondo_caja', type: 'number', min: 0, step: '0.01', value: ((Number(c.fondo_caja) || 0) / 100).toFixed(2) }),
      'Sencillo que recibe cada recepcionista al iniciar su turno.')),
  ], async (d) => {
    await api('PUT', '/api/config', d);
    estado.ticket = { formato: d.ticket_formato, auto: !!d.ticket_imprimir_auto };
    aviso('Configuración del ticket guardada.');
  }, 'Guardar');

  const confAlertas = formulario([
    h('div', { class: 'fila' },
      campo('Horas máximas "En limpieza"', h('input', { name: 'horas_max_limpieza', type: 'number', min: 1, max: 240, required: true, value: c.horas_max_limpieza || 3 }),
        'Si una habitación pasa más tiempo en limpieza, se crea una alerta.'),
      campo('Horas máximas en mantenimiento', h('input', { name: 'horas_max_mantenimiento', type: 'number', min: 1, max: 2000, required: true, value: c.horas_max_mantenimiento || 48 })),
      campo('Salida anticipada (días)', h('input', { name: 'dias_checkout_anticipado', type: 'number', min: 1, max: 60, required: true, value: c.dias_checkout_anticipado || 1 }),
        'Alerta si el check-out se hace estos días o más antes de lo previsto.')),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'horario_alertas_activo', checked: c.horario_alertas_activo === '1' }),
      'Alertar operaciones fuera del horario normal (desactívelo si la recepción atiende las 24 horas)'),
    h('div', { class: 'fila' },
      campo('Horario normal desde', h('input', { name: 'horario_desde', type: 'time', required: true, value: c.horario_desde || '07:00' })),
      campo('Horario normal hasta', h('input', { name: 'horario_hasta', type: 'time', required: true, value: c.horario_hasta || '23:00' }))),
  ], async (d) => { await api('PUT', '/api/config', d); aviso('Configuración de alertas guardada.'); }, 'Guardar');

  await cargarRespaldos();

  return h('div', { class: 'config' },
    h('div', { class: 'encabezado' }, h('h1', {}, 'Configuración')),
    h('section', { class: 'panel' }, h('h2', {}, 'General'), general),
    h('section', { class: 'panel' }, h('h2', {}, 'Ticket'), confTicket),
    h('section', { class: 'panel' }, h('h2', {}, 'Alertas'), confAlertas),
    h('section', { class: 'panel' }, h('h2', {}, 'Respaldos'), zonaRespaldos, h('h3', {}, 'Opciones de respaldo'), confRespaldos),
    h('section', { class: 'panel' },
      h('h2', {}, 'Código de recuperación'),
      h('p', {}, 'Se necesita para usar "restablecer-clave.bat" y "restaurar.bat". Si lo perdió o cree que alguien más lo vio, genere uno nuevo: el anterior dejará de funcionar.'),
      h('button', { type: 'button', class: 'primario', onclick: () => regenerarCodigo() }, 'Generar código nuevo')),
    h('section', { class: 'panel' },
      h('h2', {}, 'Entrar desde otros equipos'),
      h('p', {}, 'Desde otra PC, laptop o celular conectado a la misma red WiFi, abra el navegador y escriba:'),
      red.ips.length ? h('div', { class: 'direcciones' }, red.ips.map((x) => h('div', { class: 'direccion' }, `http://${x.ip}:${red.puerto}`, h('span', { class: 'texto-suave' }, ` (${x.nombre})`))))
        : h('p', { class: 'texto-peligro' }, 'Esta PC no está conectada a ninguna red.'),
      h('p', { class: 'texto-suave' }, `Nombre de esta PC: ${red.equipo}. Si la dirección cambia seguido, configure una IP fija (ver LEEME.md).`)),
  );
}
