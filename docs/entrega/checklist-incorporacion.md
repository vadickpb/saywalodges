# Checklist de incorporación de HostStay

Cliente: {{cliente}} · Dominio: {{dominio}} · Responsable: {{responsable}} · Fecha: {{fecha}}.

Marca cada paso solo cuando guardes su evidencia en el expediente privado del cliente. Los enlaces al runbook son para el proveedor; el cliente usa los capítulos del manual. Este checklist no autoriza a un agente a aplicar cambios en producción.

- [ ] **Qué:** 1. Firmar contrato revisado por abogado y recibir el primer pago del 50 %, según tu proforma.

  **Quién:** Cliente y proveedor; abogado revisa.

  **Cómo se verifica:** Contrato firmado y abono comprobado en el expediente privado.

  **Enlace:** [Borrador legal](../legal/contrato-licencia-mantenimiento.md); [runbook 1](../runbook-instalacion.md#1-datos-del-cliente); [cap. 1](../ayuda/01-entrar.md).

- [ ] **Qué:** 2. Comprar o transferir el dominio a nombre del cliente y configurar sus direcciones.

  **Quién:** Cliente compra o transfiere; proveedor configura.

  **Cómo se verifica:** Titularidad confirmada; dominio público y panel abren con conexión segura; `www` redirige si se acordó.

  **Enlace:** [Runbook 5](../runbook-instalacion.md#5-dns-manual-en-el-proveedor-del-dominio); [cap. 1](../ayuda/01-entrar.md).

- [ ] **Qué:** 3. Completar el alta técnica con `npm run install-client`.

  **Quién:** Proveedor autorizado; dueño ejecuta los pasos de producción que le corresponden.

  **Cómo se verifica:** Ensayo revisado, instalación terminada, contraseña fijada por el cliente y acceso probado; registro para futuras actualizaciones preparado.

  **Enlace:** [Runbook 0–4](../runbook-instalacion.md#0-antes-de-empezar-una-vez), [6](../runbook-instalacion.md#6-primer-despliegue), [9](../runbook-instalacion.md#9-entregar-al-cliente) y [10](../runbook-instalacion.md#10-registrar-la-instalación-para-las-actualizaciones-manual-una-vez-por-cliente); [cap. 1](../ayuda/01-entrar.md).

- [ ] **Qué:** 4. Cargar casas, tarifas, fotos e historial incluido; obtener aprobación de textos legales del cliente. Sitio publicado y visible en /es y /en.

  **Quién:** Proveedor carga; cliente y proveedor verifican la web pública; cliente valida contenido y abogado revisa legales.

  **Cómo se verifica:** Cliente y proveedor abren `https://{{dominio}}/es` y `https://{{dominio}}/en` en una ventana privada y comprueban que la web responde en tu dominio con tus casas activas. Revisan también en móvil casas, capacidades y cotización; concilian el historial si se incluye y guardan la aprobación escrita de textos legales.

  **Enlace:** [Runbook 9](../runbook-instalacion.md#9-entregar-al-cliente); [cap. 12](../ayuda/12-tarifas.md), [15](../ayuda/15-importar.md), [17](../ayuda/17-casas.md), [20](../ayuda/20-inventario.md); [borrador legal](../legal/contrato-licencia-mantenimiento.md).

- [ ] **Qué:** 5. Verificar correo, cobros, iCal por unidad, tareas automáticas, respaldos y salud.

  **Quién:** Proveedor verifica configuración; cliente confirma cuentas y recepción.

  **Cómo se verifica:** Dominio Resend verificado y correo de prueba recibido; cuentas activas en la moneda correcta; calendarios probados en ambos sentidos; tareas automáticas en verde; respaldo reciente y recuperación de prueba documentada; Installation health en verde (HTTP 200, sin problemas).

  **Enlace:** [Runbook 7](../runbook-instalacion.md#7-cron-manual), [8](../runbook-instalacion.md#8-resend-manual), [11](../runbook-instalacion.md#11-monitoreo-manual-una-vez-por-cliente); [producción](../produccion.md), [salud](../health.md); [cap. 5](../ayuda/05-canales.md), [23](../ayuda/23-cuentas-cobro.md), [26](../ayuda/26-pedir-ayuda.md).

- [ ] **Qué:** 6. Hacer una reserva de prueba controlada y cancelarla.

  **Quién:** Cliente con proveedor.

  **Cómo se verifica:** Cotización, enlace, comprobante de prueba, revisión, correo y ocupación correctos; cancelación libera fechas; cualquier devolución se acuerda y verifica fuera del sistema.

  **Enlace:** [Runbook 9](../runbook-instalacion.md#9-entregar-al-cliente); [cap. 6](../ayuda/06-cotizar.md), [7](../ayuda/07-aprobar-pago.md), [9](../ayuda/09-cancelar.md).

- [ ] **Qué:** 7. Dar capacitación de dos horas, grabada con permiso, y entregar manual y tutoriales disponibles.

  **Quién:** Proveedor enseña; cliente y personal practican.

  **Cómo se verifica:** Cliente crea una cotización, bloquea fechas y pide ayuda sin asistencia; recibe grabación privada y enlaces que abren; no se prometen videos aún no grabados.

  **Enlace:** [Runbook 9](../runbook-instalacion.md#9-entregar-al-cliente); [manual](../ayuda/README.md), [cap. 26](../ayuda/26-pedir-ayuda.md).

- [ ] **Qué:** 8. Firmar acta revisada y recibir el segundo pago del 50 %, según tu proforma.

  **Quién:** Cliente y proveedor.

  **Cómo se verifica:** Acta firmada, observaciones y fechas de garantía registradas; abono comprobado; bienvenida enviada.

  **Enlace:** [Runbook 9](../runbook-instalacion.md#9-entregar-al-cliente); [acta](acta-de-entrega.md), [bienvenida](correo-bienvenida.md); [cap. 1](../ayuda/01-entrar.md).

- [ ] **Qué:** 9. Agendar seguimiento a los días 7, 30 y 90.

  **Quién:** Proveedor y cliente.

  **Cómo se verifica:** Tres citas acordadas; en cada una se registran dificultades, responsable y cierre; al día 90 se revisan fin de garantía e inicio de mantenimiento según el contrato.

  **Enlace:** [Runbook 9](../runbook-instalacion.md#9-entregar-al-cliente); [seguimiento](seguimiento-7-30-90.md); [cap. 26](../ayuda/26-pedir-ayuda.md).


Evidencias privadas: {{carpeta_evidencias}}. Observaciones pendientes y responsables: {{observaciones}}. No marques «entregado» si faltan pruebas necesarias para recibir reservas.
