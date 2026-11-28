# Uso de inteligencia artificial en Cierre que Enseña

## Durante el desarrollo

**OpenAI Codex.** Mentoria y guia para el desarrollo del programa.
**Claude Code.** Ayudó a implementar y verificar el arranque aislado de PostgreSQL 16 y n8n, el ensamblado inicial de workflows, la carga del banco sintético y el doble HTTP de Ollama. Su uso principal fue para una revisión independiente del diseño relacional, la concurrencia y la recuperación ante fallos. La revisión solo se da por realizada cuando se incorpora su evidencia al registro de entrega.Se ejecutaron pruebas de arranque y reconexión, persistencia de datos entre reinicios, autenticación del webhook de instalación e integridad del paquete mediante SHA-256

El equipo es responsable de revisar los cambios asistidos por IA y de aceptar los resultados de las pruebas. Las pruebas automáticas con datos ficticios respaldan la verificación técnica. La calibración de las preguntas de lectura y la medición del impacto educativo requieren evidencia de un piloto posterior.

## Durante el uso de la aplicación

**Ollama con el modelo local `qwen3:4b-instruct-2507-q4_K_M`.** En el perfil real, el workflow de refuerzo usa el modelo para adaptar una actividad del catálogo al diagnóstico agregado del grupo, los materiales disponibles y el tiempo indicado. La solicitud al modelo contiene contexto de la actividad y métricas agregadas. Los nombres, números de lista, respuestas individuales, adaptaciones y credenciales quedan fuera de la solicitud.

La aplicación valida la estructura del borrador y sus restricciones de tiempo, materiales y pasos. La docente puede editarlo y debe aprobarlo antes de abrir la actividad de cierre. Si la generación falla o se agota el plazo, la aplicación ofrece la plantilla del catálogo para revisión y aprobación. La calificación de las respuestas y el cálculo del panel se realizan con reglas del banco y consultas a PostgreSQL.

El perfil mock simula la respuesta de Ollama con datos sintéticos. La aceptación de la inferencia real y su latencia se registra por separado en el caso T-06 de la guía de integración
