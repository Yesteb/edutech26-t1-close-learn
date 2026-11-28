# Cierre que Enseña

## B1 · Arranque local de Esteban

Requisitos de ensayo: Docker con Compose v2 y Node.js 24. Las imágenes fijadas son PostgreSQL `16.14-bookworm`, n8n `2.25.7` y Node `24.16.0-bookworm-slim` para el doble HTTP de Ollama.

Copia `.env.example` a `.env`. Sustituye los marcadores por valores locales aleatorios y usa la misma contraseña en `POSTGRES_PASSWORD` y `DATABASE_URL`, codificada para URL cuando corresponda. Conserva la clave `N8N_ENCRYPTION_KEY` entre reinicios y configura `INSTALACION_USUARIO` y `INSTALACION_PASSWORD` para la credencial Basic Auth docente. Para un ensayo en esta máquina, usa `N8N_WEBHOOK_BASE_URL=http://localhost:5678/webhook`.

```powershell
node tools/track-b.mjs prepare --profile mock
node tools/track-b.mjs bootstrap --profile mock
node tools/track-b.mjs test --profile mock
```

El perfil mock usa el banco sintético versionado y resuelve `ollama-mock:11434` mediante Compose. La prueba verifica el banco instalado en PostgreSQL, `GET /webhook/salud`, el webhook de instalación con Basic Auth y las respuestas de Ollama a `/api/tags` y a la petición JSON de `/api/chat` del contrato.

PostgreSQL y n8n persisten en volúmenes distintos. Repetir `bootstrap` aplica únicamente migraciones pendientes, reutiliza la versión del banco y vuelve a publicar los workflows de B1. PostgreSQL y Ollama mock quedan en la red de Compose. Por defecto n8n escucha solo en `127.0.0.1`; para un ensayo autorizado en LAN, ajusta `TRACK_B_BIND_ADDRESS` a la IP local y usa esa IP en `N8N_WEBHOOK_BASE_URL`. Si `5678` está ocupado, cambia `TRACK_B_HOST_PORT` y el puerto en `N8N_WEBHOOK_BASE_URL` para conexión directa.

## Perfil real

Con el paquete ABI v1 de Julio en `src/dist/v1/`, configura `OLLAMA_BASE_URL` para el servicio real y ejecuta los mismos comandos con `--profile real`. `prepare` exige un paquete real y verifica los cuatro SHA-256 antes de ensamblar. `bootstrap` utiliza la copia instalada en `.track-b/real/`, de modo que puede reiniciarse sin acceso al directorio fuente de Julio. Cada perfil usa sus propios volúmenes. Si ejecutas ambos simultáneamente, asigna a cada uno un puerto local distinto.
