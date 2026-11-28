// Base de datos SQLite (incluida en Node, no requiere instalar nada).
// Las "migraciones" crean o actualizan las tablas. Cada fase del proyecto agrega las suyas.

const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');
const { ahora } = require('./tiempo');

const RUTA_POR_DEFECTO = path.join(__dirname, '..', 'datos', 'hotel.db');

const CONFIG_INICIAL = {
  nombre_hotel: 'Hotel',
  hora_checkout: '12:00',       // hora de salida (corte de noches)
  tolerancia_minutos: '30',     // minutos de tolerancia después de la hora de salida
  hora_madrugada: '06:00',      // si entra antes de esta hora, cuenta como la noche anterior
  carpeta_respaldos: '',        // carpeta para respaldos (USB, disco externo...)
  hora_respaldo: '23:00',       // hora del respaldo automático diario
  respaldos_a_guardar: '30',
};

const migraciones = [
  // 1) Fase 1: usuarios, sesiones, bitácora y configuración
  (db) => {
    db.exec(`
      CREATE TABLE usuarios (
        id INTEGER PRIMARY KEY,
        usuario TEXT NOT NULL UNIQUE COLLATE NOCASE,
        nombre TEXT NOT NULL,
        clave_hash TEXT NOT NULL,
        rol TEXT NOT NULL CHECK (rol IN ('admin', 'recepcion')),
        activo INTEGER NOT NULL DEFAULT 1,
        debe_cambiar_clave INTEGER NOT NULL DEFAULT 0,
        creado TEXT NOT NULL,
        ultimo_ingreso TEXT
      );

      CREATE TABLE sesiones (
        token_hash TEXT PRIMARY KEY,
        usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
        creada TEXT NOT NULL,
        expira INTEGER NOT NULL
      );

      CREATE TABLE bitacora (
        id INTEGER PRIMARY KEY,
        fecha TEXT NOT NULL,
        usuario_id INTEGER REFERENCES usuarios(id),
        accion TEXT NOT NULL,
        detalle TEXT,
        motivo TEXT
      );
      CREATE INDEX ix_bitacora_fecha ON bitacora(fecha);

      CREATE TABLE config (
        clave TEXT PRIMARY KEY,
        valor TEXT NOT NULL
      );
    `);

    const insertar = db.prepare('INSERT INTO config (clave, valor) VALUES (?, ?)');
    for (const [k, v] of Object.entries(CONFIG_INICIAL)) insertar.run(k, v);

    // Administrador por defecto: usuario "admin", contraseña "admin". Debe cambiarla al primer ingreso.
    db.prepare(`INSERT INTO usuarios (usuario, nombre, clave_hash, rol, debe_cambiar_clave, creado)
                VALUES ('admin', 'Administrador', ?, 'admin', 1, ?)`)
      .run(bcrypt.hashSync('admin', 10), ahora());
    db.prepare(`INSERT INTO bitacora (fecha, usuario_id, accion, detalle) VALUES (?, NULL, 'sistema', ?)`)
      .run(ahora(), 'Base de datos creada. Usuario admin por defecto.');
  },

  // 2) Fase 2: tipos de habitación y habitaciones. Precios en céntimos (6000 = S/ 60.00).
  (db) => {
    db.exec(`
      CREATE TABLE tipos_habitacion (
        id INTEGER PRIMARY KEY,
        nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,
        descripcion TEXT,
        capacidad INTEGER NOT NULL CHECK (capacidad >= 1),
        precio INTEGER NOT NULL CHECK (precio >= 0),
        activo INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE habitaciones (
        id INTEGER PRIMARY KEY,
        numero TEXT NOT NULL UNIQUE COLLATE NOCASE,
        piso INTEGER NOT NULL,
        tipo_id INTEGER NOT NULL REFERENCES tipos_habitacion(id),
        capacidad INTEGER NOT NULL CHECK (capacidad >= 1),
        precio INTEGER NOT NULL CHECK (precio >= 0),
        estado TEXT NOT NULL DEFAULT 'disponible'
          CHECK (estado IN ('disponible', 'ocupada', 'limpieza', 'mantenimiento')),
        nota_estado TEXT,
        estado_desde TEXT NOT NULL,
        activa INTEGER NOT NULL DEFAULT 1,
        notas TEXT
      );
    `);

    const tipo = db.prepare('INSERT INTO tipos_habitacion (nombre, descripcion, capacidad, precio) VALUES (?, ?, ?, ?)');
    const simple = tipo.run('Simple', '1 cama, armario, banca', 1, 6000).lastInsertRowid;
    const doble = tipo.run('Doble', '2 camas', 2, 9000).lastInsertRowid;
    const matri = tipo.run('Matrimonial', '1 cama de 2 plazas', 2, 8000).lastInsertRowid;

    const hab = db.prepare(`INSERT INTO habitaciones (numero, piso, tipo_id, capacidad, precio, estado_desde)
                            VALUES (?, 1, ?, ?, ?, ?)`);
    const t = ahora();
    for (let n = 101; n <= 122; n++) {
      if (n <= 112) hab.run(String(n), simple, 1, 6000, t);
      else if (n <= 120) hab.run(String(n), doble, 2, 9000, t);
      else hab.run(String(n), matri, 2, 8000, t);
    }
  },

  // 3) Fase 3: huéspedes, estadías (check-in / check-out), historial y pagos.
  (db) => {
    db.exec(`
      CREATE TABLE huespedes (
        id INTEGER PRIMARY KEY,
        nombre TEXT NOT NULL,
        nombre_busqueda TEXT NOT NULL,          -- nombre sin tildes y en minúsculas, para buscar
        tipo_doc TEXT NOT NULL CHECK (tipo_doc IN ('DNI', 'PASAPORTE', 'CE')),
        num_doc TEXT NOT NULL,
        nacionalidad TEXT,
        telefono TEXT,
        correo TEXT,
        procedencia TEXT,
        notas TEXT,
        creado TEXT NOT NULL,
        actualizado TEXT NOT NULL,
        UNIQUE (tipo_doc, num_doc)
      );
      CREATE INDEX ix_huespedes_nombre ON huespedes(nombre_busqueda);
      CREATE INDEX ix_huespedes_doc ON huespedes(num_doc);

      CREATE TABLE estadias (
        id INTEGER PRIMARY KEY,
        huesped_id INTEGER NOT NULL REFERENCES huespedes(id),     -- titular
        habitacion_id INTEGER NOT NULL REFERENCES habitaciones(id), -- habitación actual
        personas INTEGER NOT NULL CHECK (personas >= 1),
        entrada TEXT NOT NULL,              -- fecha y hora real del check-in
        noche_inicio TEXT NOT NULL,         -- fecha de la primera noche que se cobra
        salida_prevista TEXT NOT NULL,      -- fecha prevista de salida
        salida TEXT,                        -- fecha y hora real del check-out
        estado TEXT NOT NULL DEFAULT 'activa' CHECK (estado IN ('activa', 'cerrada', 'anulada')),
        noches INTEGER,
        total_calculado INTEGER,            -- lo que calculó el sistema (céntimos)
        ajuste INTEGER NOT NULL DEFAULT 0,  -- ajuste manual (+/-) en céntimos
        motivo_ajuste TEXT,
        total INTEGER,                      -- total final cobrado
        notas TEXT,
        usuario_entrada INTEGER REFERENCES usuarios(id),
        usuario_salida INTEGER REFERENCES usuarios(id),
        motivo_anulacion TEXT
      );
      -- Una habitación solo puede tener una estadía activa a la vez
      CREATE UNIQUE INDEX ux_estadia_activa_hab ON estadias(habitacion_id) WHERE estado = 'activa';
      CREATE INDEX ix_estadias_estado ON estadias(estado);
      CREATE INDEX ix_estadias_entrada ON estadias(entrada);
      CREATE INDEX ix_estadias_salida ON estadias(salida);

      -- Acompañantes de cada estadía
      CREATE TABLE estadia_acompanantes (
        estadia_id INTEGER NOT NULL REFERENCES estadias(id),
        huesped_id INTEGER NOT NULL REFERENCES huespedes(id),
        PRIMARY KEY (estadia_id, huesped_id)
      );

      -- Tramos: cada habitación (y tarifa) que usó la estadía. Se agrega uno por cada cambio de habitación.
      CREATE TABLE estadia_tramos (
        id INTEGER PRIMARY KEY,
        estadia_id INTEGER NOT NULL REFERENCES estadias(id),
        habitacion_id INTEGER NOT NULL REFERENCES habitaciones(id),
        tarifa INTEGER NOT NULL,            -- precio por noche guardado al momento (céntimos)
        desde_noche TEXT NOT NULL,          -- primera noche de este tramo
        fecha TEXT NOT NULL,
        usuario_id INTEGER REFERENCES usuarios(id)
      );

      -- Historial: check-in, extensiones, cambios de habitación, check-out, anulaciones
      CREATE TABLE estadia_movimientos (
        id INTEGER PRIMARY KEY,
        estadia_id INTEGER NOT NULL REFERENCES estadias(id),
        tipo TEXT NOT NULL,
        fecha TEXT NOT NULL,
        usuario_id INTEGER REFERENCES usuarios(id),
        detalle TEXT,
        motivo TEXT
      );

      CREATE TABLE pagos (
        id INTEGER PRIMARY KEY,
        estadia_id INTEGER NOT NULL REFERENCES estadias(id),
        fecha TEXT NOT NULL,
        usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
        monto INTEGER NOT NULL,             -- céntimos; negativo = devolución al huésped
        metodo TEXT NOT NULL CHECK (metodo IN ('efectivo', 'yape', 'plin', 'tarjeta', 'transferencia')),
        concepto TEXT NOT NULL CHECK (concepto IN ('adelanto', 'pago', 'devolucion')),
        referencia TEXT,                    -- n.º de operación, voucher, etc.
        anulado INTEGER NOT NULL DEFAULT 0,
        anulado_por INTEGER REFERENCES usuarios(id),
        anulado_fecha TEXT,
        motivo_anulacion TEXT,
        cierre_id INTEGER                   -- cierre de caja al que pertenece (Fase 4)
      );
      CREATE INDEX ix_pagos_estadia ON pagos(estadia_id);
      CREATE INDEX ix_pagos_fecha ON pagos(fecha);
      CREATE INDEX ix_pagos_usuario ON pagos(usuario_id);
    `);
  },

  // 4) Fase 4: cierres de caja
  (db) => {
    db.exec(`
      CREATE TABLE cierres_caja (
        id INTEGER PRIMARY KEY,
        usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
        fecha TEXT NOT NULL,                -- cuándo se hizo el cierre
        desde TEXT,                         -- primer pago incluido
        hasta TEXT,                         -- último pago incluido
        cantidad_pagos INTEGER NOT NULL,
        totales TEXT NOT NULL,              -- JSON: por método { ingresos, devoluciones, neto }
        total INTEGER NOT NULL,             -- neto de todos los métodos (céntimos)
        efectivo_esperado INTEGER NOT NULL,
        efectivo_contado INTEGER NOT NULL,
        diferencia INTEGER NOT NULL,        -- contado − esperado
        observacion TEXT
      );
      CREATE INDEX ix_cierres_fecha ON cierres_caja(fecha);
      CREATE INDEX ix_pagos_cierre ON pagos(cierre_id);
    `);
  },

  // 5) Fase 6: datos del último respaldo
  (db) => {
    const insertar = db.prepare('INSERT OR IGNORE INTO config (clave, valor) VALUES (?, ?)');
    for (const k of ['ultimo_respaldo', 'ultimo_respaldo_auto', 'ultimo_respaldo_archivo', 'ultimo_respaldo_error']) insertar.run(k, '');
  },

  // 6) v1.1 Fase 1: alertas, solicitudes de mantenimiento, autorizaciones y código de recuperación
  (db) => {
    db.exec(`
      CREATE TABLE alertas (
        id INTEGER PRIMARY KEY,
        fecha TEXT NOT NULL,
        tipo TEXT NOT NULL,
        gravedad TEXT NOT NULL CHECK (gravedad IN ('alta', 'media', 'baja')),
        titulo TEXT NOT NULL,
        detalle TEXT,
        usuario_id INTEGER REFERENCES usuarios(id),       -- quién hizo la operación
        habitacion_id INTEGER REFERENCES habitaciones(id),
        estadia_id INTEGER REFERENCES estadias(id),
        referencia TEXT,                                  -- evita repetir la misma alerta automática
        revisada INTEGER NOT NULL DEFAULT 0,
        revisada_por INTEGER REFERENCES usuarios(id),
        revisada_fecha TEXT,
        comentario TEXT
      );
      CREATE INDEX ix_alertas_fecha ON alertas(fecha);
      CREATE INDEX ix_alertas_revisada ON alertas(revisada);
      CREATE UNIQUE INDEX ux_alertas_referencia ON alertas(referencia) WHERE referencia IS NOT NULL;

      CREATE TABLE solicitudes_mantenimiento (
        id INTEGER PRIMARY KEY,
        habitacion_id INTEGER NOT NULL REFERENCES habitaciones(id),
        motivo TEXT NOT NULL,
        fecha TEXT NOT NULL,
        solicitado_por INTEGER NOT NULL REFERENCES usuarios(id),
        estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'aprobada', 'rechazada')),
        resuelto_por INTEGER REFERENCES usuarios(id),
        resuelto_fecha TEXT,
        comentario TEXT
      );
      CREATE INDEX ix_solicitudes_estado ON solicitudes_mantenimiento(estado);

      ALTER TABLE estadias ADD COLUMN autorizado_por INTEGER REFERENCES usuarios(id);
    `);
    const insertar = db.prepare('INSERT OR IGNORE INTO config (clave, valor) VALUES (?, ?)');
    const valores = {
      codigo_recuperacion_hash: '',     // vacío = el admin aún no generó su código
      dias_checkout_anticipado: '1',    // alerta si sale N días o más antes de lo previsto
      horas_max_limpieza: '3',
      horas_max_mantenimiento: '48',
      horario_alertas_activo: '0',      // el hotel atiende 24 h: desactivado
      horario_desde: '07:00',
      horario_hasta: '23:00',
    };
    for (const [k, v] of Object.entries(valores)) insertar.run(k, v);
  },

  // 7) v1.1 Fase 2: tickets numerados (correlativos, nunca se borran)
  (db) => {
    db.exec(`
      CREATE TABLE tickets (
        numero INTEGER PRIMARY KEY,         -- correlativo: 1, 2, 3... (sin saltos)
        tipo TEXT NOT NULL CHECK (tipo IN ('checkin', 'checkout')),
        estadia_id INTEGER NOT NULL REFERENCES estadias(id),
        fecha TEXT NOT NULL,
        usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
        contenido TEXT NOT NULL,            -- JSON: lo que se imprimió (no cambia aunque cambien los datos)
        anulado INTEGER NOT NULL DEFAULT 0,
        anulado_por INTEGER REFERENCES usuarios(id),
        anulado_fecha TEXT,
        motivo_anulacion TEXT,
        reimpresiones INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX ix_tickets_estadia ON tickets(estadia_id);
      CREATE INDEX ix_tickets_fecha ON tickets(fecha);
    `);
    const insertar = db.prepare('INSERT OR IGNORE INTO config (clave, valor) VALUES (?, ?)');
    const valores = {
      ticket_formato: '80mm',          // '80mm' (ticketera) o 'a4' (impresora normal)
      ticket_imprimir_auto: '1',       // abrir la impresión al terminar el check-in / check-out
      ticket_encabezado: '',           // dirección, teléfono, RUC... (una línea por renglón)
      ticket_pie: 'Gracias por su visita',
    };
    for (const [k, v] of Object.entries(valores)) insertar.run(k, v);
  },

  // 8) v1.1 Fase 3: productos, ventas (consumos), inventario. Los pagos pueden ser de una venta sin estadía.
  (db) => {
    const antes = db.prepare('SELECT COUNT(*) n, COALESCE(SUM(monto), 0) s FROM pagos').get();
    migracion8(db);
    const despues = db.prepare('SELECT COUNT(*) n, COALESCE(SUM(monto), 0) s FROM pagos').get();
    if (antes.n !== despues.n || antes.s !== despues.s) {
      throw new Error('La copia de los pagos no coincide. No se cambió nada.'); // la transacción se deshace
    }
  },

  // 9) v1.1 Fase 4: rol "limpieza", registro de limpiezas y rondas de control.
  //    Para aceptar el rol nuevo se reconstruye la tabla de usuarios (copiando todo).
  Object.assign((db) => {
    const antes = db.prepare('SELECT COUNT(*) n FROM usuarios').get().n;
    db.exec(`
      CREATE TABLE usuarios_nueva (
        id INTEGER PRIMARY KEY,
        usuario TEXT NOT NULL UNIQUE COLLATE NOCASE,
        nombre TEXT NOT NULL,
        clave_hash TEXT NOT NULL,
        rol TEXT NOT NULL CHECK (rol IN ('admin', 'recepcion', 'limpieza')),
        activo INTEGER NOT NULL DEFAULT 1,
        debe_cambiar_clave INTEGER NOT NULL DEFAULT 0,
        creado TEXT NOT NULL,
        ultimo_ingreso TEXT
      );
      INSERT INTO usuarios_nueva SELECT id, usuario, nombre, clave_hash, rol, activo, debe_cambiar_clave, creado, ultimo_ingreso FROM usuarios;
      DROP TABLE usuarios;
      ALTER TABLE usuarios_nueva RENAME TO usuarios;

      CREATE TABLE limpiezas (
        id INTEGER PRIMARY KEY,
        habitacion_id INTEGER NOT NULL REFERENCES habitaciones(id),
        fecha TEXT NOT NULL,
        usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
        estado_anterior TEXT NOT NULL,
        con_estadia INTEGER NOT NULL      -- 1 = hubo check-out / cambio de habitación (o está ocupada); 0 = sospechoso
      );
      CREATE INDEX ix_limpiezas_hab ON limpiezas(habitacion_id, fecha);

      CREATE TABLE rondas (
        id INTEGER PRIMARY KEY,
        fecha TEXT NOT NULL,
        usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
        nota TEXT
      );
      CREATE TABLE ronda_items (
        ronda_id INTEGER NOT NULL REFERENCES rondas(id),
        habitacion_id INTEGER NOT NULL REFERENCES habitaciones(id),
        real TEXT NOT NULL CHECK (real IN ('ocupada', 'vacia')),
        sistema TEXT NOT NULL,             -- estado en el tablero en ese momento
        coincide INTEGER NOT NULL,
        PRIMARY KEY (ronda_id, habitacion_id)
      );
    `);
    if (db.prepare('SELECT COUNT(*) n FROM usuarios').get().n !== antes) throw new Error('La copia de usuarios no coincide. No se cambió nada.');
    const rotas = db.prepare('PRAGMA foreign_key_check').all();
    if (rotas.length) throw new Error(`Referencias rotas al actualizar (${rotas.length}). No se cambió nada.`);
  }, { desactivarFK: true }),

  // 10) v1.1 Fase 5: turnos con fondo de caja y cuaderno de novedades
  (db) => {
    db.exec(`
      CREATE TABLE turnos (
        id INTEGER PRIMARY KEY,
        usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
        inicio TEXT NOT NULL,
        fondo_esperado INTEGER NOT NULL,     -- fondo configurado por el dueño (céntimos)
        fondo_contado INTEGER NOT NULL,      -- lo que la recepcionista contó al recibir
        diferencia INTEGER NOT NULL,
        observacion TEXT,
        fin TEXT,
        cierre_id INTEGER REFERENCES cierres_caja(id)
      );
      CREATE INDEX ix_turnos_usuario ON turnos(usuario_id, fin);

      ALTER TABLE cierres_caja ADD COLUMN fondo INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE cierres_caja ADD COLUMN turno_id INTEGER REFERENCES turnos(id);

      CREATE TABLE notas (
        id INTEGER PRIMARY KEY,
        fecha TEXT NOT NULL,
        usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
        texto TEXT NOT NULL,
        prioridad TEXT NOT NULL DEFAULT 'normal' CHECK (prioridad IN ('normal', 'urgente')),
        habitacion_id INTEGER REFERENCES habitaciones(id),
        huesped_id INTEGER REFERENCES huespedes(id),
        estado TEXT NOT NULL DEFAULT 'abierta' CHECK (estado IN ('abierta', 'resuelta')),
        resuelta_por INTEGER REFERENCES usuarios(id),
        resuelta_fecha TEXT,
        comentario TEXT
      );
      CREATE INDEX ix_notas_estado ON notas(estado);
      CREATE TABLE notas_lecturas (
        nota_id INTEGER NOT NULL REFERENCES notas(id),
        usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
        fecha TEXT NOT NULL,
        PRIMARY KEY (nota_id, usuario_id)
      );
    `);
    db.prepare("INSERT OR IGNORE INTO config (clave, valor) VALUES ('fondo_caja', '0')").run();
  },
];

function migracion8(db) {
    db.exec(`
      CREATE TABLE productos (
        id INTEGER PRIMARY KEY,
        nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,
        categoria TEXT NOT NULL CHECK (categoria IN ('bebidas', 'snacks', 'aseo', 'otros')),
        precio INTEGER NOT NULL CHECK (precio >= 0),
        costo INTEGER,                        -- último costo unitario (opcional, para calcular ganancia)
        stock INTEGER NOT NULL DEFAULT 0,
        stock_minimo INTEGER NOT NULL DEFAULT 0,
        icono TEXT,                           -- un emoji (opcional)
        foto TEXT,                            -- imagen pequeña en formato data: (opcional)
        activo INTEGER NOT NULL DEFAULT 1,
        creado TEXT NOT NULL
      );

      CREATE TABLE ventas (
        id INTEGER PRIMARY KEY,
        fecha TEXT NOT NULL,
        usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
        estadia_id INTEGER REFERENCES estadias(id),   -- NULL = venta rápida (no alojado)
        modo TEXT NOT NULL CHECK (modo IN ('habitacion', 'inmediato')), -- cargado a la habitación o cobrado al momento
        cliente TEXT,
        total INTEGER NOT NULL,
        anulada INTEGER NOT NULL DEFAULT 0,
        anulada_por INTEGER REFERENCES usuarios(id),
        anulada_fecha TEXT,
        motivo_anulacion TEXT
      );
      CREATE INDEX ix_ventas_estadia ON ventas(estadia_id);
      CREATE INDEX ix_ventas_fecha ON ventas(fecha);

      CREATE TABLE venta_items (
        id INTEGER PRIMARY KEY,
        venta_id INTEGER NOT NULL REFERENCES ventas(id),
        producto_id INTEGER NOT NULL REFERENCES productos(id),
        nombre TEXT NOT NULL,                 -- copia del nombre y precio al momento de la venta
        precio INTEGER NOT NULL,
        costo INTEGER,
        cantidad INTEGER NOT NULL CHECK (cantidad > 0),
        subtotal INTEGER NOT NULL
      );
      CREATE INDEX ix_venta_items_venta ON venta_items(venta_id);

      CREATE TABLE movimientos_stock (
        id INTEGER PRIMARY KEY,
        fecha TEXT NOT NULL,
        producto_id INTEGER NOT NULL REFERENCES productos(id),
        tipo TEXT NOT NULL CHECK (tipo IN ('venta', 'anulacion', 'ingreso', 'conteo')),
        cantidad INTEGER NOT NULL,            -- + entra, − sale
        stock_resultante INTEGER NOT NULL,
        costo_unitario INTEGER,
        usuario_id INTEGER REFERENCES usuarios(id),
        referencia_id INTEGER,                -- venta o conteo relacionado
        nota TEXT
      );
      CREATE INDEX ix_mov_stock_producto ON movimientos_stock(producto_id);

      CREATE TABLE conteos (
        id INTEGER PRIMARY KEY,
        fecha TEXT NOT NULL,
        usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
        nota TEXT
      );
      CREATE TABLE conteo_items (
        conteo_id INTEGER NOT NULL REFERENCES conteos(id),
        producto_id INTEGER NOT NULL REFERENCES productos(id),
        esperado INTEGER NOT NULL,
        contado INTEGER NOT NULL,
        diferencia INTEGER NOT NULL,
        PRIMARY KEY (conteo_id, producto_id)
      );

      -- Pagos: ahora pueden pertenecer a una venta de consumos (sin estadía) y tienen el concepto "consumo".
      -- SQLite no permite cambiar estas reglas en una tabla existente: se crea la nueva, se copian TODOS los datos y se reemplaza.
      CREATE TABLE pagos_nueva (
        id INTEGER PRIMARY KEY,
        estadia_id INTEGER REFERENCES estadias(id),
        venta_id INTEGER REFERENCES ventas(id),
        fecha TEXT NOT NULL,
        usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
        monto INTEGER NOT NULL,
        metodo TEXT NOT NULL CHECK (metodo IN ('efectivo', 'yape', 'plin', 'tarjeta', 'transferencia')),
        concepto TEXT NOT NULL CHECK (concepto IN ('adelanto', 'pago', 'devolucion', 'consumo')),
        referencia TEXT,
        anulado INTEGER NOT NULL DEFAULT 0,
        anulado_por INTEGER REFERENCES usuarios(id),
        anulado_fecha TEXT,
        motivo_anulacion TEXT,
        cierre_id INTEGER,
        CHECK (estadia_id IS NOT NULL OR venta_id IS NOT NULL)
      );
      INSERT INTO pagos_nueva (id, estadia_id, fecha, usuario_id, monto, metodo, concepto, referencia, anulado, anulado_por, anulado_fecha, motivo_anulacion, cierre_id)
        SELECT id, estadia_id, fecha, usuario_id, monto, metodo, concepto, referencia, anulado, anulado_por, anulado_fecha, motivo_anulacion, cierre_id FROM pagos;
      DROP TABLE pagos;
      ALTER TABLE pagos_nueva RENAME TO pagos;
      CREATE INDEX ix_pagos_estadia ON pagos(estadia_id);
      CREATE INDEX ix_pagos_fecha ON pagos(fecha);
      CREATE INDEX ix_pagos_usuario ON pagos(usuario_id);
      CREATE INDEX ix_pagos_cierre ON pagos(cierre_id);
      CREATE INDEX ix_pagos_venta ON pagos(venta_id);
    `);
}

/** Antes de actualizar la base de datos, guarda una copia completa (por si algo sale mal). */
function respaldarAntesDeMigrar(db, ruta, version) {
  const carpeta = path.dirname(ruta);
  const marca = ahora().replace(/[: ]/g, '-');
  const destino = path.join(carpeta, `antes-de-actualizar_v${version}_${marca}.db`);
  db.exec(`VACUUM INTO '${destino.replace(/'/g, "''")}'`);
  console.log(`Respaldo antes de actualizar la base de datos: ${destino}`);
  // Se guardan solo las últimas 10 copias de este tipo
  const viejas = fs.readdirSync(carpeta).filter((f) => /^antes-de-actualizar_v\d+_.+\.db$/.test(f)).sort().reverse().slice(10);
  for (const f of viejas) { try { fs.unlinkSync(path.join(carpeta, f)); } catch { /* en uso */ } }
  return destino;
}

function migrar(db, hasta = migraciones.length) {
  const version = db.prepare('PRAGMA user_version').get().user_version;
  for (let i = version; i < hasta; i++) {
    const m = migraciones[i];
    // Algunas migraciones reconstruyen tablas a las que otras apuntan: se desactiva el control de
    // referencias solo durante esa migración (la propia migración verifica que no quede nada roto).
    if (m.desactivarFK) db.exec('PRAGMA foreign_keys = OFF');
    db.exec('BEGIN');
    try {
      m(db);
      db.exec(`PRAGMA user_version = ${i + 1}`);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    } finally {
      if (m.desactivarFK) db.exec('PRAGMA foreign_keys = ON');
    }
  }
}

/** Abre la base de datos y la actualiza. hastaVersion solo se usa en las pruebas automáticas. */
function abrir(ruta = process.env.HOTEL_DB || RUTA_POR_DEFECTO, { hastaVersion = migraciones.length } = {}) {
  if (ruta !== ':memory:') fs.mkdirSync(path.dirname(ruta), { recursive: true });
  const db = new DatabaseSync(ruta);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  const version = db.prepare('PRAGMA user_version').get().user_version;
  if (ruta !== ':memory:' && version > 0 && version < hastaVersion) respaldarAntesDeMigrar(db, ruta, version);
  migrar(db, hastaVersion);
  return db;
}

function leerConfig(db) {
  const conf = {};
  for (const f of db.prepare('SELECT clave, valor FROM config').all()) conf[f.clave] = f.valor;
  return conf;
}

module.exports = { abrir, leerConfig, RUTA_POR_DEFECTO, VERSION_ACTUAL: migraciones.length };
