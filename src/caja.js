// Totales de caja por método de pago (función pura, fácil de probar).
const METODOS = ['efectivo', 'yape', 'plin', 'tarjeta', 'transferencia'];

/**
 * pagos: [{ monto, metodo, anulado }]. Los anulados no cuentan.
 * Devuelve { porMetodo: { efectivo: { ingresos, devoluciones, neto, cantidad }, ... }, total, cantidad }
 */
function totalesPorMetodo(pagos) {
  const porMetodo = {};
  for (const m of METODOS) porMetodo[m] = { ingresos: 0, devoluciones: 0, neto: 0, cantidad: 0 };
  let total = 0;
  let cantidad = 0;
  for (const p of pagos) {
    if (p.anulado) continue;
    const t = porMetodo[p.metodo];
    if (p.monto >= 0) t.ingresos += p.monto;
    else t.devoluciones += -p.monto;
    t.neto += p.monto;
    t.cantidad += 1;
    total += p.monto;
    cantidad += 1;
  }
  return { porMetodo, total, cantidad };
}

module.exports = { METODOS, totalesPorMetodo };
