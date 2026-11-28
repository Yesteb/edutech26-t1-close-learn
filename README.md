# Cierre que Enseña

**Track 1 · Problemáticas de la educación · Hackathon EduTech Eight Academy by n8n · Quito, 27–28 nov 2026**

Práctica con pistas para el estudiante, diagnóstico de errores para la docente y refuerzo comprobado en clase. Todo corre en local con n8n, Postgres y Ollama (Qwen3 4B).

> **Todos los datos de este repositorio son sintéticos.** El roster viene del dataset ficticio oficial del evento (CC0) y los intentos de práctica los genera el equipo. No hay datos de personas reales.

---

## 1. Problema

Cuando un estudiante practica matemáticas o lectura en casa y se equivoca, nadie revisa su trabajo en ese momento. Se entera después, con la nota, y no sabe en qué paso del ejercicio falló o qué parte del texto no comprendió, así que el error se repite y se acumula. En cursos grandes, el docente no alcanza a revisar cada desarrollo, y muchas familias no pueden ayudar.

Esto ocurre en un país donde, según **PISA 2025 (OCDE/INEVAL)**, 8 de cada 10 jóvenes de 15 años no alcanzan el nivel mínimo en Matemática y 6 de cada 10 no lo alcanzan en Lectura. Las dificultades ya son visibles en primaria: en **ERCE 2019**, solo el 22,9 % de los estudiantes de 7.º EGB alcanzó el mínimo en Matemática.

### Evidencia de campo (entrevistas desidentificadas)

| Código | Perfil | Hallazgo clave |
| --- | --- | --- |
| ENT-EST-01 | Estudiante de 3.º BGU, institución pública | La retroalimentación del profesor "como no entiendo el tema no me sirve de mucho". Ante un problema sin fórmula, "la doy por perdida". Usa ChatGPT para obtener respuestas y en ciencias exactas no puede resolver uno parecido sin él. **No usaría una app que nunca le dé la respuesta.** |
| ENT-DOC-01 | Docente de Lengua y Literatura, instituciones fiscales | Quienes no entienden "repiten lo que leyeron sin inferir". Evalúa con preguntas literales e inferenciales y hace diagnósticos sin nota "para que pierdan el miedo a equivocarse". Adapta para necesidades específicas con menos preguntas y más tiempo. La IA, "como ayuda, no como algo que lo solucione todo". |

**Cambios de diseño que salieron de las entrevistas:** solución del paso solo después de 3 pistas, seguida de un ejercicio gemelo; lectura con preguntas literales e inferenciales; práctica sin nota; adaptaciones para necesidades específicas; progreso e insignias sin ranking.

## 2. Usuarios y momento de uso

- **Estudiante (usuario principal):** practica desde el celular o la computadora y recibe pistas en lugar de respuestas.
- **Docente de Matemática o Lengua:** ve el diagnóstico del curso, aprueba un refuerzo y abre un cierre de 10 minutos en clase.
- **Momentos:** (1) cuando el estudiante se equivoca al practicar; (2) la docente antes de la siguiente clase; (3) los últimos 10 minutos de la clase.

## 3. Solución

1. **Práctica paso a paso con pistas (forma A).** Cada ejercicio se resuelve en 3 pasos. Al equivocarse, el estudiante recibe hasta 3 pistas escalonadas, escritas y aprobadas antes. Después de la tercera puede ver la solución del paso (con 8 s mínimos por pista) y luego debe resolver un ejercicio gemelo sin ayuda.
2. **Diagnóstico por reglas.** El sistema detecta el concepto erróneo (por ejemplo, ½ + ⅓ = 2/5, sumar numeradores y denominadores) y marca el patrón solo si aparece en al menos 2 de 3 ejercicios.
3. **Refuerzo comprobado.** Una regla elige una actividad de un catálogo con evidencia publicada (guía IES de fracciones, enseñanza recíproca, Teaching at the Right Level). Qwen la **adapta** al error, los minutos y los materiales; la docente la edita y aprueba.
4. **Cierre de 10 minutos (forma B, sin pistas).** El panel compara antes y después solo a los estudiantes que hicieron ambas formas.

**Destrezas (Currículo Priorizado EGB Media 2025):**
- M.3.1.39 · "Calcular sumas y restas con fracciones obteniendo el denominador común" (núcleo de la demo)
- LL.3.3.2 · inferencias, y LL.3.3.3 · tema e ideas principales (lectura, mismo motor)

**Qué replicamos:** pistas paso a paso y revisión docente de la IA de la Student Learning Space (SLS) de Singapur, y la práctica con pistas de ASSISTments, evaluada en un ensayo aleatorizado con 2 850 estudiantes (g = 0,18).

## 4. Arquitectura

![Arquitectura](docs/arquitectura.png)

```
Estudiante (celular/PC) ─┐
                         ├──► PC 1: n8n :5678 ──SQL──► Postgres 16
Docente (navegador) ─────┘          │
                                    └── solo W4 ──► PC 2: Ollama :11434 (qwen3 4B)
```

- **PC 1:** n8n + Postgres. Sirve la práctica, el panel y las pantallas (HTML por webhooks).
- **PC 2 (dedicada):** Ollama con Qwen3 4B. Solo la usa W4 para adaptar el refuerzo.
- **El estudiante nunca recibe texto generado en vivo por la IA:** pistas y retroalimentación salen del banco aprobado.
- Si la PC 2 se apaga, la práctica y el panel siguen funcionando y el refuerzo usa la plantilla de respaldo, marcada como tal.

### Workflows (`n8n/`)

| Workflow | Qué hace | ¿IA? |
| --- | --- | --- |
| W1 | Registrar la clase y asignar la práctica (Form Trigger) | No |
| W2 | Práctica paso a paso: califica, detecta el concepto erróneo, entrega la pista, registra el intento | No |
| W3 | Panel de la docente: patrón, paso donde más fallan, efecto de las pistas, comparación antes/después | No |
| W4 | Refuerzo: elige la actividad del catálogo, Qwen la adapta (JSON con esquema), aprobación docente (Wait) | Sí |
| W5 | Cierre de 10 minutos con la forma B | No |
| W6 | Errores y semáforo de salud de la PC 2 y Postgres | No |
| SW-LLM | Llamada a Ollama con validación, 2 reintentos y fallback | Sí |

## 5. Cómo correrlo

**Requisitos:** dos PC en la misma red (o una sola con suficiente memoria), Docker y Docker Compose en la PC 1, Ollama en la PC 2.

**PC 2 (IA):**
```bash
ollama pull qwen3:4b-instruct-2507-q4_K_M
# Exponer Ollama a la red local (por defecto solo escucha en 127.0.0.1)
OLLAMA_HOST=0.0.0.0:11434 ollama serve
```
En el firewall, permitir el puerto 11434 **solo desde la IP de la PC 1**. No abrirlo al router ni a un túnel.

**PC 1 (n8n + Postgres):**
```bash
git clone <URL_DEL_REPO> && cd cierre-que-ensena
cp .env.example .env          # completar OLLAMA_URL=http://<IP_PC2>:11434, POSTGRES_*, SAL, WEBHOOK_URL
docker compose up -d          # Postgres carga data/init.sql
curl http://<IP_PC2>:11434/api/tags   # debe listar el modelo
```
1. Abrir `http://localhost:5678`, importar `n8n/*.json` y crear las credenciales de Postgres y Ollama (Base URL = `OLLAMA_URL`).
2. Activar W1–W6.
3. Abrir el formulario de W1, registrar la clase **8vo EGB B**, importar el roster de `data/dataset-ficticio-colegio/estudiantes.csv` y cargar `data/intentos_demo_8B.csv`.
4. Abrir el panel: debe mostrar **10/19 estudiantes con el patrón**.

## 6. Datos (`data/`)

| Archivo | Origen | Uso |
| --- | --- | --- |
| `dataset-ficticio-colegio/estudiantes.csv`, `docentes.csv`, `horarios.csv` | Dataset ficticio oficial del evento (CC0) | Roster de 8vo EGB B (EST-021 a EST-040), DOC-02 (Matemática), DOC-04 (Lengua), bloques de clase |
| `intentos_demo_8B.csv` | Generado por el equipo | Intentos de práctica y cierre de la demo |
| `init.sql` | Equipo | Tablas, ítems, pasos, pistas, conceptos erróneos y catálogo de actividades |

No se usan `notas.csv`, `asistencia.csv` ni `pensiones.csv`. La columna `necesidad_educativa` (sintética) solo activa adaptaciones.

### Resultados esperados (prueban que el software calcula bien; **no son un resultado educativo**)

| Caso | Resultado en el panel |
| --- | --- |
| Antes del último registro | 10/19 con el patrón (52,6 %) |
| EST-024 completa la forma A sin el error | 10/20 (50,0 %) |
| EST-024 responde 2/5 y 2/6 | 11/20 (55,0 %) y recibe una pista, no la solución |
| Cierre | 18 pares; 22/54 antes (40,7 %) → 39/54 después (72,2 %): +31,5 pp; 2 fuera de la comparación |

## 7. Demo (3 minutos)

| Tiempo | Qué se muestra |
| --- | --- |
| 0:00–0:25 | El problema, PISA 2025 y el hallazgo de la entrevista al estudiante |
| 0:25–0:55 | EST-024 escribe 2/5, recibe una pista y el panel se recalcula |
| 0:55–1:25 | La ejecución en n8n y la actividad adaptada por Qwen en la PC 2, con su fuente |
| 1:25–1:55 | La docente aprueba el refuerzo (dos tiras de papel) |
| 1:55–2:30 | Cierre ficticio con la forma B y comparación de 18 pares |
| 2:30–2:55 | Repositorio, costo del piloto y siguiente paso |

## 8. Privacidad y uso de IA

- Sin nombres: en la demo se usan códigos ficticios EST-###; en un piloto, un hash del número de lista.
- Ningún dato sale a una API externa; a Ollama solo llega contexto agregado, sin datos individuales.
- La IA no califica, no habla con el estudiante ni decide: la docente aprueba cada actividad.
- La práctica no cuenta para la nota.
- Un piloto real requiere la autorización de los representantes (LOPDP Ecuador, datos de menores).
- Detalle del uso de IA en el desarrollo: ver `AI_USAGE.md`.

## 9. Viabilidad

Piloto de 4 sesiones con un paralelo de 30 estudiantes y una PC existente: **USD 31,43** estimados (impresión USD 7,20 + energía USD 0,23 + 3 h de soporte USD 24,00). Costo de licencias de IA: USD 0.

**Estado:** piloto propuesto, no acordado. El siguiente paso es una carta de interés de una escuela pública para probar la destreza M.3.1.39.

## 10. Limitaciones

- Las cifras de la demo son sintéticas; el impacto educativo no se ha medido.
- "Funciona sin internet" aplica a la clase en red local. La práctica desde casa necesita internet y publicar el webhook de práctica con un túnel; es parte del piloto.
- Lectura comparte el motor, pero la demo se centra en Matemática.
- Ninguna entrevista terminó todavía con un compromiso concreto de uso.

## 11. Documentación

- `docs/SDD.md`: diseño completo (requisitos, workflows, datos, prompts, pruebas, rúbrica)
- `docs/entrevistas.md`: entrevistas desidentificadas
- `docs/pitch.pdf`: presentación

## 12. Equipo

| Integrante | Rol |
| --- | --- |
| _completar_ | _completar_ |

## Licencia

Ver `LICENSE`. El dataset del evento es CC0.
