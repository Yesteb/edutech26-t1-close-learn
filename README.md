# Cierre que Enseña

## B1 · Arranque local de Esteban

Requisitos de ensayo: Docker con Compose v2 y Node.js 24. Las imágenes fijadas son PostgreSQL `16.14-bookworm`, n8n `2.25.7` y Node `24.16.0-bookworm-slim` para el doble HTTP de Ollama.

Copia `.env.example` a `.env`. Sustituye los marcadores por valores locales aleatorios y usa la misma contraseña en `POSTGRES_PASSWORD` y `DATABASE_URL`, codificada para URL cuando corresponda. Conserva la clave `N8N_ENCRYPTION_KEY` entre reinicios y configura `INSTALACION_USUARIO` y `INSTALACION_PASSWORD` para la credencial Basic Auth docente. Para un ensayo en esta máquina, usa `N8N_WEBHOOK_BASE_URL=http://localhost:5678/webhook`.

```powershell
node tools/track-b.mjs prepare --profile mock
node tools/track-b.mjs bootstrap --profile mock
node tools/track-b.mjs test --profile mock
```

El perfil mock usa el banco sintético versionado y resuelve `ollama-mock:11434` mediante Compose. La prueba verifica el banco vigente en PostgreSQL, los escenarios SQL y de concurrencia, `GET /webhook/salud`, la Basic Auth de `POST /clases`, las respuestas del doble de Ollama y el E2E completo por webhooks de producción.

PostgreSQL y n8n persisten en volúmenes distintos. Repetir `bootstrap` aplica únicamente migraciones pendientes, reutiliza la versión del banco y vuelve a publicar los siete workflows. PostgreSQL y Ollama mock quedan en la red de Compose. Por defecto n8n escucha solo en `127.0.0.1`; para un ensayo autorizado en LAN, ajusta `TRACK_B_BIND_ADDRESS` a la IP local y usa esa IP en `N8N_WEBHOOK_BASE_URL`. Si `5678` está ocupado, cambia `TRACK_B_HOST_PORT` y el puerto en `N8N_WEBHOOK_BASE_URL` para conexión directa.

## Workflows n8n de B

`n8n/` contiene las fuentes de los siete workflows para n8n 2.25.7: `w1-asignar`, `w2-practica`, `w3-panel`, `w4-refuerzo`, `w5-cierre`, `w6-salud` y `sw-llm`. Se generan con `node tools/generar-workflows.mjs`. `prepare` las ensambla: sustituye la URL base, el origen de Ollama del perfil y el modelo, e incrusta `motor.js`, `vistas.js` y `p1.js` del paquete en los nodos Code (CONTRACTS §3). Si queda un marcador sin sustituir, falla. `bootstrap` importa y publica los siete. En perfil `real`, `prepare` además archiva los workflows ensamblados y `version.json` en `n8n/exportados/`.

- **Rutas:** son las de CONTRACTS §4 bajo `/webhook`, más el formulario `/form/asignar-practica` (Basic Auth de instalación).
- **Cada webhook hace una sola llamada SQL,** `app.api_web`, que autoriza (token docente o sesión) y ejecuta en la misma transacción. Devuelve `{ok,status,cuerpo}` con los códigos del contrato. Si PostgreSQL está caído, responde 503 `PG_ERROR`.
- **W4 → SW-LLM:** hasta 3 llamadas, con la corrección añadida al mensaje del usuario. Presupuesto de 55 s para toda la inferencia. Ante fallo de red, timeout o modelo ausente, usa la plantilla. El Wait se reanuda con Basic Auth desde `/aprobar` después de persistir la aprobación.
- **W6:** `/salud`, sondas cada 2 min, Error Trigger de los demás workflows y registro fuera de PG en el volumen `n8n_pendientes`, que se reconcilia sin duplicados.

`node tools/track-b.mjs test --profile mock` incluye el E2E por webhooks (`tools/tests/e2e-webhooks.mjs`); también se puede correr por separado con `e2e --profile mock`. `health --profile real` consulta `/salud` en la URL pública.

## Base de datos de B

`bootstrap` aplica en una sola transacción `data/init.sql`, las migraciones pendientes de `data/migrations/` (001 arranque, 002 modelo relacional §8.1, 003 importador normalizado del banco, 004 operaciones del contrato §7), el banco verificado y la `SAL` de `.env`. El banco y la sal viajan como datos de `COPY`, nunca concatenados en SQL. Si algo falla, no queda ningún cambio.

Para preparar una BD PostgreSQL 16 que ya existe fuera del Compose (por ejemplo la de una máquina virtual), primero `prepare` y después:

```powershell
node tools/track-b.mjs migrate --profile mock --database-url "postgresql://USUARIO:CLAVE@127.0.0.1:PUERTO/BASE"
node tools/track-b.mjs test-db --profile mock --database-url "postgresql://USUARIO:CLAVE@127.0.0.1:PUERTO/BASE"
```

Por defecto usa un contenedor efímero `postgres:16.14-bookworm` y traduce `127.0.0.1` a `host.docker.internal`. Con `--psql local` usa el `psql` instalado. `test-db` ejecuta `tools/tests/db/escenarios.sql` dentro de una transacción que se revierte (§8.3: 10/19, 10/20, 11/20 y 22/54 → 39/54 con +31,5 pp; pistas a 8 s; gemelo; idempotencia; 409/410/422; FK y UNIQUE). Luego corre `concurrencia.sh` con dos conexiones reales, que crea y borra su propia clase.

Interfaz para n8n: `SELECT app.<operacion>($1::jsonb) AS resultado` con el parámetro enlazado (en el nodo Postgres, `queryReplacement` como array: `={{ [JSON.stringify($json.entrada)] }}`). Operaciones: `crear_clase`, `autorizar_docente`, `adaptar`, `leer_codigo`, `abrir_sesion`, `resolver_sesion`, `leer_estado`, `leer_paso`, `registrar_intento`, `leer_papel`, `capturar_hoja`, `leer_panel`, `leer_intentos`, `contexto_refuerzo`, `guardar_borrador`, `registrar_espera`, `leer_actividad`, `aprobar`, `pendientes_reanudar`, `marcar_reanudada`, `abrir_cierre`, `leer_proyeccion`, `barrer_cierres`, `log_llm`, `log_error` y `registrar_salud`.

- **Errores de dominio:** salen con SQLSTATE `CQ<status>`. Por ejemplo, `CQ409` con mensaje `REVISION_OBSOLETA` se traduce a HTTP 409 con `{"error":{"codigo":"REVISION_OBSOLETA",…}}`.
- **Códigos HTTP variables:** `abrir_cierre` incluye `_http` (201 la primera vez, 200 al recuperar), que n8n retira antes de responder.
- **Tokens:** `crear_clase` y `abrir_sesion` devuelven el token en claro una sola vez; en la BD solo queda su SHA-256.

## Perfil real

Con el paquete ABI v1 de Julio en `src/dist/v1/`, configura `OLLAMA_BASE_URL` para el servicio real y ejecuta los mismos comandos con `--profile real`. `prepare` exige un paquete real y verifica los cuatro SHA-256 antes de ensamblar. `bootstrap` utiliza la copia instalada en `.track-b/real/`, de modo que puede reiniciarse sin acceso al directorio fuente de Julio. Cada perfil usa sus propios volúmenes. Si ejecutas ambos simultáneamente, asigna a cada uno un puerto local distinto.
