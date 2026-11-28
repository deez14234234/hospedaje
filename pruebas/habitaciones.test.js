// Pruebas de la Fase 2: habitaciones, tipos, precios, estados y configuración.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { levantar } = require('./ayuda');

let s, admin, recep;

before(async () => {
  s = await levantar();
  admin = await s.admin();
  recep = await s.recepcionista(admin);
});
after(() => s.cerrar());

test('se crean las 22 habitaciones iniciales con sus tipos y precios', async () => {
  const { cuerpo: habs } = await recep('GET', '/api/habitaciones');
  assert.strictEqual(habs.length, 22);
  const por = (tipo) => habs.filter((x) => x.tipo === tipo);
  assert.strictEqual(por('Simple').length, 12);
  assert.strictEqual(por('Doble').length, 8);
  assert.strictEqual(por('Matrimonial').length, 2);
  assert.ok(por('Simple').every((x) => x.capacidad === 1 && x.precio === 6000));
  assert.ok(por('Doble').every((x) => x.capacidad === 2 && x.precio === 9000));
  assert.ok(por('Matrimonial').every((x) => x.capacidad === 2 && x.precio === 8000));
  assert.deepStrictEqual([habs[0].numero, habs[21].numero], ['101', '122']);
  assert.ok(habs.every((x) => x.estado === 'disponible'));
});

test('la recepcionista no puede cambiar precios ni habitaciones', async () => {
  const { cuerpo: habs } = await recep('GET', '/api/habitaciones');
  const x = habs[0];
  let r = await recep('PUT', `/api/habitaciones/${x.id}`, { ...x, precio: 1 });
  assert.strictEqual(r.estado, 403);
  r = await recep('PUT', '/api/habitaciones/tipos/1', { nombre: 'Simple', capacidad: 1, precio: 1 });
  assert.strictEqual(r.estado, 403);
  r = await recep('PUT', '/api/config', { tolerancia_minutos: 999 });
  assert.strictEqual(r.estado, 403);
});

test('el admin edita número, piso, tipo, capacidad y precio', async () => {
  const { cuerpo: habs } = await admin('GET', '/api/habitaciones');
  const x = habs.find((y) => y.numero === '122');
  let r = await admin('PUT', `/api/habitaciones/${x.id}`, { numero: '201', piso: 2, tipo_id: x.tipo_id, capacidad: 3, precio: '85.50', activa: true });
  assert.strictEqual(r.estado, 200, JSON.stringify(r.cuerpo));
  const y = (await admin('GET', '/api/habitaciones')).cuerpo.find((z) => z.id === x.id);
  assert.deepStrictEqual([y.numero, y.piso, y.capacidad, y.precio], ['201', 2, 3, 8550]);

  // No se repiten números
  r = await admin('PUT', `/api/habitaciones/${x.id}`, { numero: '101', piso: 2, tipo_id: x.tipo_id, capacidad: 3, precio: 85 });
  assert.strictEqual(r.estado, 400);
  // Precio con más de 2 decimales no vale
  r = await admin('PUT', `/api/habitaciones/${x.id}`, { numero: '201', piso: 2, tipo_id: x.tipo_id, capacidad: 3, precio: '85.555' });
  assert.strictEqual(r.estado, 400);
});

test('cambiar el precio del tipo y aplicarlo a sus habitaciones', async () => {
  const r = await admin('PUT', '/api/habitaciones/tipos/2', { nombre: 'Doble', descripcion: '2 camas', capacidad: 2, precio: 95, aplicar_a_habitaciones: true, activo: true });
  assert.strictEqual(r.estado, 200);
  const dobles = (await admin('GET', '/api/habitaciones')).cuerpo.filter((x) => x.tipo === 'Doble');
  assert.ok(dobles.every((x) => x.precio === 9500));
});

test('estados: limpieza, disponible y mantenimiento (con motivo)', async () => {
  const x = (await recep('GET', '/api/habitaciones')).cuerpo[0];
  let r = await recep('POST', `/api/habitaciones/${x.id}/estado`, { estado: 'limpieza' });
  assert.strictEqual(r.estado, 200);
  r = await recep('POST', `/api/habitaciones/${x.id}/estado`, { estado: 'disponible' });
  assert.strictEqual(r.estado, 200);
  r = await recep('POST', `/api/habitaciones/${x.id}/estado`, { estado: 'mantenimiento', nota: 'Fuga en el baño' });
  assert.strictEqual(r.estado, 403, 'solo el admin pone mantenimiento');
  r = await admin('POST', `/api/habitaciones/${x.id}/estado`, { estado: 'mantenimiento' });
  assert.strictEqual(r.estado, 400, 'mantenimiento exige motivo');
  r = await admin('POST', `/api/habitaciones/${x.id}/estado`, { estado: 'mantenimiento', nota: 'Fuga en el baño' });
  assert.strictEqual(r.estado, 200);
  r = await recep('POST', `/api/habitaciones/${x.id}/estado`, { estado: 'ocupada' });
  assert.strictEqual(r.estado, 400, '"ocupada" solo se pone con check-in');

  const bit = (await admin('GET', '/api/bitacora?texto=Fuga')).cuerpo;
  assert.strictEqual(bit.length, 1);
});

test('configuración: valida horas y tolerancia', async () => {
  let r = await admin('PUT', '/api/config', { tolerancia_minutos: 45, hora_checkout: '12:00', hora_madrugada: '06:00', nombre_hotel: 'Hotel Prueba' });
  assert.strictEqual(r.estado, 200);
  assert.strictEqual((await admin('GET', '/api/config')).cuerpo.tolerancia_minutos, '45');
  r = await admin('PUT', '/api/config', { hora_checkout: '25:00' });
  assert.strictEqual(r.estado, 400);
  r = await admin('PUT', '/api/config', { hora_madrugada: '13:00' });
  assert.strictEqual(r.estado, 400, 'la madrugada debe ser antes de la hora de salida');
});
