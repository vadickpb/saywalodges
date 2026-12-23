# Guía del dueño: cómo se trabaja y qué te toca

Esta guía es para ti (Vadick). Explica cómo avanza el proyecto casi solo y cuál es tu labor diaria. El detalle
técnico para los agentes está en [`docs/workflow.md`](workflow.md).

## La idea en una frase

Tú decides **qué** se hace y **si está bien**; los agentes hacen el **cómo**, y GitHub comprueba que nada roto
llegue a `main`.

## Quién es quién

| Pieza | Qué hace |
|---|---|
| **Tú (dueño)** | Apruebas lotes, apruebas migraciones con 1 clic, revisas la demo, tomas decisiones de negocio. |
| **Claude Code (coordinador)** | Lee la cola, reparte tickets, implementa lo delicado (BD, dinero, seguridad), revisa lo de riesgo alto, mergea y te avisa. |
| **Codex (en Orca)** | Implementa pantallas, CRUD, textos, tests y docs. Cada ticket en su worktree y su rama. Se autorrevisa y abre el PR. |
| **GitHub** | CI (lint, tipos, tests, build, pgTAP), etiqueta de riesgo, auto-merge de lo de riesgo bajo, despliegue de BD con tu aprobación. |
| **Vercel** | Despliega solo lo que entra a `main`. |

## Los tres archivos que importan

1. [`docs/cola.md`](cola.md): qué se está haciendo, qué sigue y quién lo hace.
2. [`docs/decisiones-pendientes.md`](decisiones-pendientes.md): lo único que espera una respuesta tuya.
3. [`docs/roadmap.md`](roadmap.md): qué es exactamente cada ticket y sus criterios de aceptación.

## Tu labor diaria (5–10 minutos)

1. **Mira el celular/correo.** GitHub te avisa cuando hay un *Deploy database* esperando. Ábrelo →
   **Review deployments** → marca `supabase-production` → **Approve and deploy**. Si hay varios esperando,
   aprueba **solo el más reciente** (aplica todas las migraciones pendientes).
2. **Abre Claude Code** en `~/Developer/saywa-direct` y escribe una sola palabra:
   - `estado` → te resume el lote, los PRs y lo que te toca.
   - `continúa` → retoma la cola donde quedó (después de cerrar la Mac, por ejemplo).
3. **Si tienes un minuto**, responde una fila de `decisiones-pendientes.md` (por ejemplo «D2: sí»).

Eso es todo. No hace falta revisar cada PR ni probar cada cambio.

## Tu labor por lote (cada pocos días, ~20 minutos)

1. Cuando un lote termina, Claude te escribe **«Lote N listo para revisar»** con una lista corta de qué
   mirar y dónde.
2. Abres la demo (o `npm run local` si prefieres local) y compruebas esa lista.
3. Respondes:
   - `ok lote N` → se cierra el lote. Claude te propone el siguiente.
   - `esto no: <qué viste>` → Claude crea un ticket de arreglo y lo pone primero en la cola.
4. Para arrancar el siguiente lote: `dale al lote N+1`.

## Cómo avanza un ticket (sin ti)

```
pendiente en la cola
  → Claude lo asigna (Codex o Claude) y lo pone «en curso»
  → worktree + rama propios en Orca (~/orca/workspaces/saywa-direct/SD-XXX)
  → implementación + tests + autorrevisión → PR
  → GitHub: CI + etiqueta risk:low / risk:high
       risk:low  → se mergea solo con CI verde
       risk:high → Claude revisa (+ seguridad), arregla en una ronda, mergea con CI verde
  → si trae migración: te llega el aviso de aprobar (1 clic)
  → la cola pasa a «hecho» y arranca el siguiente ticket del lote
```

`risk:high` = toca base de datos, permisos, pagos, Storage, auth, rutas `api`, server actions, variables de
entorno, dependencias o CI. Todo lo demás es `risk:low`.

## Cuándo sí te necesitamos (y solo entonces)

| Situación | Qué haces |
|---|---|
| Migración esperando | 1 clic en GitHub (arriba). |
| Lote terminado | Revisar la demo y decir `ok lote N`. |
| Decisión de negocio | Responderla en `decisiones-pendientes.md` o en el chat. |
| Paneles externos (Vercel, Supabase, Meta, dominios, secretos) | Claude te da los pasos exactos; los agentes no tienen esos accesos a propósito. |
| Algo grave (CI rojo que no se arregla, conflicto de diseño) | Claude te avisa con opciones y una recomendación. |

## Si quieres ver un PR concreto en local

Cada worktree de Orca ya es una copia lista del proyecto. No cambies de rama en tu carpeta:

```
cd ~/orca/workspaces/saywa-direct/SD-XXX-nombre
npm run local
```

Si el PR no tiene worktree: `cd ~/Developer/saywa-direct && git fetch origin <rama> && git checkout --detach FETCH_HEAD`.
Si una salida termina en `(END)`, pulsa `q`.

## Importar el historial de Airbnb

1. En Airbnb entra a **Menú > Ganancias > Descargar CSV** y descarga el período que quieres incorporar.
   Las fechas deben tener formato **M/D/YYYY** (mes/día/año; por ejemplo, `10/25/2026`).
2. Como dueño, abre **Finanzas > Importar**, elige el CSV (máximo 2 MB) y pulsa
   **Ver vista previa**. Revisa reservas, ingresos brutos, comisiones y filas omitidas.
   Las transferencias al banco se muestran como referencia: no se cuentan otra vez como ingreso.
3. Empareja cada espacio de Airbnb con una casa. Si hay reservas en dólares, indica el
   **Tipo de cambio (S/ por 1 USD)**. Pulsa **Importar** y revisa el resultado.

Puedes importar el mismo archivo otra vez con seguridad: las reservas duplicadas o ya registradas se
omiten. Las estadías que aún no terminan llegan por el calendario y no se importan como ingresos históricos.
Si eliges otro CSV, vuelve a revisar la vista previa y emparejar sus espacios.

## Importar ingresos y gastos desde Excel/CSV

1. Como dueño, abre **Finanzas > Importar > Usar la plantilla de ingresos y gastos** y pulsa **Descargar plantilla**.
2. Abre la plantilla en Excel o tu hoja de cálculo, completa los movimientos y guárdala como archivo **CSV**.
   Usa una fila por movimiento y escribe el nombre exacto de la casa, o deja esa celda vacía.
3. Elige el CSV y pulsa **Ver vista previa**. Revisa las filas válidas, los totales, las categorías que irán a
   «Otros ingresos/egresos» y las filas omitidas. Si hay movimientos en USD, indica el tipo de cambio.
4. Pulsa **Importar** y revisa el resultado.

Puedes corregir y volver a importar el mismo archivo: los movimientos ya importados se detectan como duplicados
y no se registran otra vez.

## Importar casas y tarifas

1. Como dueño, abre **Sitio > Unidades reservables > Importar desde CSV** y pulsa **Descargar plantilla**.
2. Completa una fila por casa o habitación con precios en la moneda de tu propiedad, elige el CSV y pulsa **Ver vista previa**; revisa también las filas omitidas y sus motivos.
3. Pulsa **Confirmar importación** y revisa cuántas casas se crearon o actualizaron; un nombre existente actualiza sus datos y su tarifa base.

## Mostrar mis casas en la web

1. Abre **Sitio > Unidades reservables**, crea o edita cada casa y completa el tipo visible, las descripciones en español e inglés, dormitorios, camas, detalle de camas, baños y orden. Déjala **Activa** para publicarla.
2. Abre **Sitio > Espacios**. En cada habitación o ambiente elige **Pertenece a** y selecciona su casa. Después añade o reordena sus fotos como siempre: las fotos siguen perteneciendo al espacio.
3. Para piscina, jardín, estacionamiento u otro lugar que usan todas las casas, elige **Área común (de toda la propiedad)**. Esos espacios se muestran aparte y no se duplican dentro de una casa.
4. Configura la tarifa base de cada unidad. La web muestra el menor precio base como «desde»; el cotizador siempre vuelve a calcular el importe exacto en el servidor según fechas y huéspedes.

Cuando hay dos o más unidades activas, la portada muestra una tarjeta para cada una y una página con sus fotos, espacios, calendario y cotizador. Con una sola unidad activa, la portada conserva el diseño habitual.

## Fechas especiales (Año Nuevo, Semana Santa)

1. Abre **Tarifas > Temporadas** y crea una temporada que cubra toda la estadía, desde la llegada hasta el día de salida. Usa una prioridad alta para que gane sobre las temporadas normales.
2. Marca **Es una fecha especial (se muestra en la web)** y escribe el nombre público en español, en inglés o en ambos idiomas.
3. Abre **Tarifas por unidad** y añade la tarifa de esa temporada para cada casa activa. Revisa también el mínimo de noches; si falta una tarifa, la web mostrará «Consultar» en vez de un precio.
4. Comprueba la portada: la sección muestra disponibilidad y precio total de la estadía completa. El botón **Cotizar estas fechas** abre el cotizador con la casa, la llegada y la salida ya seleccionadas.

Si una casa tiene un cambio de precio para parte del rango, ese importe reemplaza la tarifa de temporada en esas noches, igual que en cualquier otra cotización.

## Villa completa y casas

1. Crea las unidades reservables por separado, por ejemplo **Villa completa**, **Casa 1** y **Casa 2**, y déjalas activas.
2. Abre **Sitio > Unidades reservables > Villa completa**. En **Esta unidad se compone de…**, marca Casa 1 y Casa 2 y pulsa **Guardar composición**. Solo el dueño ve y puede cambiar esta sección.
3. Desde ese momento, una reserva de la villa bloquea las dos casas. Una reserva de cualquiera de las casas muestra la villa como ocupada, pero Casa 1 y Casa 2 todavía pueden reservarse a la vez.
4. En el calendario, esos bloqueos indican qué unidad los originó. No se borran a mano: se liberan solos al cancelar la reserva original.

Para deshacer la combinación, vuelve a editar la villa, desmarca todas las casas y guarda. Si ya existen reservas que chocan entre la villa y sus partes en las mismas fechas, resuelve primero esas reservas y vuelve a intentarlo.

## Ahorrar tokens (y dinero)

- **Una sesión de Claude por lote.** Al empezar un lote, abre una sesión nueva: la memoria y `docs/cola.md`
  conservan el contexto.
- **Modelo**: `/model` → Sonnet para el día a día (coordinar, revisar riesgo bajo, mergear). Opus solo cuando
  el lote tiene tickets de Claude con BD/dinero/seguridad.
- **Pega solo el error**, no toda la terminal.
- Lo pesado (pantallas, tests) lo hace Codex con su propia cuota.

## Configuración única (una vez, ~10 minutos)

Sin esto el auto-merge queda apagado y todo sigue funcionando como antes (Claude mergea a mano).

1. **Proteger `main`**: GitHub → repo → *Settings* → *Branches* → *Add branch ruleset* (o *Add rule*) para
   `main`: activar *Require a pull request before merging* (0 aprobaciones) y *Require status checks to pass*
   con `lint, typecheck, test, build` y `supabase db reset, pgTAP`.
2. **Permitir auto-merge**: *Settings* → *General* → *Pull Requests* → marcar **Allow auto-merge**.
3. **Encender el auto-merge de SD-901**: *Settings* → *Secrets and variables* → *Actions* → pestaña
   *Variables* → *New repository variable*: nombre `AUTO_MERGE`, valor `true`. Para apagarlo, bórrala.
4. **Menos avisos de permisos en Claude Code**: escribe `/fewer-permission-prompts` en Claude Code y acepta
   la lista que proponga (solo comandos de lectura y de prueba).
5. **Avisos al celular**: activa las notificaciones de GitHub (app móvil) para *Deployments* y *Actions*.

### Bloquear fechas desde el calendario

1. En `/app/calendar`, selecciona el mes y una unidad y pulsa **Ver calendario**.
2. Toca el día de inicio y la fecha de salida (queda libre); en escritorio también puedes arrastrar entre ambos días. En celular o con lápiz, mantén presionado un día libre durante unos 300 ms y arrastra hasta la salida. Si deslizas antes, se conserva el desplazamiento normal; también puedes seguir tocando llegada y salida. Si ya elegiste la llegada, una pulsación larga sigue funcionando como un toque para elegir la salida; cancela la selección si prefieres iniciar un arrastre nuevo.
3. En el panel inferior, revisa las noches, añade una nota opcional y pulsa **Bloquear fechas**; toca un bloqueo manual para ver su detalle o eliminarlo.

Al tocar una estadía iCal verás el nombre que hayas guardado o su canal de origen, las fechas y las noches. Si Airbnb comparte un código o los últimos cuatro dígitos del teléfono, aparecen en el resumen, junto al enlace para abrir la reserva en Airbnb. Un bloqueo de Airbnb sin código se indica como tal: el feed no permite confirmar si es una reserva.

El panel explica qué comparte el canal. Puedes escribir el nombre y los datos del huésped aquí: se guardan en este panel y no se envían a Airbnb o Booking. Las fechas se actualizan solas desde el canal; para cambiarlas, hazlo allí. Para el dueño, cuando una estadía de Airbnb o Booking ya empezó y Finanzas está habilitado, **Registrar el ingreso en Finanzas** abre el flujo existente de alquileres por completar. El enlace también puede aparecer si el ingreso ya se completó; la lista de Finanzas muestra solo los pendientes.

Para quitar un bloqueo manual, toca cualquiera de sus noches, pulsa **Eliminar bloqueo** y confirma. Si aparece
«Ocupada por…», el panel permite gestionar el bloqueo de la unidad indicada desde aquí o abrir su calendario;
al eliminar el original se liberan también sus sombras.

### Registrar una reserva sin correo

En **Reservas → Nueva reserva manual** (`/app/bookings/nueva`), completa la unidad, fechas, personas y nombre.
El campo **Correo (opcional)** puede quedar vacío: sin correo no se envían avisos al huésped. El nombre y el teléfono
se conservan en la reserva y los cobros muestran el nombre en Finanzas. Los avisos al dueño siguen funcionando.
La reserva manual queda pendiente de pago y conserva su plazo habitual para registrar el adelanto.

Desde el calendario también puedes registrar una reserva sin correo; allí queda confirmada como hasta ahora.
El formulario público que completa el huésped sigue pidiendo correo.

Si aparece «Por ahora este formulario necesita un correo; inténtalo de nuevo en unos minutos.», espera a que termine
el despliegue de la base de datos y vuelve a intentar, o registra un correo válido.

### Cambiar el precio de unas fechas

1. En `/app/calendar`, selecciona el mes y una unidad, pulsa **Ver calendario** y elige el inicio y la salida del rango. El rango debe estar libre de noches ocupadas y puede abarcar hasta 366 noches.
2. En el panel inferior, pulsa **Cambiar precio**, escribe el precio por noche y, si hace falta, un mínimo de noches solo para esas fechas.
3. Pulsa **Guardar cambio de precio**. El calendario, el cotizador del panel y la reserva pública usarán el nuevo importe.
4. Para volver a la tarifa normal o de temporada, selecciona el rango otra vez, entra en **Cambiar precio** y pulsa **Quitar cambio de precio**.

Si un rango nuevo se cruza con otro cambio, el sistema conserva automáticamente las partes que quedan a los lados. La fecha de salida nunca cambia de precio.

## Gestionar bloqueos y reservas desde el calendario

Toca una noche ocupada para abrir la estadía. En un bloqueo manual puedes editar la nota y pulsar **Guardar nota**;
solo se guarda cuando lo pides. **Eliminar bloqueo** libera sus noches. **Convertir en reserva** abre el formulario
con las fechas del bloqueo: puedes usar todo el rango o una parte. Las noches que no uses quedarán libres.
Registrar o convertir una reserva y cancelarla son acciones exclusivas del dueño.

En una reserva registrada o recibida por la web, **Cancelar reserva** pide confirmación y permite escribir un motivo
opcional. Libera las fechas, pero no devuelve dinero: los pagos aprobados y el ingreso permanecen en Finanzas.
Los datos de contacto, nota y recordatorio siguen disponibles en la ficha de estadía.
Las fechas, precio y canal de una reserva existente son inmutables para conservar lo acordado y su auditoría
(ADR 0020): **para mover una reserva: cancélala y regístrala de nuevo**. Revisa disponibilidad antes de cancelarla.

**Fechas ocupadas por otra unidad.** Si bloqueas Villa Completa, sus casas quedan ocupadas; si ocupas una casa,
Villa Completa también lo refleja. El panel muestra «Ocupada por …» y permite ir al calendario de origen.
Desde ese mismo panel puedes editar o eliminar el bloqueo original, convertirlo en reserva en su unidad original,
o cancelar la reserva original. Eliminar o cancelar libera las fechas en ambas unidades y en las demás relacionadas;
confirma el nombre antes de hacerlo. Si procede de iCal, aparece el canal y la unidad: se cambia en el canal de origen.

### Moneda de la propiedad (SD-1147)

En **Tarifas**, **Temporadas** o **Cargos**, el dueño puede elegir **Soles (S/)** o **Dólares (US$)** y pulsar
**Guardar moneda**. Las propiedades nuevas empiezan en soles. La moneda de una propiedad existente no cambia
automáticamente: si hoy aparece USD y cobras en soles, selecciona soles desde esta pantalla.

Cambiar la moneda **no convierte los precios**: una tarifa de US$ 300.00 pasa a S/ 300.00. Los importes de
tarifas, cargos y precios por rango mantienen sus números. Si ya hay precios guardados, confirma el aviso y
revisa las tarifas después. La web pública mostrará esos precios con S/ o US$, según tu elección; las nuevas
cotizaciones y reservas usarán esa moneda.

Las reservas, pagos y cotizaciones ya creados conservan su moneda e importes. Si una cotización anterior
todavía no se convirtió en reserva y cambiaste la moneda, emite una nueva: el checkout rechaza una moneda
distinta de la actual. Las cuentas para recibir pagos tienen su propia moneda; revisa que tengas una cuenta
activa para la moneda elegida en **Ajustes > Cuentas de cobro**.

### Reservas con precio propio sin tarifas (SD-1146)

En Calendario, selecciona llegada y salida → **Registrar reserva** → escribe **Precio total acordado**.
Aunque esa noche no tenga tarifa, la reserva queda confirmada con ese total y el adelanto según el porcentaje de tu propiedad.
Sin tarifa no se muestra una comparación con un precio de lista inventado. Los límites de capacidad y las demás validaciones siguen vigentes.
Si dejas el precio vacío, configura primero la tarifa en **Tarifas**. En **Nueva reserva manual**, si faltan tarifas,
configúralas o registra la reserva desde el calendario con tu precio.

## Qué significa cada error al registrar una reserva

El mensaje aparece debajo del campo que debes corregir y el cursor va al primer error.

- **Fechas:** entrada desde ayer (hora de Lima), salida después de la entrada, hasta 90 noches y salida dentro de 731 días desde hoy.
- **Huéspedes:** un número entero entre 1 y 50; la capacidad de la unidad también se comprueba al guardar.
- **Teléfono:** entre 5 y 30 caracteres; admite números, +, paréntesis, espacios y guiones. Puedes dejarlo vacío.
- **Correo:** una dirección válida de hasta 254 caracteres, o vacío si no quieres enviar avisos.
- **Nombre, nota y referencia:** hasta 200, 500 y 200 caracteres, respectivamente; elimina caracteres invisibles o de control.
- **Montos:** total acordado entre 0 y 1 000 000.00, con hasta dos decimales; lo pagado no puede superar el total. Si registras un pago, elige cómo pagó (Mercado Pago no se registra manualmente).
- **Tipo de cambio:** para un pago en USD, indica un valor mayor que 0 y menor que 100 si todavía no registraste ninguno; de lo contrario se reutiliza el último. Sin pago o en PEN no es necesario.

Si aparece «No se pudo guardar: algún dato no es válido», la base de datos rechazó un dato que el formulario no pudo identificar. Revisa fechas, teléfono, correo y montos; si persiste, comunica el problema sin enviar datos personales del huésped.

## Estado del sistema

Como dueño, abre **Ajustes → Estado del sistema** (`/app/settings/estado`). Verde indica configuración
lista, ámbar pide atención, rojo indica que algo no funciona y gris es opcional sin configurar.
Abre **Qué hacer** en cada fila para ver los clics y nombres de variables; nunca se muestran claves.
Si hay rojos, Hoy muestra «Hay N cosas por configurar → Ver estado». El equipo sin rol de dueño no ve esta pantalla.

Los calendarios pasan a ámbar a los 40 minutos y a rojo a las 6 horas sin sincronizar; un error o una
primera sincronización pendiente después de una hora también es rojo. Un enlace recién creado muestra
«Esperando la primera sincronización» en ámbar durante su primera hora; cada fila identifica la casa.
Revisa el enlace en Canales y, si todos están viejos,
GitHub → Actions → Scheduled crons. El correo comprueba configuración, no entrega: ante un correo
ausente revisa Resend → Logs. El historial del resumen diario no se muestra porque la sesión no tiene
permiso de lectura. Actualiza la página para volver a comprobar.

## Importar de Airbnb

Una vez por semana, descarga en Airbnb **Ganancias → Pendientes → Descargar CSV** y
**Ganancias → Pagados → Descargar CSV**. En el panel, abre **Dinero → Importar**
(`/app/finance/importar`), elige cualquiera de los archivos y pulsa **Ver vista previa**.
También encontrarás el enlace en Ajustes → Canales. Solo el dueño puede importar.

Vincula cada anuncio con su casa: la vista previa se actualiza automáticamente y puedes refrescarla
con **Actualizar vista previa**. Después de la primera importación, el navegador recuerda las casas
para esta organización; también se proponen a partir de ingresos previos coincidentes. Si hay ingresos pagados en USD,
indica el tipo de cambio a soles. Después pulsa **Importar**. Pendientes completa los datos
del calendario y guarda cuánto queda por cobrar y su fecha prevista; no crea ingresos.
Pagados completa el calendario y registra lo depositado en Dinero. Puedes repetir el archivo:
si el importe cambió, se corrige el ingreso anterior de Airbnb.

- **Se guardará como por cobrar**: reserva de Pendientes que reemplaza la instantánea de cobros.
- **Se importará**: reserva pagada válida para procesar.
- **Ya importada**: el ingreso ya estaba registrado; no se duplica.
- **Se actualizará**: se corregirá un ingreso previo de Airbnb.
- **Se registrará al terminar la estadía**: vuelve a importar el archivo cuando termine para registrar el ingreso.
- **Con advertencia** (aviso ámbar junto al estado): requiere revisar el detalle, por ejemplo un importe
  que no cuadra o una reserva pendiente que no coincide con el calendario. Cuenta en «para revisar a mano».
- Las notas pequeñas en gris son informativas: faltan datos opcionales, se aplicó un ajuste o una reserva
  pagada antigua ya no está en iCal. No aumentan el contador de revisión; el ingreso pagado sí se registra.
- **Error**: revisa el archivo o el cargo a mano. En Pagados las demás filas continúan; en Pendientes corrige todas las filas antes de reemplazar la lista.
- **Ignorada**: transferencia bancaria, reserva cancelada, cancelación sin costo u otro tipo que
  no crea ingreso. Los ajustes válidos se incluyen en su reserva.

La conciliación de depósitos es informativa: una diferencia puede corresponder a otro período.
Al terminar, revisa las filas «para revisar a mano» antes de registrar movimientos adicionales.


### Airbnb por cobrar y pagado

Dinero tiene un solo botón **Importar**. Elige primero el CSV: se reconoce Airbnb o la plantilla de ingresos y gastos, y el formulario conserva ese archivo. Para descargar la plantilla usa **Usar la plantilla de ingresos y gastos**.

En Airbnb descarga **Ganancias → Pendientes → Descargar CSV** y **Ganancias → Pagados → Descargar CSV** por separado. **Pendientes = por cobrar, no es ingreso; Pagados = ingreso depositado; subir dos veces no duplica**. Antes de importar, empareja cada anuncio con su casa.

Pendientes reemplaza la lista completa de por cobrar: usa siempre la exportación completa y más reciente. Una exportación Pendientes vacía con cabecera válida permite quitar todo el saldo y lo advierte en la vista previa. Las reservas que faltan se quitan (pagadas o canceladas); el resultado muestra cuántas se guardaron y cuántas se quitaron. Si hay filas inválidas, corrige el archivo antes de guardar la instantánea. Pagados registra ingresos; una referencia ya pagada nunca se suma al saldo pendiente.

Solo el dueño ve la tarjeta **Airbnb** en Dinero: saldo y número de reservas por moneda, próximo pago, pagado este año (año de Lima) y última importación. Toca el saldo por cobrar para ver código, casa, fechas, neto y cobro previsto; **atrasado** significa que la fecha prevista ya pasó. Los importes PEN y USD se muestran por separado. La lista de por cobrar no almacena nombres ni teléfonos.


## Imprimir el inventario

En **Sitio → Inventario**, elige un espacio y pulsa **Imprimir hoja**, o elige una unidad y pulsa **Imprimir toda la casa**. Selecciona español, inglés o ambos: se abre una pestaña con el diálogo del navegador para imprimir en A4 o guardar como PDF (también desde el celular). Cada espacio empieza en una página nueva; solo aparecen objetos visibles para huéspedes, nombres y cantidades, nunca notas internas ni costos. El logo y los colores vienen de la apariencia del sitio. Por ahora no se incluye enlace a la guía privada porque los enlaces existentes no están asociados a una unidad ni conservan una URL recuperable.
