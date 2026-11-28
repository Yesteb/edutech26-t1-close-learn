# Integración real con el track de Esteban

Ejecutada siguiendo `INTEGRATION_GUIDE.md` (§§2–4), con ambas ramas ya mergeadas en `main` (PRs #1 y #2 de GitHub). El merge de Git **no tuvo ningún conflicto** (las rutas de A y B no se solapan, exactamente como exige la guía). Lo que sí reveló problemas reales fue la **ejecución** de la integración: el paquete ABI de A (`src/dist/v1/`) cargado por el ensamblador real de B (`node tools/track-b.mjs prepare|bootstrap|test --profile real`), contra Postgres y n8n reales en Docker, sin Tailscale ni Ollama físico (no disponibles en este entorno de desarrollo — ver la sección "Lo no verificable aquí" al final).

## Procedimiento ejecutado

```powershell
node src/tools/track-a.mjs build
node tools/track-b.mjs prepare --profile real
node tools/track-b.mjs bootstrap --profile real
node tools/track-b.mjs test --profile real
node tools/track-b.mjs e2e --profile real --caso todo
```

`bootstrap` levanta Postgres 16 y n8n 2.25.7 reales vía Docker Compose, corre las cinco migraciones (`data/migrations/001`…`005`), importa y valida mi banco real contra el validador SQL de Esteban (`app._validar_banco`/`app._normalizar_banco`), publica los 7 workflows (W1–W6 + SW-LLM) con mi `motor.js`/`vistas.js`/`p1.js` reales insertados en sus nodos Code, e importa las credenciales. `test` corre 69 verificaciones SQL (escenarios §8.3, idempotencia, concurrencia, FK/UNIQUE/CHECK) más la salud por HTTP. `e2e` es una prueba de caja negra: solo toca los webhooks `/webhook/...` de producción, igual que lo haría un navegador real.

## Resultado final

- **A (local):** 72/72 pruebas (`node src/tools/track-a.mjs test`).
- **B — SQL (`test --profile real`):** **69/69** verificaciones correctas.
- **B — E2E por webhooks (`e2e --profile real --caso todo`):** **34/36**. Las 2 que no pasan son, honestamente, imposibles de pasar en este entorno: esperan `origen:"ia"` y `semaforo:"verde"`, y aquí no hay un Ollama real escuchando (mismo motivo documentado en `docs/julio/A5.md` para `verify-model`). W4 cae correctamente a la plantilla y W6 reporta ámbar — es el comportamiento **correcto** ante un Ollama caído, no un defecto.
- **T-13 medido de verdad, contra Postgres real** (no solo mi mock en memoria, a diferencia de A7): 30 intentos simultáneos, p95 ≈ 725–784 ms, por debajo de 1 s.

## Cinco discrepancias reales encontradas y corregidas

Ninguna de las cinco estaba descrita byte a byte en `CONTRACTS.md`; todas salieron a la luz solo al correr el validador y el harness SQL/E2E *reales* de Esteban contra mi banco *real* — exactamente el propósito de esta integración, no un ejercicio cosmético.

1. **`orden` de un ítem es por grupo (`destreza_codigo`,`forma`), no global.** Mi loader (`src/banco/cargar.mjs`) solo validaba el orden de los *pasos* dentro de un ítem; nunca validó el orden de los *ítems* entre sí. Los ítems de lectura (`LEC1`,`LEC2`) tenían `orden:4,5` (continuando la numeración de Matemática) y el validador SQL de Esteban los rechazó: cada grupo (destreza, forma) debe empezar en 1 y ser consecutivo, con máximo 3 ítems. Corregido a `orden:1,2`.
2. **Un gemelo solo puede apuntar a un original de forma A, y cada destreza debe tener el mismo número de ítems en A y en B.** Mis gemelos de Matemática para ítems de forma B (`G-B1`,`G-B2`,`G-B3`) violaban la primera regla (apuntaban a originales de forma B) y, además, nunca se ejecutan en tiempo real (B jamás dispara `ver_solucion`): se eliminaron. Lectura solo tenía ítems de forma A (`LEC1`,`LEC2`) sin contraparte B: se agregaron `LECB1`,`LECB2` (cierre, mismo texto, preguntas distintas) y los gemelos `LEC1-G`,`LEC2-G` que el esquema exige para todo original de forma A.
3. **Una regla `reglas_ce` solo es válida si `concepto.destreza_codigo === ítem.destreza_codigo`** (no el de la pregunta puntual). Mis tres conceptos de lectura (`CE-LEC-01/02/03`) tenían destrezas distintas (`LL.3.3.1/2/3`) mientras los ítems usaban una sola (`LL.3.3.2`); se unificó la destreza de los tres conceptos a `LL.3.3.2` — las destrezas `LL.3.3.1`/`LL.3.3.3` quedan como registro documental, sin conceptos que las referencien.
4. **`pista.parrafo_ref` es 1-based** (`CHECK (parrafo_ref > 0)` en `data/migrations/002_modelo.sql`), no 0-based como yo lo había indexado contra `texto.parrafos`. Se desplazaron los 12 valores no nulos en +1, y se corrigió `src/vistas/vistas.js` para además **resaltar visualmente** el párrafo referenciado (antes solo concatenaba todos los párrafos como texto plano sin distinguir ninguno — un gap real de T-12, no solo de numeración).
5. **Tres convenciones de nomenclatura y dos vectores numéricos eran propios de mi doble, no compartidos:** `pista_id` debía ser `<paso_id>-H<nivel>` (yo usaba `PI-N`; lo confirmó el caso SQL "CHECK: nivel de pista 4" de Esteban, que actualiza por `pista_id` literal), el ID de gemelo debía ser `<original>-G` (yo usaba `G-<original>`; lo confirmó `tools/tests/db/escenarios.sql`), `descripcion_ce`/`texto_destreza` del contexto P1 son frases **cortas** listas para el prompt del modelo, no párrafos pedagógicos (confirmado byte a byte contra el ejemplo de CONTRACTS.md §6: `"suma por componentes"`, `"denominador común"`), la solución del paso "entero" debía decir *"El denominador común es N."* (yo decía *"El menor múltiplo común de los denominadores es N."*), y los gemelos de Matemática (`A1-G`,`A2-G`,`A3-G`) tienen vectores numéricos **propios** definidos por el harness E2E de Esteban (`tools/tests/e2e-webhooks.mjs`, tabla `CORRECTA`) — yo los había construido reutilizando el vector de otro ítem existente (p. ej. `A1-G` reutilizaba el vector de `B2`), lo cual producía una respuesta correcta distinta a la que su prueba esperaba.

## Lo no verificable aquí (y por qué)

- **T-06 con Ollama real**: no hay un servidor Ollama en este entorno (mismo hallazgo que `docs/julio/A5.md`). `salud` reporta correctamente `ollama:"caido", semaforo:"amarillo"` en vez de fingir verde.
- **Tailscale / red del aula (T-09)**, **celulares físicos (T-11)**, **edición en vivo del editor de n8n (§3.5 de la guía)**: requieren hardware/red que este entorno de desarrollo no tiene. Todo lo demás de §§2–4 de `INTEGRATION_GUIDE.md` que no depende de esos tres elementos sí se ejecutó y pasó.

## Usabilidad del formulario docente (W1): PIN en vez de Basic Auth

El diálogo nativo de Basic Auth del navegador (usuario/contraseña genérico del sistema operativo) es confuso para una docente que no es programadora. Se cambió `n8n/w1-asignar.json`: el Form Trigger ya no usa `authentication: basicAuth`; en su lugar, el primer campo del formulario es "Código de acceso de la institución" (tipo `password`, enmascarado), validado dentro del propio flujo por un nodo Code con `onError: continueErrorOutput` (mismo patrón que ya usaba este workflow para el caso "PG caído"): si el código no coincide, lanza un error controlado que se enruta a una pantalla con el mensaje "Código de acceso incorrecto"; si coincide, continúa a la creación de la clase. `tools/track-b.mjs` inyecta el valor real de `INSTALACION_PASSWORD` (del `.env`) al ensamblar (`__INSTALACION_PASSWORD__`), igual que ya hacía con la URL del webhook o el origen de Ollama. **Los endpoints JSON de instalación (`POST /clases`, usado por integraciones programáticas) conservan Basic Auth sin cambios** — solo se tocó la experiencia de la docente en el formulario.

Hallazgo real durante la implementación (no obvio): el Form Trigger de n8n NO usa la etiqueta del campo como clave de envío — usa posiciones `field-0`, `field-1`, … según el orden declarado, y el servidor las remapea a la etiqueta solo al construir el `$json` de salida. Probar el envío a mano con la etiqueta como clave (en vez de `field-N`) hace que todos los campos lleguen `null`, un error fácil de confundir con un fallo de la validación del código.

Verificado tras el cambio: 69/69 SQL, 34/36 E2E (mismas 2 fallas honestas por falta de Ollama real), 72/72 en A — sin regresiones.

## Artefactos generados localmente (no versionados)

- `.env` (creado a partir de `.env.example`, con secretos aleatorios; ignorado por git).
- `n8n/exportados/` (generado por `prepare --profile real`: los 7 workflows ensamblados + `version.json`). No se agregó a git deliberadamente: es un artefacto de build 100% reproducible desde el commit actual (`node tools/track-b.mjs prepare --profile real` lo regenera), y versionarlo invitaría a que quedara desactualizado respecto del banco/motor vigentes.
- Contenedores Docker (`edutech-track-b-real-{postgres,n8n}-1`) y sus volúmenes: quedan corriendo localmente tras esta sesión; `docker compose --project-name edutech-track-b-real down` los retira si ya no se necesitan.
