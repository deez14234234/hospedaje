# Plan de mejoras – Sistema de recepción v1.1

Hola. Ya existe la v1 del sistema en esta carpeta. Quiero agregar las mejoras de este documento.
No soy programador: explícame todo en español y en palabras simples.

## Reglas generales (MUY IMPORTANTE)
- **Antes de programar**, lee este documento completo y el código actual. Muéstrame un plan corto por fases y espera mi OK.
- **Puede que la base de datos ya tenga datos reales.** Nunca borres ni reinicies datos. Todo cambio en las tablas va como migración nueva en `src/db.js`. Antes de cada migración, haz un respaldo automático.
- Sigue funcionando **100% offline**: nada de CDNs ni librerías desde internet.
- No instales nada en el disco C. Si hace falta algo, va en E: y me preguntas antes.
- Mantén el estilo actual: botones grandes, todo en español, montos en céntimos, fechas dd/mm/aaaa y zona horaria America/Lima.
- Toda acción importante queda en la bitácora.
- Agrega pruebas automáticas en cada fase. `npm test` debe pasar completo.
- Al terminar cada fase: dime cómo probarla, haz commit con un mensaje claro y push a GitHub.
- Actualiza el LEEME.md con cada función nueva.

---

## Fase 1 – Cerrar huecos de seguridad
1. **Descuentos en el check-out:** si el total se BAJA, se necesita la autorización del administrador (que escriba su usuario y contraseña en esa misma pantalla). La autorización queda en la bitácora con el nombre de quien autorizó. La recepcionista sí puede SUBIR el total, con motivo.
2. **Mantenimiento:** solo el admin puede poner o quitar "Mantenimiento". La recepcionista puede "Solicitar mantenimiento" con un motivo, y el admin lo aprueba o lo rechaza.
3. **Herramientas .bat:** `restablecer-clave.bat` y `restaurar.bat` no deben funcionar solo con doble clic. Al instalar (o en la primera ejecución de esta versión), genera un **código de recuperación** que se muestra UNA sola vez al admin para que lo anote. Sin ese código, esas herramientas no hacen nada. El admin puede generar un código nuevo desde su panel.
4. **Caja solo de ingresos:** la recepcionista NO puede sacar dinero de la caja. Los materiales los entrega el dueño, así que no hay gastos de caja chica. Las devoluciones a huéspedes siguen como ahora.
5. Arregla `npm test`: hoy usa `node --test pruebas/`, que falla en Node 22. Debe funcionar en Node 22 y en Node 24.

## Fase 2 – Ticket numerado
- Al hacer el check-in, imprimir un **ticket con número correlativo**: nombre del hotel, n.º de ticket, habitación, huésped, fecha de entrada, salida prevista, tarifa, adelanto y "Gracias por su visita".
- Al hacer el check-out, imprimir otro ticket con el detalle: noches, consumos, total, pagado y método.
- Los números no se repiten ni se saltan. Un ticket anulado queda como "ANULADO", nunca se borra.
- Que funcione con impresora normal (A4) y con **ticketera térmica de 80 mm**, con un formato elegible en la configuración. Todo desde el navegador, sin internet.
- Botón para **reimprimir**. El ticket reimpreso lleva la palabra "COPIA".

## Fase 3 – Productos, consumos e inventario (estilo punto de venta moderno)
**Productos (solo el admin los gestiona):** nombre, categoría (bebidas, snacks, aseo, otros), precio, stock, stock mínimo y un ícono o foto opcional. Pueden activarse y desactivarse.

**Venta (recepcionista):**
- En la ficha de cada estadía, una sección **"Consumos" OPCIONAL**: una cuadrícula de productos en tarjetas grandes con ícono, nombre y precio. Se toca para agregar, con botones + y −, y abajo se ve el subtotal. Puede elegir **"Cargar a la habitación"** (se cobra en el check-out) o **"Cobrar ahora"** (con método de pago).
- Botón **"Venta rápida"** en el menú, para vender a alguien que no está alojado.
- Buscador de productos y una fila de "más vendidos" arriba.
- En el check-out, los consumos cargados aparecen en el desglose y se suman al total.
- Un consumo cargado por error lo puede quitar la recepcionista solo si la estadía sigue activa y con motivo. Después del check-out, solo el admin.

**Inventario:**
- Cada venta descuenta stock. Las ventas de la recepcionista nunca dejan el stock negativo sin aviso.
- **Ingreso de mercadería** (solo admin): producto, cantidad y costo opcional.
- **Conteo físico** (solo admin): el admin anota lo que hay en la realidad. El sistema muestra la diferencia con lo esperado y la guarda como alerta (ver Fase 4).
- Alerta de **stock bajo**.
- Reporte de ventas por producto y por período, con la ganancia si se cargó el costo.

## Fase 4 – Limpieza, ronda de control y panel de alertas
**Rol "Limpieza"** (opcional; puede que no haya personal de limpieza aparte):
- Solo ve la lista de habitaciones y marca "Limpié la habitación X". Diseñado para celular, por el WiFi del hotel.
- Cuando limpieza lo marca, la habitación pasa de "En limpieza" a "Disponible".
- **ALERTA:** si marca como limpiado un cuarto que no tuvo check-out ni cambio de habitación desde la última limpieza → "Habitación limpiada sin estadía registrada".

**Ronda de control (admin, desde el celular):**
- Lista de las 22 habitaciones donde el admin marca lo que ve en la realidad: "Ocupada" o "Vacía".
- El sistema la compara con el tablero y guarda las diferencias como alertas, sobre todo "ocupada en la realidad pero libre en el sistema".

**Panel de alertas (solo admin)**, filtrable por fecha, tipo y usuario, con un contador de alertas nuevas en el menú:
- descuentos y ajustes de monto
- check-outs hechos mucho antes de la salida prevista
- anulaciones de check-in, de pagos, de tickets y de consumos
- diferencias en los cierres de caja
- diferencias en el conteo de inventario
- habitaciones en limpieza o mantenimiento por más de X horas (configurable)
- alertas de limpieza y de la ronda
- huésped en lista negra o menor de edad registrado (ver Fase 6)
- contraseñas restablecidas o código de recuperación usado
- operaciones fuera del horario normal (configurable)
- respaldo atrasado o USB de respaldos no conectado

El admin marca cada alerta como "Revisada", con un comentario opcional.

## Fase 5 – Turnos y cuaderno de novedades
**Fondo de caja:** el dueño deja un monto de sencillo para dar vuelto. Al iniciar el turno, la recepcionista confirma con cuánto efectivo recibe. El cierre espera: fondo + efectivo cobrado.

**Entrega de turno:** la que sale cierra su caja. La que entra cuenta el efectivo y confirma. Si no coincide, se genera una alerta. Así cada una responde solo por su turno.

**Cuaderno de novedades:**
- Notas entre turnos, por ejemplo "la ducha de la 118 gotea" o "el de la 110 paga mañana", opcionalmente ligadas a una habitación o huésped.
- Prioridad: normal o urgente.
- Al iniciar sesión se muestran las notas no leídas. Se marcan como "leída" o "resuelta".

## Fase 6 – Ficha del huésped
- **Historial:** cuántas veces vino, fechas, habitaciones y total gastado.
- **Lista negra** (solo el admin agrega o quita, con motivo). Si se intenta registrar a alguien de la lista, aparece un aviso fuerte y el check-in necesita la autorización del admin (usuario y contraseña en la pantalla).
- **Fecha de nacimiento:** si el titular o un acompañante es **menor de 18 años**, mostrar un aviso y exigir que se registre un adulto responsable en la misma habitación, con su parentesco. Si no hay adulto, NO se permite el check-in. Todo queda en la bitácora y en las alertas.

## Fase 7 – Tarifas especiales (solo el admin las configura)
- **Personas incluidas por tipo de habitación** y un **precio por persona adicional**, hasta la capacidad máxima.
- **Tarifa semanal y mensual** por tipo: el sistema la aplica sola cuando la estadía llega a 7 o 30 noches. Explícame la regla que propones antes de programarla.
- **Tarifas por fecha** (feriados, temporada alta): rango de fechas y precio por tipo.
- La recepcionista NO elige tarifas a mano: el sistema calcula y ella solo ve el desglose.
- Las estadías en curso guardan su tarifa, como ahora.

## Fase 8 – Daños y objetos olvidados
- **Daños:** registrar en una estadía lo que se rompió o faltó (control, toalla, etc.), con descripción y monto. Se suma al check-out. Si después del check-out se descubre un daño, el admin lo registra igual en el historial del huésped.
- **Objetos olvidados:** fecha, habitación, descripción, quién lo encontró, dónde se guardó y estado (guardado, devuelto, desechado). Si se devuelve, anotar a quién se le entregó.

## Fase 9 – Panel del dueño y reportes
- Pantalla principal del admin con:
  - ocupación de hoy y del mes en %
  - ingresos del mes, separados en habitaciones, consumos y daños
  - ingreso promedio por noche vendida
  - comparación con el mes anterior
  - mejores y peores días de la semana
  - ocupación por tipo de habitación
- Gráficos simples hechos con una librería incluida en el proyecto (sin internet), o con SVG o canvas propio.
- **Reporte por recepcionista o turno:** check-ins, noches, ingresos y alertas por usuario, para comparar días.
- Todo exportable a Excel.

## Fase 10 – Confiabilidad
- **`actualizar.bat`:** hace respaldo, baja la última versión de GitHub (Git está en `E:\Git\cmd\git.exe`), instala dependencias, corre las migraciones y reinicia el sistema. Si algo falla, avisa claramente y deja todo como estaba.
- **Aviso visible** en la pantalla del admin y de la recepción si el último respaldo tiene más de 26 horas o si la carpeta del USB no está disponible.
- **Guía de "PC de reemplazo"** en el LEEME.md: cómo instalar el sistema en otra PC y restaurar el último respaldo, paso a paso, con capturas o descripciones simples. Agrega una herramienta **"Probar restauración"** que restaure el último respaldo en una copia aparte, sin tocar la base real, y confirme que se puede abrir.
- Sección **"Recomendaciones de seguridad para la PC de recepción"** en el LEEME.md:
  - usuario de Windows sin permisos de administrador para la recepcionista
  - que no pueda abrir la carpeta del sistema ni la base de datos
  - respaldos en un USB que se lleva el dueño
  - UPS para cortes de luz

---

Cuando termines todas las fases, dame un resumen final de lo que cambió y una lista de pruebas que yo debería hacer a mano en el sistema.
