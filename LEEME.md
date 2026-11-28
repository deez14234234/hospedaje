# Sistema de Recepción del Hotel — Versión 1.1

Sistema para la recepción: tablero de habitaciones, check-in, check-out, pagos, cierre de caja, reportes y bitácora.
Funciona **sin internet**: todo está dentro de esta carpeta.

> **Novedades de la versión 1.1** (controles contra pérdidas de dinero): ver la sección [12. Controles de seguridad](#12-controles-de-seguridad-v11).

---

## Índice

1. [Qué hay en esta carpeta](#1-qué-hay-en-esta-carpeta)
2. [Iniciar el sistema](#2-iniciar-el-sistema)
3. [Primer ingreso](#3-primer-ingreso)
4. [Entrar desde otro equipo de la red](#4-entrar-desde-otro-equipo-de-la-red)
5. [Que el sistema arranque solo al prender la PC](#5-que-el-sistema-arranque-solo-al-prender-la-pc)
6. [Respaldos](#6-respaldos)
7. [Restaurar un respaldo](#7-restaurar-un-respaldo)
8. [Instalar en otra PC](#8-instalar-en-otra-pc)
9. [Problemas frecuentes](#9-problemas-frecuentes)
10. [Reglas de cobro](#10-reglas-de-cobro)
11. [Información técnica](#11-información-técnica)
12. [Controles de seguridad (v1.1)](#12-controles-de-seguridad-v11)

---

## 1. Qué hay en esta carpeta

| Archivo o carpeta | Para qué sirve |
|---|---|
| **`iniciar.bat`** | **Abre el sistema.** Doble clic. |
| `activar-inicio-automatico.bat` | Hace que el sistema se abra solo al prender la PC. |
| `desactivar-inicio-automatico.bat` | Quita el inicio automático. |
| `permitir-red.bat` | Permite que otros equipos de la red entren (se ejecuta una sola vez, como administrador). |
| `restaurar.bat` | Restaura un respaldo (con el sistema cerrado). **Pide el código de recuperación.** |
| `restablecer-clave.bat` | Si alguien olvidó su contraseña (incluido el administrador). **Pide el código de recuperación.** |
| `datos\hotel.db` | **La base de datos** (toda la información del hotel). No la borre. |
| `respaldos\` | Respaldos guardados en esta PC. |
| `node\` | El programa que hace funcionar el sistema (Node.js). No hace falta instalar nada. |
| `LEEME.md` | Este documento. |

> No mueva ni borre archivos de las carpetas `src`, `public`, `node_modules` ni `node`.

---

## 2. Iniciar el sistema

1. Abra la carpeta del sistema (por ejemplo `D:\hotel`).
2. Haga **doble clic en `iniciar.bat`**.
3. Se abre una **ventana negra** y, unos segundos después, el navegador con el sistema.

**IMPORTANTE:** la ventana negra **es el sistema**. Si la cierra, el sistema se apaga para todos los equipos.
Puede minimizarla, pero no la cierre.

- Si el sistema ya estaba abierto, `iniciar.bat` solo abre el navegador.
- Si el sistema se detiene por un error, se reinicia solo en 10 segundos.
- En esta misma PC, la dirección es: **http://localhost:3000**

**Para apagar el sistema:** cierre la ventana negra.

---

## 3. Primer ingreso

- Usuario: **`admin`**
- Contraseña: **`admin`**

El sistema le pedirá **elegir una contraseña nueva** antes de continuar. Anótela en un lugar seguro.

Después le mostrará su **código de recuperación** (por ejemplo `B4HV-JSTB-KRHD-37X2`). **Se muestra una sola vez.**
Escríbalo en un papel y guárdelo fuera de la recepción: sin él no se puede usar `restablecer-clave.bat` ni `restaurar.bat`.
(Si ya usaba la versión 1, el código aparece en su próximo ingreso como administrador.)

Luego, como administrador:

1. **Configuración** → escriba el **nombre del hotel**, revise la hora de salida (12:00), la tolerancia (30 min) y elija la **carpeta de respaldos** (ver sección 6).
2. **Habitaciones y precios** → corrija números, pisos, tipos y precios de las habitaciones.
3. **Usuarios** → cree un usuario para cada recepcionista. Cada uno deberá cambiar su contraseña al primer ingreso.

---

## 4. Entrar desde otro equipo de la red

Otros equipos (PC, laptop, tablet o celular) conectados al **mismo WiFi** pueden usar el sistema.
El sistema solo funciona mientras la PC de recepción esté encendida con la ventana negra abierta.

### 4.1 Permitir el acceso (una sola vez)

Windows bloquea las conexiones de otros equipos hasta que se le dé permiso:

- **Opción A (recomendada):** haga **clic derecho en `permitir-red.bat`** → **"Ejecutar como administrador"** → Sí.
- **Opción B:** la primera vez que abra el sistema, Windows puede mostrar una ventana del **Firewall** preguntando por "Node.js". Marque las casillas y pulse **Permitir acceso**.

### 4.2 Saber la dirección

Entre al sistema como administrador → **Configuración** → sección **"Entrar desde otros equipos"**.
Ahí aparece la dirección, por ejemplo: **`http://192.168.1.6:3000`**

También aparece en la ventana negra al iniciar ("Desde otro equipo: ...").

### 4.3 Entrar

En el otro equipo, abra el navegador (Chrome, Edge, Firefox) y escriba esa dirección exactamente (con `http://` y `:3000`).
Se recomienda guardarla como **favorito** o crear un acceso directo en el escritorio.

### 4.4 Dirección fija (recomendado)

El router puede cambiar la dirección de la PC de recepción (por ejemplo, de `192.168.1.6` a `192.168.1.9`) y los otros equipos dejarían de entrar. Para evitarlo:

- **Lo mejor:** en la configuración del **router**, busque "Reserva DHCP" o "IP estática / Address Reservation" y reserve la dirección actual para la PC de recepción. (Si no sabe hacerlo, pida ayuda al técnico que instaló el WiFi.)
- **Alternativa en Windows:** Configuración → Red e Internet → WiFi (o Ethernet) → Propiedades del hardware → **Asignación de IP: Editar → Manual** → active IPv4 y escriba la dirección actual, la máscara (normalmente `255.255.255.0`) y la puerta de enlace (la dirección del router, normalmente termina en `.1`).

### 4.5 Seguridad en la red

Si los **huéspedes usan el mismo WiFi**, podrán ver la pantalla de ingreso del sistema (no podrán entrar sin usuario y contraseña).
Recomendaciones:
- Use **contraseñas que no sean fáciles de adivinar** para todos los usuarios.
- Si el router lo permite, use una **red WiFi separada para el personal** (o una red de invitados para los huéspedes).

---

## 5. Que el sistema arranque solo al prender la PC

1. Haga doble clic en **`activar-inicio-automatico.bat`**.
2. Listo: cada vez que se encienda la PC y se inicie sesión en Windows, el sistema se abrirá solo (la ventana negra aparece minimizada).

Para quitarlo: doble clic en `desactivar-inicio-automatico.bat`.

> Este archivo crea un pequeño acceso directo (1 KB) en la carpeta "Inicio" de Windows. No instala nada.

**Recomendaciones para la PC de recepción:**
- **Que no se suspenda:** Configuración → Sistema → Inicio/apagado y suspensión → "Suspender" = **Nunca** (con corriente). Si la PC se suspende, los otros equipos no podrán entrar.
- **Si la PC pide contraseña al encender**, el sistema arrancará recién después de iniciar sesión. Es lo más seguro. (Si prefiere que inicie sesión sola, un técnico puede configurarlo con `netplwiz`.)

### Hacerlo a mano (si el .bat no funciona)

1. Presione las teclas **Windows + R**, escriba `shell:startup` y pulse Enter. Se abre la carpeta "Inicio".
2. En otra ventana, abra la carpeta del sistema, haga **clic derecho en `iniciar.bat`** → "Mostrar más opciones" → **Crear acceso directo**.
3. Arrastre ese acceso directo a la carpeta "Inicio".

---

## 6. Respaldos

Un respaldo es una **copia completa de la base de datos**. Si la PC se malogra o se borra algo por error, con un respaldo se recupera toda la información.

### 6.1 Respaldo automático

- Se hace **todos los días** a la hora configurada (por defecto **23:00**).
- Si la PC estaba apagada a esa hora, se hace **al encenderla**.
- Se guardan los **últimos 30** respaldos; los más antiguos se borran solos.
- Los archivos se llaman así: `hotel_2026-11-28_230000.db` (fecha y hora).

### 6.2 Elegir dónde se guardan (USB o disco externo)

**Muy recomendado:** guardar los respaldos en un **USB o disco externo**, para no perderlos si se malogra la PC.

1. Conecte el USB y vea qué letra le asigna Windows (por ejemplo `F:`).
2. En el sistema: **Configuración → Respaldos → Carpeta de respaldos** → escriba por ejemplo `F:\RespaldosHotel` → **Guardar**.
3. Pulse **"Respaldar ahora"** para comprobar que funciona.

Si el USB no está conectado a la hora del respaldo, **el respaldo se guarda en la carpeta `respaldos` de la PC** y en Configuración aparece un **aviso en rojo**. Vuelva a conectar el USB y pulse "Respaldar ahora".

> Consejo: tenga **dos USB** y cámbielos cada semana, guardando uno fuera del hotel.

### 6.3 Respaldar ahora

Configuración → Respaldos → botón verde **"Respaldar ahora"**.
Hágalo antes de cambios grandes (por ejemplo, antes de actualizar el sistema o cambiar de PC).

### 6.4 Revisar que los respaldos funcionan

En **Configuración → Respaldos** verá la fecha del **último respaldo** y la lista de respaldos guardados. Revíselo de vez en cuando.

---

## 7. Restaurar un respaldo

Restaurar significa **volver los datos a como estaban en la fecha del respaldo**. Todo lo registrado después de esa fecha se pierde (se guarda una copia por si acaso).

1. **Cierre el sistema** (cierre la ventana negra). En los otros equipos, cierre el navegador.
2. Si el respaldo está en un USB, conéctelo.
3. Haga doble clic en **`restaurar.bat`** y escriba el **código de recuperación** del administrador (3 intentos; si falla, no se cambia nada y queda una alerta).
4. Aparece la lista de respaldos (el **1** es el más reciente). Escriba el **número** y pulse Enter.
5. Revise el resumen (cantidad de huéspedes, estadías, último check-in) y escriba **`SI`** (en mayúsculas) para confirmar.
6. Abra el sistema con **`iniciar.bat`**.

- Si el respaldo está en otra carpeta que no aparece en la lista: **arrastre el archivo `.db` y suéltelo sobre `restaurar.bat`**.
- Antes de restaurar, el sistema guarda los datos actuales en `datos\antes-de-restaurar_FECHA.db`. Si se equivocó de respaldo, puede restaurar ese archivo de la misma forma.
- Si el sistema está abierto, `restaurar.bat` no hará nada y le pedirá cerrarlo.

---

## 8. Instalar en otra PC

El sistema es **portátil**: no necesita instalar nada.

1. En la PC actual: **Configuración → "Respaldar ahora"** y luego **cierre el sistema**.
2. Copie **toda la carpeta** del sistema (por ejemplo `D:\hotel`) a un USB.
3. En la PC nueva, pegue la carpeta donde quiera (por ejemplo `D:\hotel`). Evite carpetas con nombres raros o dentro de OneDrive.
4. Haga doble clic en `iniciar.bat`.
5. Repita los pasos de la sección **4.1** (permitir la red) y **5** (inicio automático).
6. En Configuración, revise la **carpeta de respaldos** (la letra del USB puede ser otra en la PC nueva).

> Requisito: Windows 10 u 11 de 64 bits. No requiere internet.

### Si descargó el sistema desde GitHub

El repositorio **no incluye** las carpetas `node` (95 MB), `node_modules` ni la base de datos (por tamaño y para no publicar datos del hotel). En una PC **con internet**:

1. Instale o copie Node.js 22.13 o superior. Para que el sistema sea portátil, cree la carpeta `node` dentro del sistema y copie ahí `node.exe`.
2. En la carpeta del sistema, abra una terminal y ejecute: `npm install --omit=dev`
3. Haga doble clic en `iniciar.bat`. La base de datos se crea sola (usuario `admin`, contraseña `admin`).

Después la carpeta completa ya puede copiarse a la PC de recepción, que no necesita internet.

---

## 9. Problemas frecuentes

| Problema | Solución |
|---|---|
| **El navegador dice "No se puede acceder a este sitio"** | La ventana negra no está abierta. Haga doble clic en `iniciar.bat`. |
| **Desde otro equipo no entra** | 1) Verifique que esté en el **mismo WiFi**. 2) Revise que la dirección sea la de Configuración (puede haber cambiado, ver 4.4). 3) Ejecute `permitir-red.bat` como administrador. 4) La PC de recepción no debe estar suspendida. |
| **Olvidé la contraseña** | Si es una recepcionista: el administrador entra a **Usuarios → Restablecer contraseña**. Si es el administrador: en la PC de recepción, doble clic en **`restablecer-clave.bat`**, escriba el **código de recuperación**, Enter (usuario `admin`) y use la contraseña temporal que aparece. |
| **Perdí el código de recuperación** | Si todavía puede entrar como administrador: **Configuración → Código de recuperación → Generar código nuevo** (pide su contraseña). Si perdió el código **y** la contraseña del admin, necesitará ayuda técnica. |
| **"Demasiados intentos fallidos"** | Por seguridad, tras 5 contraseñas incorrectas se bloquea 5 minutos. Espere y vuelva a intentar. |
| **Aviso rojo en Configuración → Respaldos** | El USB no estaba conectado. Conéctelo y pulse "Respaldar ahora". |
| **La hora o la fecha están mal** | El sistema usa la hora de Windows (zona horaria de Lima). Corrija la fecha y hora de la PC: Configuración → Hora e idioma → activar "Establecer la hora automáticamente" o ajustarla a mano, zona horaria **(UTC-05:00) Bogotá, Lima, Quito**. |
| **"El sistema ya está abierto"** en la ventana negra | Ya hay otra ventana del sistema abierta. Cierre esta y use la que ya estaba. |

---

## 10. Reglas de cobro

- **Las noches se cuentan con corte a las 12:00** (hora de salida, configurable).
- **Entrada de madrugada:** si alguien entra **antes de las 6:00 am**, cuenta como la noche anterior. Si entra **entre las 6:00 y las 12:00**, es entrada temprana: su primera noche es la de ese día, sin cobro extra.
- **Tolerancia:** si sale hasta las **12:30** (12:00 + 30 minutos, configurable), no se cobra la noche de ese día. Pasada la tolerancia, se cobra **una noche adicional**.
- **Mínimo 1 noche.**
- La **tarifa se guarda al hacer el check-in**: si el administrador cambia un precio después, no afecta a los huéspedes que ya están alojados.
- **Cambio de habitación:** desde esa noche se cobra la tarifa de la nueva habitación. Solo el administrador puede decidir mantener la tarifa anterior.
- **Ajuste del monto** en el check-out: exige escribir el motivo y queda en la bitácora.
  - **Subir** el total (por ejemplo, un consumo no registrado): la recepcionista puede hacerlo.
  - **Bajar** el total (descuento): necesita que el **administrador escriba su usuario y contraseña** en esa misma pantalla. Queda registrado quién autorizó y se crea una alerta.
- **Ingresos y caja** cuentan el dinero el día en que se cobró. Las devoluciones se restan.

---

## 11. Información técnica

(Para un técnico o programador.)

- **Tecnología:** Node.js 22.13 o superior (incluido en `node\`) + Express + SQLite integrado en Node (`node:sqlite`), sin componentes que requieran compilación. Interfaz en HTML/CSS/JavaScript sin librerías externas.
- **Base de datos:** `datos\hotel.db` (modo WAL). Los montos se guardan en **céntimos** (enteros). Las fechas se guardan como texto `AAAA-MM-DD HH:MM:SS` en hora de Lima.
- **Escucha en** `0.0.0.0:3000`. Otro puerto: variable de entorno `PUERTO`.
- **Variables de entorno opcionales:** `PUERTO`, `HOTEL_DB` (ruta de la base de datos), `HOTEL_RESPALDOS_LOCAL` (carpeta local de respaldos).
- **Respaldos:** `VACUUM INTO` (copia consistente con el sistema en uso) + verificación `quick_check`.
- **Pruebas automáticas:** en la carpeta del sistema, abrir una terminal y ejecutar:
  ```
  npm test
  ```
  (equivale a `node --test "pruebas/**/*.test.js"`; funciona en Node 22 y Node 24). Con el Node incluido:
  ```
  node\node.exe --test "pruebas/**/*.test.js"
  ```
  Incluyen el cálculo de noches y montos, check-in/check-out, caja, reportes, Excel y respaldos.
- **Prueba en navegador (opcional):** `herramientas\prueba-navegador.mjs` recorre el sistema en Microsoft Edge sin ventana (ver comentarios dentro del archivo).
- **Estructura:**
  - `servidor.js` — arranque.
  - `src\` — servidor: `db.js` (tablas y migraciones), `calculo.js` (noches y montos), `caja.js`, `reportes.js`, `excel.js`, `respaldos.js`, `rutas\` (API).
  - `public\` — interfaz (pantallas en `public\js\vistas\`).
  - `pruebas\` — pruebas automáticas.
  - `herramientas\` — restaurar, restablecer contraseña.
- **Actualizar el sistema:** hacer un respaldo, cerrar el sistema, reemplazar las carpetas `src`, `public` (y `node_modules` si cambió) y abrir de nuevo. La base de datos se actualiza sola al arrancar (migraciones).


---

## 12. Controles de seguridad (v1.1)

Estos controles ayudan a evitar pérdidas de dinero en la recepción y a detectar cosas raras.

### 12.1 Descuentos solo con autorización del administrador
En el check-out, si se marca **"Ajustar el monto"** y el total **baja**, aparece un recuadro naranja: el administrador debe escribir **su usuario y su contraseña** ahí mismo. Sin eso, el check-out no se puede confirmar.
- Queda en la bitácora con el nombre de quien autorizó, y se crea una **alerta**.
- Subir el total no necesita autorización (solo el motivo).
- Si el administrador hace el check-out con su propio usuario, no se le vuelve a pedir la clave.

### 12.2 Mantenimiento solo lo decide el administrador
- La recepcionista **no puede** poner ni quitar "Mantenimiento". Tiene el botón **"🔧 Solicitar mantenimiento"** (en la habitación libre o, si está ocupada, en la ficha del huésped: "Reportar un problema").
- El administrador ve las solicitudes arriba del **Tablero** y las **aprueba** (la habitación pasa a mantenimiento) o las **rechaza**.
- La habitación con una solicitud pendiente muestra la etiqueta **"🔧 Solicitado"**.

### 12.3 Código de recuperación
- Se muestra **una sola vez** al administrador. Anótelo en papel y guárdelo fuera de la recepción.
- Sin el código, `restablecer-clave.bat` y `restaurar.bat` **no hacen nada**. Tras 3 intentos fallidos se cierran y se crea una alerta.
- Cada uso del código queda como alerta.
- Para cambiarlo: **Configuración → Código de recuperación → Generar código nuevo** (pide la contraseña del administrador). El anterior deja de funcionar.

### 12.4 Caja solo de ingresos
La recepcionista **no puede sacar dinero** de la caja en el sistema: no existen gastos ni retiros. Lo único que resta son las **devoluciones a huéspedes** en el check-out (cuando pagaron de más).

### 12.5 Panel de alertas
Menú **Alertas** (solo el administrador). El número rojo junto a "Alertas" indica cuántas hay **sin revisar** (rojo si alguna es grave).

El sistema guarda automáticamente como alerta:
- descuentos (gravedad alta) y recargos en el check-out,
- check-outs hechos 1 día o más antes de la salida prevista (configurable),
- anulaciones de check-in, de pagos, de tickets y de consumos,
- cierres de caja con diferencia (si falta dinero: gravedad alta),
- diferencias en el conteo de inventario, ventas sin stock y stock bajo,
- habitaciones en limpieza o mantenimiento por más de X horas (configurable: 3 h y 48 h),
- **habitación limpiada sin estadía registrada** y diferencias de la **ronda de control**,
- contraseñas restablecidas, uso del código de recuperación o intentos fallidos, respaldos restaurados,
- operaciones fuera del horario normal (**desactivado**: el hotel atiende 24 horas; se activa en Configuración → Alertas),
- respaldo atrasado (más de 26 horas) o USB de respaldos no conectado,
- solicitudes de mantenimiento.

Se puede filtrar por **fecha, estado (nuevas/revisadas), gravedad, tipo y usuario**. Cada alerta se marca como **"Revisada"** con un comentario opcional (por ejemplo, qué se averiguó). También se pueden seleccionar varias y marcarlas juntas.

### 12.6 Respaldo antes de cada actualización
Cada vez que una versión nueva necesita cambiar la estructura de la base de datos, el sistema guarda antes una copia completa en `datos\antes-de-actualizar_vN_FECHA.db` (se guardan las últimas 10).

### 12.7 Ticket numerado
- Al terminar el **check-in** se muestra e imprime un **ticket de ingreso** (habitación, huésped, fechas, tarifa, adelanto, "Gracias por su visita").
- Al terminar el **check-out**, un **ticket de salida** (noches, consumos, total, pagos y método).
- Los números (**T-000001, T-000002…**) son **correlativos**: no se repiten ni se saltan, porque el número se asigna en la misma operación del check-in o check-out (si la operación falla, el número no se usa).
- **Reimprimir:** en la ficha de la estadía, sección **Tickets** → abrir el ticket → **"Reimprimir (COPIA)"**. La copia lleva la palabra **COPIA** y queda en la bitácora.
- **Anular:** solo el administrador, con motivo. El ticket queda marcado **ANULADO** (nunca se borra) y se crea una alerta. Si se anula un check-in, su ticket queda anulado automáticamente.
- **Control:** en **Reportes → Tickets** el administrador ve todos los tickets del periodo, cuántos se anularon y reimprimieron, y el sistema confirma que **la numeración no tiene saltos**. Se puede exportar a Excel.
- Es un **comprobante interno**: no es boleta ni factura de SUNAT.

**Configuración (Configuración → Ticket):**
- **Formato:** "Ticketera térmica de 80 mm" o "Impresora normal (hoja A4)".
- **Imprimir automáticamente:** si está marcado, al terminar el check-in o check-out se abre la ventana de impresión.
- **Encabezado** (dirección, teléfono, RUC) y **mensaje al pie**.

**Para que la ticketera de 80 mm imprima bien:**
1. Instale el driver de la ticketera y déjela como **impresora predeterminada** de Windows.
2. La primera vez que imprima, en la ventana de impresión del navegador: elija la ticketera, en **Márgenes** elija **"Ninguno"** y desmarque **"Encabezados y pies de página"**. El navegador recuerda esta elección.
3. (Opcional, para imprimir sin que aparezca la ventana) Cree un acceso directo de Microsoft Edge con esta dirección y úselo para abrir el sistema:
   `"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --kiosk-printing http://localhost:3000`
   Con `--kiosk-printing` el ticket sale directo por la impresora predeterminada.

### 12.8 Productos, consumos e inventario
**Productos** (menú **Productos e inventario**, solo el administrador):
- Nombre, categoría (bebidas, snacks, aseo, otros), precio de venta, costo (opcional, para ver la ganancia), stock, stock mínimo, y un ícono o una foto (opcional). Se pueden desactivar.
- El **stock** solo cambia con ventas, **ingresos de mercadería** ("+ Ingreso": cantidad, costo y nota) y **conteos físicos**. Todo queda en **Movimientos**.
- **Conteo físico:** el administrador anota lo que hay en la realidad; el sistema muestra la diferencia con lo esperado, corrige el stock y crea una **alerta** si algo no cuadra (si faltan productos, gravedad alta).

**Vender a un huésped:** en la ficha de la habitación → **"🛒 Agregar consumo"**. Se toca cada producto (o se busca), se ajusta con − y +, y se elige:
- **"Cargar a la habitación":** se suma a la cuenta y se cobra en el check-out (aparece en el desglose y en el ticket de salida).
- **"Cobrar ahora":** se cobra en el momento con el método elegido y entra a la caja.

**Venta rápida** (menú): para personas que no están alojadas. Se cobra al momento.

**Quitar un consumo:** en la ficha, sección **Consumos** → "Quitar" (pide motivo; los productos vuelven al stock y se crea una alerta).
- La recepcionista solo puede quitar consumos **cargados** a una estadía **en curso**.
- Después del check-out, o si el consumo ya se cobró, **solo el administrador**.

**Stock:** si el sistema dice que no hay suficiente, aparece un aviso y hay que confirmar para vender igual (se avisa al administrador con una alerta). Cuando un producto llega a su stock mínimo, se crea una alerta de **stock bajo**.

**Reporte:** **Reportes → Ventas de consumos** (por producto y periodo, con ganancia si se registró el costo). Se exporta a Excel.

### 12.9 Rol "Limpieza" (opcional)
Para el personal de limpieza, si lo hay. Se crea en **Usuarios → Nuevo usuario → Rol: Limpieza**.
- Entra desde **su celular**, conectado al WiFi del hotel, con la misma dirección que la recepción (ver sección 4).
- Solo ve la lista de habitaciones, **sin datos de huéspedes ni precios**. Primero aparecen las **"Por limpiar"**.
- Toca **"✔ Limpié la 105"** y la habitación pasa de "En limpieza" a "Disponible". También puede registrar la limpieza de una habitación ocupada (servicio diario).
- **Alerta:** si se marca como limpiada una habitación que **no tuvo check-out ni cambio de habitación desde la última limpieza**, y no está ocupada, se crea la alerta **"Habitación limpiada sin estadía registrada"** (puede significar que alguien se alojó sin registrarse). La misma revisión se aplica cuando la recepcionista marca "Limpieza terminada".

### 12.10 Ronda de control (administrador, desde el celular)
Menú **Ronda de control**. El administrador recorre el hotel y, en cada habitación, marca lo que **ve en la realidad**: **"Ocupada"** o **"Vacía"** (sin mirar el tablero). Al tocar **"Guardar ronda y comparar"**, el sistema compara con el tablero:
- **Ocupada en la realidad pero libre en el sistema** → alerta **grave** (posible huésped sin registrar).
- **Vacía en la realidad pero ocupada en el sistema** → alerta media (¿se fue sin check-out o solo salió?).
Las rondas anteriores quedan listadas con su cantidad de diferencias.
