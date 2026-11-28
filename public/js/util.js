// Utilidades de la interfaz.

/** Crea un elemento HTML de forma segura: h('button', {class: 'primario', onclick: fn}, 'Texto') */
export function h(etiqueta, atributos = {}, ...hijos) {
  const el = document.createElement(etiqueta);
  let valor;
  for (const [k, v] of Object.entries(atributos || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'value') valor = v;
    else if (k === 'checked' || k === 'selected' || k === 'disabled') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const hijo of hijos.flat(Infinity)) {
    if (hijo === null || hijo === undefined || hijo === false) continue;
    el.append(hijo instanceof Node ? hijo : String(hijo));
  }
  if (valor !== undefined) el.value = valor;
  return el;
}

/**
 * Reemplaza el contenido de un elemento. A diferencia de replaceChildren, acepta listas
 * y descarta null/false (que si no aparecerían escritos como "null" en la pantalla).
 */
export function llenar(el, ...hijos) {
  el.replaceChildren(...hijos.flat(Infinity)
    .filter((x) => x !== null && x !== undefined && x !== false)
    .map((x) => (x instanceof Node ? x : String(x))));
}

/** Llama al servidor. Lanza un Error con el mensaje en español si algo falla. */
export async function api(metodo, url, datos) {
  const opciones = { method: metodo, headers: {}, credentials: 'same-origin' };
  if (metodo !== 'GET') {
    opciones.headers['Content-Type'] = 'application/json';
    opciones.body = JSON.stringify(datos || {});
  }
  let resp;
  try {
    resp = await fetch(url, opciones);
  } catch {
    throw new Error('No hay conexión con el sistema. Verifique que la PC de recepción esté encendida.');
  }
  const tipo = resp.headers.get('Content-Type') || '';
  const cuerpo = tipo.includes('application/json') ? await resp.json() : null;
  if (!resp.ok) {
    const err = new Error((cuerpo && cuerpo.error) || `Error ${resp.status}`);
    err.estado = resp.status;
    err.datos = cuerpo;
    if (resp.status === 401 || (cuerpo && cuerpo.cambiarClave)) {
      window.dispatchEvent(new CustomEvent('sesion-perdida', { detail: err }));
    }
    throw err;
  }
  return cuerpo;
}

/** "AAAA-MM-DD..." -> "dd/mm/aaaa" */
export function fecha(texto) {
  if (!texto) return '';
  const [a, m, d] = texto.slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}

/** "AAAA-MM-DD HH:MM:SS" -> "dd/mm/aaaa HH:MM" */
export function fechaHora(texto) {
  if (!texto) return '';
  return `${fecha(texto)} ${texto.slice(11, 16)}`;
}

/** Fecha de hoy en Lima como "AAAA-MM-DD" */
export function hoyLima(dias = 0) {
  const d = new Date(Date.now() + dias * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** Fecha y hora actual de Lima: "AAAA-MM-DD HH:MM:SS" */
export function ahoraLima() {
  const p = {};
  for (const x of new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date())) p[x.type] = x.value;
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

export function sumarDias(fechaTexto, n) {
  const d = new Date(`${fechaTexto}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function diasEntre(desde, hasta) {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86400000);
}

/** Noche que corresponde a una entrada ahora (antes de la hora de madrugada = noche anterior). */
export function nocheActual(reglas) {
  const t = ahoraLima();
  return t.slice(11, 16) < reglas.hora_madrugada ? sumarDias(t.slice(0, 10), -1) : t.slice(0, 10);
}

/** Nombre del día: "lunes 10/03/2026" */
export function fechaLarga(texto) {
  const dias = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  return `${dias[new Date(`${texto.slice(0, 10)}T12:00:00Z`).getUTCDay()]} ${fecha(texto)}`;
}

export const METODOS = { efectivo: 'Efectivo', yape: 'Yape', plin: 'Plin', tarjeta: 'Tarjeta', transferencia: 'Transferencia' };

export function selectMetodo(valor = 'efectivo', atributos = {}) {
  return h('select', { ...atributos, value: valor }, Object.entries(METODOS).map(([k, v]) => h('option', { value: k }, v)));
}

/** "S/ 12.50" o "12.5" -> céntimos (NaN si no es válido) */
export function aCentimos(texto) {
  const n = Number(String(texto ?? '').replace(',', '.').replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
}

/** Céntimos -> "S/ 1,234.50" */
export function soles(centimos) {
  const n = (Number(centimos) || 0) / 100;
  return 'S/ ' + n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Muestra un aviso pequeño en la esquina. tipo: 'ok' | 'error' | 'info' */
export function aviso(mensaje, tipo = 'ok') {
  const el = h('div', { class: `aviso ${tipo}`, role: 'status' }, mensaje);
  const cont = document.getElementById('avisos');
  cont.append(el);
  while (cont.children.length > 3) cont.firstElementChild.remove(); // máximo 3 avisos a la vez
  setTimeout(() => el.remove(), tipo === 'error' ? 7000 : 4000);
}

/**
 * Abre una ventana con un formulario.
 * alGuardar(form) debe devolver true/undefined para cerrar, o lanzar Error para mostrar el mensaje.
 */
export function ventana({ titulo, contenido, textoGuardar = 'Guardar', claseGuardar = 'primario', alGuardar, soloCerrar = false, ancha = false }) {
  return new Promise((resolver) => {
    const error = h('div', { class: 'error-form' });
    const btnGuardar = soloCerrar ? null : h('button', { type: 'submit', class: claseGuardar }, textoGuardar);
    const btnCancelar = h('button', { type: 'button', onclick: () => cerrar(false) }, soloCerrar ? 'Cerrar' : 'Cancelar');
    // El contenido puede ser una función que recibe "cerrar", para botones propios dentro de la ventana
    if (typeof contenido === 'function') contenido = contenido(cerrar);
    const form = h('form', { method: 'dialog' },
      h('div', { class: 'dlg-titulo' }, titulo),
      h('div', { class: 'dlg-cuerpo' }, contenido, error),
      h('div', { class: 'dlg-pie' }, btnCancelar, btnGuardar),
    );
    const dlg = h('dialog', { class: ancha ? 'ancha' : '' }, form);

    function cerrar(resultado) {
      dlg.close();
      dlg.remove();
      resolver(resultado);
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (soloCerrar) return cerrar(true);
      error.textContent = '';
      btnGuardar.disabled = true;
      try {
        const r = alGuardar ? await alGuardar(form) : true;
        if (r !== false) cerrar(r === undefined ? true : r);
      } catch (err) {
        error.textContent = err.message;
      } finally {
        btnGuardar.disabled = false;
      }
    });
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); cerrar(false); });

    document.body.append(dlg);
    dlg.showModal();
    const primero = form.querySelector('input:not([type=hidden]), select, textarea');
    if (primero) primero.focus();
  });
}

/** Pregunta Sí/No. Si pedirMotivo es true, exige escribir un motivo y lo devuelve. */
export async function confirmar(mensaje, { titulo = 'Confirmar', textoSi = 'Sí, continuar', peligro = false, pedirMotivo = false } = {}) {
  const motivo = h('textarea', { name: 'motivo', required: pedirMotivo, maxlength: 300 });
  const r = await ventana({
    titulo,
    textoGuardar: textoSi,
    claseGuardar: peligro ? 'peligro' : 'primario',
    contenido: [
      h('p', {}, mensaje),
      pedirMotivo ? h('label', { class: 'campo' }, 'Motivo (obligatorio)', motivo) : null,
    ],
    alGuardar: () => {
      if (pedirMotivo && !motivo.value.trim()) throw new Error('Debe escribir el motivo.');
      return pedirMotivo ? motivo.value.trim() : true;
    },
  });
  return r;
}

/** Descarga un archivo del servidor (por ejemplo, un Excel) y lo guarda en "Descargas". */
export async function descargar(url) {
  let resp;
  try {
    resp = await fetch(url, { credentials: 'same-origin' });
  } catch {
    throw new Error('No hay conexión con el sistema.');
  }
  if (!resp.ok) {
    let msg = `Error ${resp.status}`;
    try { msg = (await resp.json()).error || msg; } catch { /* no era JSON */ }
    throw new Error(msg);
  }
  const nombre = (/filename="([^"]+)"/.exec(resp.headers.get('Content-Disposition') || '') || [])[1] || 'reporte.xlsx';
  const enlace = h('a', { href: URL.createObjectURL(await resp.blob()), download: nombre });
  document.body.append(enlace);
  enlace.click();
  setTimeout(() => { URL.revokeObjectURL(enlace.href); enlace.remove(); }, 2000);
  return nombre;
}

/** Imprime solo el contenido indicado (por ejemplo, un cierre de caja). */
export function imprimir(contenido) {
  document.querySelectorAll('#impresion, #estilo-pagina').forEach((x) => x.remove()); // restos de una impresión anterior
  const zona = h('div', { id: 'impresion' }, contenido);
  document.body.append(zona);
  document.body.classList.add('imprimiendo');
  const limpiar = () => { zona.remove(); document.body.classList.remove('imprimiendo'); window.removeEventListener('afterprint', limpiar); };
  window.addEventListener('afterprint', limpiar);
  window.print();
  setTimeout(limpiar, 1000);
}

/** Campo de formulario con etiqueta. */
export function campo(etiqueta, control, ayuda) {
  return h('label', { class: 'campo' }, etiqueta, control, ayuda ? h('span', { class: 'ayuda' }, ayuda) : null);
}

/** Lee los valores de un formulario como objeto. */
export function datosForm(form) {
  const datos = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    datos[el.name] = el.type === 'checkbox' ? el.checked : el.value;
  }
  return datos;
}
