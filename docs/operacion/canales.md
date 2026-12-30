# Canales: exclusividad y retrasos (SD-1168)

Para el dueño. Sirve para comprobar que una reserva en un canal cierra las fechas en los demás, y para anotar
cuánto tarda cada uno. Cómo conectar un calendario: [`docs/ayuda/05-canales.md`](../ayuda/05-canales.md).

## Qué bloquea qué hoy

Con **Ajustes → Alquiler exclusivo** activado (SD-1191), cualquiera de las tres ocupa toda la propiedad: las nueve
casillas quedan bloqueadas. Con el interruptor apagado (así viene):

| Se ocupa | Villa I (13) | Villa II (9) | Villa Completa (22) |
|---|---|---|---|
| **Villa I** | bloqueada | **libre** ⚠️ | bloqueada |
| **Villa II** | **libre** ⚠️ | bloqueada | bloqueada |
| **Villa Completa** | bloqueada | bloqueada | bloqueada |

Vale igual para web, cotización, reserva manual, bloqueo manual, Airbnb y Booking, siempre que Villa Completa tenga
marcadas las dos villas en **Sitio → Unidades reservables → Villa Completa → Esta unidad se compone de…**.

⚠️ Apagado, Villa I y Villa II se pueden alquilar a la vez a dos grupos distintos. Si alquilas a un solo grupo, activa
**Alquiler exclusivo**. Si alguna fecha futura ya tiene las dos villas ocupadas (por ejemplo, porque bloqueaste a mano la
otra), no se activa y te muestra esas fechas: quita el bloqueo que sobra y vuelve a intentarlo.

Además:

- El día de salida queda libre para otra entrada.
- Una reserva no cambia de fechas: se cancela y se registra de nuevo. Revisa antes que las fechas nuevas estén libres.
- Un calendario externo avisa tarde. Si dos huéspedes reservan en canales distintos durante ese retraso, el sistema no
  puede impedirlo: conserva la primera que recibió y muestra la otra como **conflicto** en Canales.

La prueba automática es `supabase/tests/0063_exclusivity_matrix.test.sql`, con el interruptor apagado y activado.

## Antes de empezar

Cada anuncio necesita su propio calendario conectado, en **Ajustes → Canales (Airbnb/Booking)**. Al preparar el plan
(2026-12-28), producción tenía **1 calendario conectado para 2 anuncios de Airbnb**, y Booking estaba sin verificar.

| Villa | Canal | ¿Existe el anuncio? | Enlace del canal guardado aquí | Enlace de aquí importado en el canal |
|---|---|---|---|---|
| Villa I | Airbnb | | [ ] | [ ] |
| Villa II | Airbnb | | [ ] | [ ] |
| Villa Completa | Airbnb | | [ ] | [ ] |
| Villa I | Booking | | [ ] | [ ] |
| Villa II | Booking | | [ ] | [ ] |
| Villa Completa | Booking | | [ ] | [ ] |

Los enlaces son secretos: no los pegues en este archivo ni en un chat.

Usa **bloqueos**, no reservas reales, en fechas lejanas y libres (por ejemplo, 2 noches dentro de 8 meses). Anota la
hora de cada paso y borra los bloqueos al terminar.

## Prueba A: del canal hacia el sistema

Repite por cada fila conectada de la tabla anterior.

1. [ ] En Airbnb o Booking, bloquea 2 noches en el calendario de ese anuncio. Anota la hora.
2. [ ] No pulses **Sincronizar ahora**: así mides el retraso real. El sistema lee los calendarios cada 15 minutos
   aproximadamente (GitHub puede demorarlo algo más).
3. [ ] En **Calendario**, comprueba que esas noches aparecen ocupadas en la villa correcta. Anota la hora.
4. [ ] Comprueba que las villas relacionadas también aparecen ocupadas, según la tabla «Qué bloquea qué hoy».
5. [ ] En la web, pide cotizar esas fechas para Villa Completa: debe decir que no están disponibles.
6. [ ] Quita el bloqueo en el canal y anota cuándo se liberan las noches aquí.

Si en el paso 3 no aparece nada después de 1 hora: pulsa **Sincronizar ahora** y mira el último error de ese calendario.

Airbnb puede marcar solo los anuncios enlazados como «Not available». Si ese bloqueo ya está cubierto por la reserva
original, el sistema no lo duplica (SD-1160).

## Prueba B: del sistema hacia el canal

1. [ ] En **Calendario**, bloquea a mano 2 noches de **Villa Completa**. Anota la hora.
2. [ ] Abre el calendario de cada anuncio en Airbnb y Booking. Las tres villas deben quedar cerradas esas noches.
   Anota la hora en que cada una se cierra.
3. [ ] Para no esperar, usa la opción del canal para actualizar el calendario importado, si la ofrece. Anótalo como «forzado».
4. [ ] Borra el bloqueo y anota cuándo se reabren las fechas.
5. [ ] Repite con **Villa I**: deben cerrarse los anuncios de Villa I y Villa Completa (los tres, con Alquiler exclusivo).
6. [ ] Repite con **Villa II**: deben cerrarse los anuncios de Villa II y Villa Completa (los tres, con Alquiler exclusivo).

El enlace de exportación entrega siempre los datos del momento. El retraso en este sentido depende de cada cuánto lo
lee el canal, y eso no se controla desde aquí.

## Retrasos medidos

Rellena una fila por medición. Haz al menos 3 por calendario y sentido, a distintas horas, y quédate con el **peor** valor.

| Fecha | Villa | Canal | Sentido (canal→sistema / sistema→canal) | Hora del cambio | Hora en que se vio | Retraso | ¿Forzado? | Notas |
|---|---|---|---|---|---|---|---|---|
| | | | | | | | | |
| | | | | | | | | |
| | | | | | | | | |
| | | | | | | | | |
| | | | | | | | | |
| | | | | | | | | |

### Resumen

| Canal | Peor retraso canal→sistema | Peor retraso sistema→canal | Fecha de la medición |
|---|---|---|---|
| Airbnb | | | |
| Booking | | | |

## Si algo falla

- **Una villa relacionada sigue libre** (y no es un caso ⚠️ con Alquiler exclusivo apagado): bloquéala a mano y avisa con la villa, las fechas y el canal.
- **Aparece un conflicto**: compara las dos reservas en sus canales. Si son dos huéspedes distintos, contacta primero al
  más reciente. Usa **Ya lo revisé · ocultar** solo si es la misma reserva.
