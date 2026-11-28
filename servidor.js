// Punto de arranque del sistema de recepción.
const os = require('os');
const db = require('./src/db').abrir();
const { crearApp } = require('./src/app');

const PUERTO = Number(process.env.PUERTO) || 3000;
const app = crearApp(db);

// Respaldo automático diario (y al arrancar, si el último tiene más de 24 horas)
require('./src/respaldos').programar(db);

// Revisiones automáticas cada minuto (habitaciones demoradas, respaldo atrasado, USB no conectado)
require('./src/vigilancia').programar(db);

// Limpia sesiones vencidas cada hora
setInterval(() => db.prepare('DELETE FROM sesiones WHERE expira < ?').run(Date.now()), 60 * 60 * 1000).unref();

function direccionesRed() {
  const dirs = [];
  for (const lista of Object.values(os.networkInterfaces())) {
    for (const i of lista || []) if (i.family === 'IPv4' && !i.internal) dirs.push(i.address);
  }
  return dirs;
}

const servidor = app.listen(PUERTO, '0.0.0.0', () => {
  console.log('==============================================');
  console.log('  SISTEMA DE RECEPCION - funcionando');
  console.log('==============================================');
  console.log(`  En esta PC:       http://localhost:${PUERTO}`);
  for (const ip of direccionesRed()) console.log(`  Desde otro equipo: http://${ip}:${PUERTO}`);
  console.log('');
  console.log('  NO cierre esta ventana mientras use el sistema.');
  console.log('==============================================');
});

servidor.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.log(`El sistema ya está abierto (el puerto ${PUERTO} está en uso). Puede cerrar esta ventana.`);
    process.exit(0);
  }
  throw e;
});

function apagar() {
  servidor.close();
  try { db.close(); } catch { /* ya cerrada */ }
  process.exit(0);
}
process.on('SIGINT', apagar);
process.on('SIGTERM', apagar);
