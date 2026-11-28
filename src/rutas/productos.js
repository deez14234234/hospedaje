// Productos e inventario. Ver productos: todos. Crear, editar, ingresar mercadería y contar stock: solo admin.
const express = require('express');
const auth = require('../auth');
const { registrar } = require('../bitacora');
const { crearAlerta } = require('../alertas');
const { ruta, texto, entero, centimos, ErrorUsuario, transaccion } = require('../util');
const { ahora } = require('../tiempo');

const CATEGORIAS = { bebidas: 'Bebidas', snacks: 'Snacks', aseo: 'Aseo', otros: 'Otros' };
const soles = (c) => `S/ ${(c / 100).toFixed(2)}`;

function rutasProductos(db) {
  const r = express.Router();

  const buscar = (id) => {
    const p = db.prepare('SELECT * FROM productos WHERE id = ?').get(Number(id));
    if (!p) throw new ErrorUsuario('Producto no encontrado.', 404);
    return p;
  };
  const insertarMov = db.prepare(`INSERT INTO movimientos_stock (fecha, producto_id, tipo, cantidad, stock_resultante, costo_unitario, usuario_id, referencia_id, nota)
                                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);

  function leer(body) {
    const categoria = String(body.categoria || '');
    if (!CATEGORIAS[categoria]) throw new ErrorUsuario('Elija una categoría: bebidas, snacks, aseo u otros.');
    const foto = body.foto ? String(body.foto) : null;
    if (foto && (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(foto) || foto.length > 200000)) {
      throw new ErrorUsuario('La foto no es válida o es muy grande.');
    }
    return {
      nombre: texto(body.nombre, 'Nombre', { requerido: true, max: 60 }),
      categoria,
      precio: centimos(body.precio, 'Precio de venta', { min: 0, max: 10000 }),
      costo: body.costo === '' || body.costo === undefined || body.costo === null ? null : centimos(body.costo, 'Costo', { min: 0, max: 10000 }),
      stock_minimo: entero(body.stock_minimo ?? 0, 'Stock mínimo', { min: 0, max: 100000 }),
      icono: texto(body.icono, 'Ícono', { max: 8 }),
      foto,
      activo: body.activo === undefined ? 1 : (body.activo ? 1 : 0),
    };
  }

  const columnas = (admin) => `id, nombre, categoria, precio, ${admin ? 'costo,' : ''} stock, stock_minimo, icono, foto, activo`;

  r.get('/', ruta((req, res) => {
    const admin = req.usuario.rol === 'admin';
    const todos = admin && req.query.todos === '1';
    res.json(db.prepare(`SELECT ${columnas(admin)} FROM productos ${todos ? '' : 'WHERE activo = 1'} ORDER BY categoria, nombre`).all());
  }));

  // Los más vendidos de los últimos 30 días (fila de acceso rápido en la venta)
  r.get('/mas-vendidos', ruta((req, res) => {
    const desde = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    res.json(db.prepare(`
      SELECT p.id FROM venta_items vi JOIN ventas v ON v.id = vi.venta_id JOIN productos p ON p.id = vi.producto_id
      WHERE v.anulada = 0 AND v.fecha >= ? AND p.activo = 1
      GROUP BY p.id ORDER BY SUM(vi.cantidad) DESC LIMIT 8`).all(`${desde} 00:00:00`).map((x) => x.id));
  }));

  r.post('/', auth.requiereAdmin, ruta((req, res) => {
    const p = leer(req.body);
    const stockInicial = entero(req.body.stock ?? 0, 'Stock inicial', { min: 0, max: 100000 });
    if (db.prepare('SELECT 1 FROM productos WHERE nombre = ?').get(p.nombre)) throw new ErrorUsuario(`Ya existe un producto llamado "${p.nombre}".`);
    const t = ahora();
    const id = transaccion(db, () => {
      const info = db.prepare(`INSERT INTO productos (nombre, categoria, precio, costo, stock, stock_minimo, icono, foto, activo, creado)
                               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(p.nombre, p.categoria, p.precio, p.costo, stockInicial, p.stock_minimo, p.icono, p.foto, p.activo, t);
      const pid = Number(info.lastInsertRowid);
      if (stockInicial) insertarMov.run(t, pid, 'ingreso', stockInicial, stockInicial, p.costo, req.usuario.id, null, 'Stock inicial');
      registrar(db, req.usuario.id, 'producto_crear', `${p.nombre} (${CATEGORIAS[p.categoria]}) · ${soles(p.precio)} · stock ${stockInicial}`);
      return pid;
    });
    res.json({ ok: true, id });
  }));

  r.put('/:id', auth.requiereAdmin, ruta((req, res) => {
    const antes = buscar(req.params.id);
    const p = leer(req.body);
    if (db.prepare('SELECT 1 FROM productos WHERE nombre = ? AND id <> ?').get(p.nombre, antes.id)) throw new ErrorUsuario(`Ya existe un producto llamado "${p.nombre}".`);
    const cambios = [];
    if (p.nombre !== antes.nombre) cambios.push(`nombre: "${antes.nombre}" → "${p.nombre}"`);
    if (p.precio !== antes.precio) cambios.push(`precio: ${soles(antes.precio)} → ${soles(p.precio)}`);
    if ((p.costo ?? null) !== (antes.costo ?? null)) cambios.push('costo');
    if (p.categoria !== antes.categoria) cambios.push(`categoría: ${CATEGORIAS[antes.categoria]} → ${CATEGORIAS[p.categoria]}`);
    if (p.stock_minimo !== antes.stock_minimo) cambios.push(`stock mínimo: ${antes.stock_minimo} → ${p.stock_minimo}`);
    if (p.activo !== antes.activo) cambios.push(p.activo ? 'reactivado' : 'desactivado');
    if ((p.icono || '') !== (antes.icono || '') || (p.foto || '') !== (antes.foto || '')) cambios.push('imagen');
    db.prepare('UPDATE productos SET nombre = ?, categoria = ?, precio = ?, costo = ?, stock_minimo = ?, icono = ?, foto = ?, activo = ? WHERE id = ?')
      .run(p.nombre, p.categoria, p.precio, p.costo, p.stock_minimo, p.icono, p.foto, p.activo, antes.id);
    if (cambios.length) registrar(db, req.usuario.id, 'producto_editar', `${antes.nombre}: ${cambios.join(', ')}`);
    res.json({ ok: true });
  }));

  // Ingreso de mercadería
  r.post('/:id/ingreso', auth.requiereAdmin, ruta((req, res) => {
    const p = buscar(req.params.id);
    const cantidad = entero(req.body.cantidad, 'Cantidad', { min: 1, max: 100000 });
    const costo = req.body.costo === '' || req.body.costo === undefined || req.body.costo === null ? null : centimos(req.body.costo, 'Costo unitario', { min: 0, max: 10000 });
    const nota = texto(req.body.nota, 'Nota', { max: 200 });
    const t = ahora();
    const nuevo = p.stock + cantidad;
    transaccion(db, () => {
      db.prepare('UPDATE productos SET stock = ?, costo = COALESCE(?, costo) WHERE id = ?').run(nuevo, costo, p.id);
      insertarMov.run(t, p.id, 'ingreso', cantidad, nuevo, costo, req.usuario.id, null, nota);
      registrar(db, req.usuario.id, 'inventario_ingreso', `${p.nombre}: +${cantidad} (stock ${p.stock} → ${nuevo})${costo !== null ? ` · costo ${soles(costo)} c/u` : ''}`, nota);
    });
    res.json({ ok: true, stock: nuevo });
  }));

  r.get('/movimientos', auth.requiereAdmin, ruta((req, res) => {
    const pid = Number(req.query.producto_id) || 0;
    res.json(db.prepare(`
      SELECT m.*, p.nombre AS producto, u.nombre AS usuario FROM movimientos_stock m
      JOIN productos p ON p.id = m.producto_id LEFT JOIN usuarios u ON u.id = m.usuario_id
      ${pid ? 'WHERE m.producto_id = ?' : ''} ORDER BY m.id DESC LIMIT 300`).all(...(pid ? [pid] : [])));
  }));

  // Conteo físico: el admin anota lo que hay en la realidad. Las diferencias se guardan como alerta.
  r.post('/conteos', auth.requiereAdmin, ruta((req, res) => {
    const items = (Array.isArray(req.body.items) ? req.body.items : [])
      .filter((x) => x && x.contado !== '' && x.contado !== null && x.contado !== undefined);
    if (!items.length) throw new ErrorUsuario('Anote la cantidad contada de al menos un producto.');
    const nota = texto(req.body.nota, 'Nota', { max: 300 });
    const t = ahora();
    const resultado = transaccion(db, () => {
      const cid = Number(db.prepare('INSERT INTO conteos (fecha, usuario_id, nota) VALUES (?, ?, ?)').run(t, req.usuario.id, nota).lastInsertRowid);
      const diferencias = [];
      for (const x of items) {
        const p = buscar(x.producto_id);
        const contado = entero(x.contado, `Cantidad contada de ${p.nombre}`, { min: 0, max: 100000 });
        const dif = contado - p.stock;
        db.prepare('INSERT INTO conteo_items (conteo_id, producto_id, esperado, contado, diferencia) VALUES (?, ?, ?, ?, ?)').run(cid, p.id, p.stock, contado, dif);
        if (dif !== 0) {
          db.prepare('UPDATE productos SET stock = ? WHERE id = ?').run(contado, p.id);
          insertarMov.run(t, p.id, 'conteo', dif, contado, null, req.usuario.id, cid, `Conteo #${cid}: esperado ${p.stock}, contado ${contado}`);
          diferencias.push({ nombre: p.nombre, esperado: p.stock, contado, diferencia: dif, valor: dif * (p.costo ?? p.precio) });
        }
      }
      const resumen = diferencias.map((d) => `${d.nombre}: esperado ${d.esperado}, contado ${d.contado} (${d.diferencia > 0 ? '+' : ''}${d.diferencia})`).join('; ');
      registrar(db, req.usuario.id, 'inventario_conteo', `Conteo #${cid}: ${items.length} producto(s) contados${diferencias.length ? ` · diferencias: ${resumen}` : ' · sin diferencias'}`, nota);
      if (diferencias.length) {
        const faltan = diferencias.some((d) => d.diferencia < 0);
        crearAlerta(db, {
          tipo: 'inventario_diferencia', gravedad: faltan ? 'alta' : 'media',
          detalle: `Conteo #${cid}: ${resumen}`, usuarioId: req.usuario.id,
        });
      }
      return { id: cid, diferencias };
    });
    res.json({ ok: true, ...resultado });
  }));

  r.get('/conteos', auth.requiereAdmin, ruta((req, res) => {
    const conteos = db.prepare('SELECT c.*, u.nombre AS usuario FROM conteos c JOIN usuarios u ON u.id = c.usuario_id ORDER BY c.id DESC LIMIT 50').all();
    for (const c of conteos) {
      c.items = db.prepare('SELECT ci.*, p.nombre FROM conteo_items ci JOIN productos p ON p.id = ci.producto_id WHERE ci.conteo_id = ? ORDER BY p.nombre').all(c.id);
    }
    res.json(conteos);
  }));

  return r;
}

module.exports = rutasProductos;
module.exports.CATEGORIAS = CATEGORIAS;
