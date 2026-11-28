// Formulario de huésped reutilizable, con búsqueda para reutilizar huéspedes que ya vinieron.
import { h, api, campo, fecha, llenar } from '../util.js';

export const TIPOS_DOC = { DNI: 'DNI', PASAPORTE: 'Pasaporte', CE: 'Carné de extranjería' };

const NACIONALIDADES = ['Peruana', 'Argentina', 'Boliviana', 'Brasileña', 'Chilena', 'Colombiana', 'Ecuatoriana',
  'Venezolana', 'Mexicana', 'Estadounidense', 'Canadiense', 'Española', 'Francesa', 'Alemana', 'Italiana', 'Inglesa', 'China', 'Japonesa', 'Coreana'];

let contadorListas = 0;

/**
 * Crea el formulario. compacto = solo documento, nombre y nacionalidad (para acompañantes).
 * Devuelve { el, obtener(), cargar(huesped), limpiar() }.
 */
export function formHuesped({ compacto = false, titulo = null } = {}) {
  let id = null;
  const lista = `nacionalidades-${++contadorListas}`;

  // Nombres cortos en la lista para que el cuadro sea angosto
  const NOMBRES_CORTOS = { DNI: 'DNI', PASAPORTE: 'Pasaporte', CE: 'Carné ext. (CE)' };
  const tipo = h('select', { onchange: () => { revisarNacionalidad(); ajustarTeclado(); buscarDocumento(); } },
    Object.keys(TIPOS_DOC).map((k) => h('option', { value: k }, NOMBRES_CORTOS[k])));
  const numDoc = h('input', { maxlength: 20, autocomplete: 'off', inputmode: 'numeric', placeholder: '8 números', onchange: () => buscarDocumento() });
  // En tablets/celulares: teclado numérico para DNI, normal para pasaporte o CE
  function ajustarTeclado() {
    const dni = tipo.value === 'DNI';
    numDoc.inputMode = dni ? 'numeric' : 'text';
    numDoc.maxLength = dni ? 8 : 20;
    numDoc.placeholder = dni ? '8 números' : '';
  }
  const nombre = h('input', { maxlength: 120, autocomplete: 'off' });
  const nacionalidad = h('input', { maxlength: 60, list: lista, value: 'Peruana' });
  const telefono = h('input', { maxlength: 30, inputmode: 'tel', autocomplete: 'off' });
  const correo = h('input', { maxlength: 120, type: 'email', autocomplete: 'off' });
  const procedencia = h('input', { maxlength: 100, autocomplete: 'off', placeholder: 'Ciudad o país de donde viene' });
  const aviso = h('div');
  const estadoSel = h('div');

  function revisarNacionalidad() {
    if (tipo.value === 'DNI' && !nacionalidad.value) nacionalidad.value = 'Peruana';
    if (tipo.value !== 'DNI' && nacionalidad.value === 'Peruana' && !id) nacionalidad.value = '';
  }

  // Si se escribe un documento que ya existe, ofrece usar ese huésped (evita duplicados)
  async function buscarDocumento() {
    llenar(aviso, );
    const doc = numDoc.value.trim().toUpperCase().replace(/[\s.-]/g, '');
    if (id || doc.length < 5) return;
    try {
      const res = await api('GET', `/api/huespedes?q=${encodeURIComponent(doc)}`);
      const igual = res.find((x) => x.num_doc === doc && x.tipo_doc === tipo.value);
      if (igual && !id) {
        llenar(aviso, h('div', { class: 'aviso-linea' },
          `Este documento ya está registrado: ${igual.nombre}. `,
          h('button', { type: 'button', class: 'chico primario', onclick: () => cargar(igual) }, 'Usar este huésped')));
      }
    } catch { /* sin conexión: se valida al guardar */ }
  }

  function cargar(x) {
    id = x.id;
    tipo.value = x.tipo_doc;
    ajustarTeclado();
    numDoc.value = x.num_doc;
    nombre.value = x.nombre;
    nacionalidad.value = x.nacionalidad || '';
    telefono.value = x.telefono || '';
    correo.value = x.correo || '';
    procedencia.value = x.procedencia || '';
    llenar(aviso, );
    llenar(estadoSel, h('div', { class: 'aviso-linea ok' },
      `Huésped registrado${x.visitas ? ` · ${x.visitas} visita(s)` : ''}${x.ultima_visita ? `, última el ${fecha(x.ultima_visita)}` : ''}. Puede corregir sus datos. `,
      h('button', { type: 'button', class: 'chico', onclick: () => limpiar() }, 'Es otra persona')));
  }

  function limpiar(docInicial = '') {
    id = null;
    tipo.value = /^\d{8}$/.test(docInicial) || !docInicial ? 'DNI' : 'PASAPORTE';
    ajustarTeclado();
    numDoc.value = docInicial;
    nombre.value = '';
    nacionalidad.value = tipo.value === 'DNI' ? 'Peruana' : '';
    telefono.value = '';
    correo.value = '';
    procedencia.value = '';
    llenar(aviso, );
    llenar(estadoSel, );
  }

  /** Devuelve los datos para enviar al servidor (o lanza error si faltan datos básicos). */
  function obtener() {
    if (!numDoc.value.trim()) throw new Error(`${titulo || 'Huésped'}: falta el número de documento.`);
    if (!nombre.value.trim()) throw new Error(`${titulo || 'Huésped'}: falta el nombre completo.`);
    const d = { id, tipo_doc: tipo.value, num_doc: numDoc.value, nombre: nombre.value, nacionalidad: nacionalidad.value };
    if (!compacto) Object.assign(d, { telefono: telefono.value, correo: correo.value, procedencia: procedencia.value });
    return d;
  }

  function vacio() {
    return !id && !numDoc.value.trim() && !nombre.value.trim();
  }

  const el = h('div', { class: 'form-huesped' },
    h('datalist', { id: lista }, NACIONALIDADES.map((n) => h('option', { value: n }))),
    estadoSel,
    // Anchos según lo que se escribe: documento angosto, nombre ancho
    h('div', { class: `fila-doc ${compacto ? 'compacta' : ''}` },
      campo('Tipo de documento', tipo),
      campo('N.º de documento', numDoc),
      h('div', { class: 'campo-nombre' }, campo('Nombre completo', nombre)),
      compacto ? campo('Nacionalidad', nacionalidad) : null),
    aviso,
    compacto ? null : h('div', { class: 'fila-contacto' },
      campo('Nacionalidad', nacionalidad),
      campo('Teléfono', telefono),
      campo('Procedencia', procedencia),
      campo('Correo', correo)),
  );

  return {
    el, obtener, cargar, limpiar, vacio,
    enfocar: () => numDoc.focus(),
    enfocarNombre: () => nombre.focus(),
    ponerNombre: (t) => { nombre.value = t; },
    get id() { return id; },
  };
}

/**
 * Buscador de huéspedes por documento o nombre. alElegir(huesped) se llama al hacer clic en un resultado.
 * alNoEncontrar(texto) se llama al presionar Enter sin resultados.
 */
export function buscadorHuesped({ alElegir, alNoEncontrar, placeholder = 'Buscar por DNI, documento o nombre…' }) {
  const entrada = h('input', { type: 'search', placeholder, autocomplete: 'off', class: 'buscador' });
  const resultados = h('div', { class: 'resultados' });
  let temporizador;
  let ultimos = [];

  async function buscar() {
    const q = entrada.value.trim();
    if (q.length < 2) { llenar(resultados, ); ultimos = []; return; }
    try {
      ultimos = await api('GET', `/api/huespedes?q=${encodeURIComponent(q)}`);
    } catch { return; }
    if (!ultimos.length) {
      llenar(resultados, h('p', { class: 'texto-suave' }, 'No se encontró. Complete los datos abajo para registrarlo como nuevo.'));
      return;
    }
    llenar(resultados, ...ultimos.slice(0, 8).map((x) => h('button', {
      type: 'button',
      class: 'resultado',
      disabled: !!x.alojado_en,
      onclick: () => { elegir(x); },
    },
    h('strong', {}, x.nombre),
    h('span', {}, ` · ${TIPOS_DOC[x.tipo_doc]} ${x.num_doc}`),
    x.nacionalidad ? h('span', { class: 'texto-suave' }, ` · ${x.nacionalidad}`) : null,
    x.alojado_en ? h('span', { class: 'etiqueta roja' }, ` Alojado en ${x.alojado_en}`) : h('span', { class: 'texto-suave' }, ` · ${x.visitas} visita(s)`))));
  }

  function elegir(x) {
    llenar(resultados, );
    entrada.value = '';
    alElegir(x);
  }

  entrada.addEventListener('input', () => { clearTimeout(temporizador); temporizador = setTimeout(buscar, 250); });
  entrada.addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    clearTimeout(temporizador);
    await buscar();
    const q = entrada.value.trim().toUpperCase().replace(/[\s.-]/g, '');
    const exacto = ultimos.filter((x) => x.num_doc === q && !x.alojado_en);
    if (exacto.length === 1) return elegir(exacto[0]);
    if (!ultimos.length && alNoEncontrar) {
      const texto = entrada.value.trim();
      llenar(resultados, );
      entrada.value = '';
      alNoEncontrar(texto);
    }
  });

  return { el: h('div', { class: 'buscador-cont' }, entrada, resultados), enfocar: () => entrada.focus() };
}
