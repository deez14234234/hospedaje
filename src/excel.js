// Genera un archivo Excel (.xlsx) a partir de un reporte. Funciona sin internet (librería exceljs).
const ExcelJS = require('exceljs');

const FORMATOS = {
  soles: '"S/ "#,##0.00',
  porcentaje: '0.0%',
  entero: '#,##0',
  fecha: 'dd/mm/yyyy',
  fechahora: 'dd/mm/yyyy hh:mm',
};

/** "AAAA-MM-DD[ HH:MM:SS]" -> Date (en UTC para que Excel muestre exactamente esa fecha y hora) */
function aFecha(texto) {
  if (!texto) return null;
  const [a, m, d] = texto.slice(0, 10).split('-').map(Number);
  const [hh, mm, ss] = (texto.slice(11) || '00:00:00').split(':').map(Number);
  return new Date(Date.UTC(a, m - 1, d, hh || 0, mm || 0, ss || 0));
}

function valor(col, v) {
  if (v === null || v === undefined || v === '') return null;
  if (col.tipo === 'soles') return v / 100;
  if (col.tipo === 'fecha' || col.tipo === 'fechahora') return aFecha(v);
  return v;
}

function nombreHoja(titulo, usados) {
  let base = titulo.replace(/[[\]:*?/\\]/g, ' ').slice(0, 28).trim() || 'Hoja';
  let nombre = base;
  let i = 2;
  while (usados.has(nombre.toLowerCase())) nombre = `${base} ${i++}`;
  usados.add(nombre.toLowerCase());
  return nombre;
}

async function generarExcel(reporte, hotel) {
  const wb = new ExcelJS.Workbook();
  wb.creator = hotel;
  wb.created = new Date();
  const usados = new Set();

  for (const t of reporte.tablas) {
    const ws = wb.addWorksheet(nombreHoja(t.titulo, usados));
    ws.addRow([`${hotel} · ${reporte.titulo}`]).font = { bold: true, size: 14 };
    if (reporte.subtitulo) ws.addRow([reporte.subtitulo]).font = { italic: true, color: { argb: 'FF555555' } };
    if (reporte.tablas.length > 1) ws.addRow([t.titulo]).font = { bold: true, size: 12 };
    ws.addRow([]);

    const encabezado = ws.addRow(t.columnas.map((c) => c.titulo));
    encabezado.eachCell((celda) => {
      celda.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      celda.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F5FBF' } };
      celda.alignment = { vertical: 'middle', wrapText: true };
    });
    const filaEncabezado = encabezado.number;

    for (const f of t.filas) ws.addRow(t.columnas.map((c) => valor(c, f[c.clave])));
    if (t.total) {
      const fila = ws.addRow(t.columnas.map((c) => valor(c, t.total[c.clave])));
      fila.font = { bold: true };
      fila.eachCell((celda) => { celda.border = { top: { style: 'medium' } }; });
    }
    if (!t.filas.length) ws.addRow(['(sin datos)']).font = { italic: true };

    // Formato y ancho de cada columna
    t.columnas.forEach((c, i) => {
      const col = ws.getColumn(i + 1);
      if (FORMATOS[c.tipo]) col.numFmt = FORMATOS[c.tipo];
      const largos = [c.titulo.length, ...t.filas.map((f) => String(f[c.clave] ?? '').length)];
      const ancho = c.tipo === 'fechahora' ? 17 : c.tipo === 'soles' ? 13 : Math.min(45, Math.max(...largos) + 2);
      col.width = Math.max(10, ancho);
    });
    // Las celdas de título no deben tomar el formato numérico
    for (let r = 1; r <= filaEncabezado; r++) ws.getRow(r).eachCell((celda) => { celda.numFmt = 'General'; });
    ws.views = [{ state: 'frozen', ySplit: filaEncabezado }];
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}

module.exports = { generarExcel };
