// Arma la aplicación web: archivos de la interfaz + API.
const path = require('path');
const express = require('express');
const auth = require('./auth');
const { ErrorUsuario } = require('./util');

function crearApp(db) {
  const app = express();
  app.disable('x-powered-by');

  // Cabeceras de seguridad: la página solo puede cargar archivos de este mismo servidor (sin internet).
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'");
    next();
  });

  app.use(express.static(path.join(__dirname, '..', 'public'), { index: 'index.html' }));
  app.use(express.json({ limit: '1mb' }));

  const api = express.Router();
  api.use(auth.cargarSesion(db));
  api.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    // Las operaciones que modifican datos deben enviarse como JSON (protección extra contra envíos falsos)
    if (req.method !== 'GET' && !req.is('application/json')) {
      return res.status(415).json({ error: 'Solicitud no válida.' });
    }
    next();
  });

  api.use('/auth', require('./rutas/auth')(db));
  api.use(auth.requiereLogin());
  // El rol "Limpieza" solo puede ver las habitaciones y marcar "Limpié la habitación X"
  api.use((req, res, next) => {
    if (req.usuario.rol !== 'limpieza') return next();
    const permitido = (req.method === 'GET' && req.path === '/habitaciones')
      || (req.method === 'POST' && /^\/habitaciones\/\d+\/limpia$/.test(req.path));
    if (!permitido) return res.status(403).json({ error: 'Su usuario (Limpieza) no tiene acceso a esta sección.' });
    next();
  });
  api.use('/usuarios', auth.requiereAdmin, require('./rutas/usuarios')(db));
  api.use('/bitacora', auth.requiereAdmin, require('./rutas/bitacora')(db));
  api.use('/habitaciones', require('./rutas/habitaciones')(db));
  api.use('/config', auth.requiereAdmin, require('./rutas/config')(db));
  api.use('/huespedes', require('./rutas/huespedes')(db));
  api.use('/estadias', require('./rutas/estadias')(db));
  api.use('/pagos', require('./rutas/pagos')(db));
  api.use('/caja', require('./rutas/caja')(db));
  api.use('/reportes', auth.requiereAdmin, require('./rutas/reportes')(db));
  api.use('/recuperacion', require('./rutas/recuperacion')(db));
  api.use('/tickets', require('./rutas/tickets')(db));
  api.use('/productos', require('./rutas/productos')(db));
  api.use('/ventas', require('./rutas/ventas')(db));
  api.use('/alertas', auth.requiereAdmin, require('./rutas/alertas')(db));
  api.use('/rondas', auth.requiereAdmin, require('./rutas/rondas')(db));
  api.use('/turnos', require('./rutas/turnos')(db));
  api.use('/notas', require('./rutas/notas')(db));

  api.use((req, res) => res.status(404).json({ error: 'No encontrado.' }));
  app.use('/api', api);

  // Manejador central de errores
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof ErrorUsuario) {
      return res.status(err.estado).json({ error: err.message, ...err.extra });
    }
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Datos enviados no válidos.' });
    }
    if (err.code === 'ERR_SQLITE_ERROR' && /UNIQUE/.test(err.message)) {
      return res.status(400).json({ error: 'Ese dato ya está registrado (no se puede repetir).' });
    }
    console.error(err);
    res.status(500).json({ error: 'Ocurrió un error inesperado. Intente de nuevo.' });
  });

  return app;
}

module.exports = { crearApp };
