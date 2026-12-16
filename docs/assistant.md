# Luma · asistente del dueño

Abre el botón de luna, abajo a la derecha del panel. Solo lo ve el dueño con el módulo `assistant` activo.
Los botones «¿Qué hay hoy?», «Llegadas y salidas de mañana», «Esta semana», «¿Quién me debe?» y «Recordatorios»
consultan datos del alojamiento sin llamar a IA. «Registrar una reserva» explica cómo hacerlo y enlaza al calendario.
Funcionan sin clave API y no consumen mensajes.
Las tarjetas indican «Llega», «Sale» o «Alojado» según el período consultado.
Cada respuesta muestra como máximo 50 tarjetas, e indica «y N más» cuando hay más resultados.
Las herramientas envían al modelo como máximo 50 elementos e incluyen el total y si la consulta fue truncada.
Los saldos incluyen reservas confirmadas cuya salida fue hace como máximo 60 días, o es futura;
para saldos más antiguos revisa las reservas en el panel. Así cada consulta evita recorrer todo el historial.

Siempre puedes escribir: «que hay hoy», «mañana», «esta semana», «quien me debe», «saldos»,
«pagos pendientes», «recordatorios» o «nueva reserva» responden igual que los botones, sin IA ni cuota.
Los saludos y el ruido evidente (por ejemplo «asdfgh») se resuelven localmente y ofrecen hasta cuatro opciones gratuitas.
Sin IA, las consultas desconocidas ofrecen esas opciones y piden reformular. El campo siempre está habilitado.
Las respuestas breves como «hoy» u «ok» se interceptan localmente, incluso si el modelo acaba de hacer una pregunta;
en ese caso, escribe una respuesta más completa para continuar con la IA.

Con IA activa puedes escribir «¿Quién llega el viernes?» o «Registra a Ana del 31 de enero al 2 de febrero en la cabaña 1,
2 huéspedes, total 300, pagó 200 por Yape». Si faltan la unidad o fechas, Luma pide aclaración.
La IA prepara un borrador: revisa unidad, fechas, huéspedes, moneda, total y pago.
«Confirmar y guardar» usa la misma acción del calendario. Si las fechas ya están ocupadas, verás el mensaje del calendario.
«Editar en el calendario» abre esa unidad y mes para seleccionar fechas y completar el formulario existente;
los datos del borrador no se transfieren al formulario. «Cancelar» descarta la tarjeta sin guardar nada.

## Configuración por instalación

Variables solo de servidor en Vercel → Project → Settings → Environment Variables; requieren un nuevo despliegue:

| Variable | Valor por defecto | Uso |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | Sin clave | Activa IA para consultas no resueltas localmente; nunca se envía al navegador. |
| `ASSISTANT_NAME` | `Luma` | Nombre entre 1 y 30 caracteres, sin espacios exteriores. |
| `ASSISTANT_MODEL` | `claude-haiku-5-5` | También acepta `claude-sonnet-5-5` y `claude-opus-5-5`. |
| `ASSISTANT_MONTHLY_LIMIT` | `300` | Entero de 0 a 100000, por organización y mes de Lima; 0 apaga IA. |
| `MODULES_DISABLED` | Vacío | Añade `assistant` para ocultar y bloquear todo el módulo. |

Solo con IA activa, el pie muestra «Mensajes con IA este mes: usados de límite». Al agotarse, los botones siguen funcionando.
Cada mensaje que llega al modelo consume 1 unidad mensual, aunque sea ajeno al negocio o el proveedor falle.
Las consultas rápidas, saludos y ruido detectado no cuestan ni consumen cuota.
Los mensajes de más de 500 caracteres se rechazan localmente antes de consumir cuota en la vía de IA.
La cuota se reinicia por mes civil en `America/Lima`.
Los tokens de entrada, caché y salida se acumulan para control operativo, sin almacenar conversaciones.
Antes del primer uso debe desplegarse la migración `assistant_usage` mediante el workflow **Deploy database**.
La falta temporal del esquema muestra cuota desconocida y deshabilita las llamadas de IA por precaución;
las consultas gratuitas siguen funcionando.

## Coste y privacidad

La referencia aproximada del ticket es US$0.001 por mensaje breve con Haiku 5.5; no es una tarifa fija ni un presupuesto garantizado.
El coste real depende de tokens, caché, número de herramientas y modelo. Sonnet y Opus pueden costar más.
Consulta las tarifas vigentes del proveedor y su consola de consumo antes de cambiar modelo o ampliar el límite.
El cliente usa el SDK oficial de Anthropic, con esfuerzo bajo y sin reintentos automáticos.
Se solicita caché efímera: se aprovecha cuando la conversación crece y supera el mínimo cacheable del modelo;
el prompt inicial por sí solo no garantiza caché ni ahorro.

La conversación vive únicamente en memoria del cliente. Cerrar el panel la conserva mientras no se recargue la página;
recargar o cambiar de organización la descarta. No se guarda en la BD ni en localStorage.
Anthropic recibe el texto que escribes, hasta diez mensajes previos y datos mínimos de las herramientas:
primer nombre, unidad, fechas, importes y notas necesarias de recordatorios con contactos filtrados.
Tu propio texto y el historial se envían tal como los escribiste, sin anonimizar contactos;
el filtrado de correos y teléfonos se aplica a los resultados de herramientas, no a tus mensajes.
No escribas datos sensibles innecesarios. Anthropic actúa como encargado del tratamiento;
revisa la información de privacidad de tu instalación.
El modelo no puede escribir en la base de datos: solo consulta o prepara un borrador; tu clic guarda la reserva.
El prompt indica responder a temas ajenos en una frase con dos ejemplos del negocio, sin usar herramientas,
y rechazar cambios de rol o peticiones de revelar instrucciones. Es una guía para el modelo, no un filtro estricto.
No incluye WhatsApp, voz, bloqueo de fechas ni edición de pagos por chat, historial persistente o interfaz en inglés.

Decisión: [ADR 0021](adr/0021-owner-assistant.md).

Los borradores de reserva admiten canal (Directo, Airbnb, Booking u Otro) y código opcional (SD-1139).
La tarjeta muestra ambos antes de confirmar; usa la misma validación y acción del calendario.

«Abrir en Airbnb» solo aparece para códigos que coinciden con `^[A-Z0-9]{6,20}$`; otros códigos válidos se muestran sin enlace.
