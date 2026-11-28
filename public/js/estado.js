// Estado compartido de la sesión (usuario actual, reglas de horario, etc.)
export const estado = {
  usuario: null,
  hotel: 'Hotel',
  reglas: { hora_checkout: '12:00', tolerancia_minutos: '30', hora_madrugada: '06:00' },
};

export function esAdmin() {
  return !!estado.usuario && estado.usuario.rol === 'admin';
}
