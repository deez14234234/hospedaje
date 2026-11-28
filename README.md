# Hospedaje — Sistema de recepción

Sistema de recepción para un hotel pequeño (22 habitaciones): tablero de habitaciones, check-in y check-out,
huéspedes y acompañantes, pagos (efectivo, Yape, Plin, tarjeta, transferencia), cierre de caja, reportes con exportación a Excel,
bitácora y respaldos automáticos. Funciona **100 % sin internet** en la red local.

- **Tecnología:** Node.js (22.13+) + Express + SQLite integrado en Node. Interfaz web sin librerías externas.
- **Manual completo en español:** [LEEME.md](LEEME.md) (instalación, uso en red, respaldos, restauración).

## Inicio rápido

```
npm install --omit=dev
node servidor.js
```

Abrir http://localhost:3000 — usuario `admin`, contraseña `admin` (se pide cambiarla en el primer ingreso).

## Pruebas

```
node --test pruebas/
```
