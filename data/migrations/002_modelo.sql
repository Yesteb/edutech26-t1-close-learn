-- 002 · Modelo relacional de SDD §8.1 + estado operativo de CONTRACTS §§4-7.
-- Todas las entidades pedagógicas se versionan por digest de manifiesto (banco_version):
-- una práctica abierta conserva su banco aunque se instale otro paquete.

CREATE TABLE app.config (
    clave text PRIMARY KEY CHECK (clave IN ('sal')),
    valor text NOT NULL CHECK (length(valor) >= 32),
    actualizada_en timestamptz NOT NULL DEFAULT clock_timestamp()
);
COMMENT ON TABLE app.config IS 'Secretos de servidor. La sal nunca sale de la BD ni viaja a Julio o al navegador.';

ALTER TABLE app.banco_version ADD COLUMN vigente boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX banco_version_una_vigente ON app.banco_version ((true)) WHERE vigente;

-- Banco pedagógico normalizado (inmutable por digest) ---------------------------------------------

CREATE TABLE app.destreza (
    banco_digest text NOT NULL REFERENCES app.banco_version (digest) ON DELETE RESTRICT,
    codigo text NOT NULL CHECK (btrim(codigo) <> ''),
    texto text NOT NULL CHECK (btrim(texto) <> ''),
    area text NOT NULL CHECK (area IN ('Matemática', 'Lengua')),
    PRIMARY KEY (banco_digest, codigo)
);

CREATE TABLE app.concepto_erroneo (
    banco_digest text NOT NULL,
    ce_id text NOT NULL CHECK (btrim(ce_id) <> ''),
    destreza_codigo text NOT NULL,
    descripcion text NOT NULL CHECK (btrim(descripcion) <> ''),
    regla jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(regla) = 'object'),
    PRIMARY KEY (banco_digest, ce_id),
    FOREIGN KEY (banco_digest, destreza_codigo) REFERENCES app.destreza ON DELETE RESTRICT
);

CREATE TABLE app.texto (
    banco_digest text NOT NULL REFERENCES app.banco_version (digest) ON DELETE RESTRICT,
    texto_id text NOT NULL CHECK (btrim(texto_id) <> ''),
    titulo text NOT NULL CHECK (btrim(titulo) <> ''),
    parrafos jsonb NOT NULL CHECK (jsonb_typeof(parrafos) = 'array' AND jsonb_array_length(parrafos) > 0),
    PRIMARY KEY (banco_digest, texto_id)
);

CREATE TABLE app.item (
    banco_digest text NOT NULL,
    item_id text NOT NULL CHECK (btrim(item_id) <> ''),
    destreza_codigo text NOT NULL,
    forma char(1) NOT NULL CHECK (forma IN ('A', 'B')),
    orden integer NOT NULL CHECK (orden > 0),
    enunciado text NOT NULL CHECK (btrim(enunciado) <> ''),
    texto_id text,
    fuente text NOT NULL CHECK (btrim(fuente) <> ''),
    gemelo_de text,
    PRIMARY KEY (banco_digest, item_id),
    FOREIGN KEY (banco_digest, destreza_codigo) REFERENCES app.destreza ON DELETE RESTRICT,
    FOREIGN KEY (banco_digest, texto_id) REFERENCES app.texto ON DELETE RESTRICT,
    FOREIGN KEY (banco_digest, gemelo_de) REFERENCES app.item (banco_digest, item_id) ON DELETE RESTRICT,
    CHECK (gemelo_de IS NULL OR (forma = 'A' AND gemelo_de <> item_id))
);
CREATE UNIQUE INDEX item_orden_por_forma ON app.item (banco_digest, destreza_codigo, forma, orden) WHERE gemelo_de IS NULL;
CREATE UNIQUE INDEX item_un_gemelo ON app.item (banco_digest, gemelo_de) WHERE gemelo_de IS NOT NULL;

CREATE TABLE app.paso (
    banco_digest text NOT NULL,
    paso_id text NOT NULL,
    item_id text NOT NULL,
    orden integer NOT NULL CHECK (orden > 0),
    enunciado text NOT NULL CHECK (btrim(enunciado) <> ''),
    respuesta_esperada text NOT NULL CHECK (btrim(respuesta_esperada) <> ''),
    tolerancia jsonb NOT NULL CHECK (jsonb_typeof(tolerancia) = 'object'),
    es_final boolean NOT NULL,
    solucion text NOT NULL CHECK (btrim(solucion) <> ''),
    razones jsonb NOT NULL CHECK (jsonb_typeof(razones) = 'array' AND jsonb_array_length(razones) > 0),
    opciones jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(opciones) = 'array'),
    PRIMARY KEY (banco_digest, paso_id),
    UNIQUE (banco_digest, item_id, orden),
    UNIQUE (banco_digest, paso_id, item_id),
    FOREIGN KEY (banco_digest, item_id) REFERENCES app.item ON DELETE RESTRICT,
    CHECK (left(paso_id, length(item_id) + 2) = item_id || '-P' AND substr(paso_id, length(item_id) + 3) ~ '^[0-9]+$')
);
CREATE UNIQUE INDEX paso_un_final ON app.paso (banco_digest, item_id) WHERE es_final;

CREATE TABLE app.pista (
    banco_digest text NOT NULL,
    pista_id text NOT NULL CHECK (btrim(pista_id) <> ''),
    paso_id text NOT NULL,
    ce_id text,
    nivel smallint NOT NULL CHECK (nivel BETWEEN 1 AND 3),
    texto text NOT NULL CHECK (btrim(texto) <> ''),
    parrafo_ref integer CHECK (parrafo_ref > 0),
    aprobada boolean NOT NULL,
    aprobada_por text,
    PRIMARY KEY (banco_digest, pista_id),
    FOREIGN KEY (banco_digest, paso_id) REFERENCES app.paso ON DELETE RESTRICT,
    FOREIGN KEY (banco_digest, ce_id) REFERENCES app.concepto_erroneo ON DELETE RESTRICT,
    UNIQUE NULLS NOT DISTINCT (banco_digest, paso_id, ce_id, nivel),
    CHECK (NOT aprobada OR nullif(btrim(aprobada_por), '') IS NOT NULL)
);

CREATE TABLE app.actividad_catalogo (
    banco_digest text NOT NULL REFERENCES app.banco_version (digest) ON DELETE RESTRICT,
    cat_id text NOT NULL CHECK (btrim(cat_id) <> ''),
    nombre text NOT NULL CHECK (btrim(nombre) <> ''),
    fuente text NOT NULL CHECK (btrim(fuente) <> ''),
    pasos jsonb NOT NULL CHECK (jsonb_typeof(pasos) = 'array' AND jsonb_array_length(pasos) BETWEEN 3 AND 5),
    minutos integer NOT NULL CHECK (minutos BETWEEN 5 AND 20),
    materiales jsonb NOT NULL CHECK (jsonb_typeof(materiales) = 'array' AND jsonb_array_length(materiales) <= 5),
    objetivo text NOT NULL CHECK (btrim(objetivo) <> ''),
    pregunta_cierre text NOT NULL CHECK (btrim(pregunta_cierre) <> ''),
    PRIMARY KEY (banco_digest, cat_id)
);

-- Vínculo varios CE -> una actividad del catálogo.
CREATE TABLE app.catalogo_ce (
    banco_digest text NOT NULL,
    cat_id text NOT NULL,
    ce_id text NOT NULL,
    PRIMARY KEY (banco_digest, cat_id, ce_id),
    FOREIGN KEY (banco_digest, cat_id) REFERENCES app.actividad_catalogo ON DELETE RESTRICT,
    FOREIGN KEY (banco_digest, ce_id) REFERENCES app.concepto_erroneo ON DELETE RESTRICT
);
CREATE INDEX catalogo_ce_por_ce ON app.catalogo_ce (banco_digest, ce_id);

-- Operación del aula --------------------------------------------------------------------------------

ALTER TABLE app.clase
    ADD COLUMN grado text NOT NULL CHECK (btrim(grado) <> ''),
    ADD COLUMN paralelo text NOT NULL CHECK (btrim(paralelo) <> ''),
    ADD COLUMN area text NOT NULL CHECK (area IN ('Matemática', 'Lengua')),
    ADD COLUMN banco_digest text NOT NULL,
    ADD COLUMN destreza_codigo text NOT NULL,
    ADD COLUMN minutos_refuerzo integer NOT NULL CHECK (minutos_refuerzo IN (8, 10, 15)),
    ADD COLUMN materiales jsonb NOT NULL CHECK (jsonb_typeof(materiales) = 'array' AND jsonb_array_length(materiales) <= 5),
    ADD COLUMN n_estudiantes integer NOT NULL CHECK (n_estudiantes BETWEEN 1 AND 60),
    ADD COLUMN docente_codigo text NOT NULL CHECK (btrim(docente_codigo) <> ''),
    ADD COLUMN datos_ficticios boolean NOT NULL DEFAULT true,
    ADD COLUMN token_hash char(64) NOT NULL CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    ADD COLUMN token_vence timestamptz NOT NULL,
    ADD CONSTRAINT clase_destreza_fk FOREIGN KEY (banco_digest, destreza_codigo) REFERENCES app.destreza ON DELETE RESTRICT,
    ADD CONSTRAINT clase_token_unico UNIQUE (token_hash),
    ADD CONSTRAINT clase_banco_unico UNIQUE (clase_id, banco_digest);
COMMENT ON COLUMN app.clase.token_hash IS 'SHA-256 del token docente; el token en claro nunca se guarda.';

CREATE TABLE app.adaptacion (
    clase_id uuid NOT NULL REFERENCES app.clase ON DELETE CASCADE,
    alias_hash char(64) NOT NULL CHECK (alias_hash ~ '^[0-9a-f]{64}$'),
    menos_items boolean NOT NULL,
    mas_tiempo boolean NOT NULL,
    voz boolean NOT NULL,
    letra_grande boolean NOT NULL,
    alto_contraste boolean NOT NULL,
    actualizada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (clase_id, alias_hash)
);

CREATE TABLE app.actividad (
    actividad_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    clase_id uuid NOT NULL,
    banco_digest text NOT NULL,
    cat_id text NOT NULL,
    ce_id text NOT NULL,
    fuente text NOT NULL CHECK (btrim(fuente) <> ''),
    contenido jsonb NOT NULL CHECK (jsonb_typeof(contenido) = 'object'),
    contenido_original jsonb NOT NULL CHECK (jsonb_typeof(contenido_original) = 'object'),
    origen text NOT NULL CHECK (origen IN ('ia', 'plantilla')),
    motivo text,
    estado text NOT NULL DEFAULT 'borrador' CHECK (estado IN ('borrador', 'aprobada')),
    vigente boolean NOT NULL DEFAULT true,
    editada boolean NOT NULL DEFAULT false,
    version integer NOT NULL DEFAULT 1 CHECK (version > 0),
    resume_url text,
    reanudacion_pendiente boolean NOT NULL DEFAULT false,
    creada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    aprobada_en timestamptz,
    UNIQUE (actividad_id, clase_id),
    FOREIGN KEY (clase_id, banco_digest) REFERENCES app.clase (clase_id, banco_digest) ON DELETE CASCADE,
    FOREIGN KEY (banco_digest, cat_id, ce_id) REFERENCES app.catalogo_ce ON DELETE RESTRICT,
    CHECK ((estado = 'aprobada') = (aprobada_en IS NOT NULL)),
    CHECK (estado = 'borrador' OR vigente),
    CHECK (NOT reanudacion_pendiente OR estado = 'aprobada')
);
CREATE UNIQUE INDEX actividad_una_vigente ON app.actividad (clase_id) WHERE vigente;
CREATE UNIQUE INDEX actividad_una_aprobada ON app.actividad (clase_id) WHERE estado = 'aprobada';

CREATE TABLE app.practica (
    practica_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    clase_id uuid NOT NULL,
    banco_digest text NOT NULL,
    forma char(1) NOT NULL CHECK (forma IN ('A', 'B')),
    modo text NOT NULL CHECK (modo IN ('practica', 'cierre')),
    codigo char(5) NOT NULL CHECK (codigo ~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{5}$'),
    estado text NOT NULL CHECK (estado IN ('reservada', 'abierta', 'cerrada')),
    actividad_id uuid,
    abierta_en timestamptz,
    cierra_en timestamptz,
    cerrada_en timestamptz,
    CONSTRAINT practica_codigo_unico UNIQUE (codigo),
    CONSTRAINT practica_una_por_forma UNIQUE (clase_id, forma),
    UNIQUE (practica_id, banco_digest),
    FOREIGN KEY (clase_id, banco_digest) REFERENCES app.clase (clase_id, banco_digest) ON DELETE CASCADE,
    FOREIGN KEY (actividad_id, clase_id) REFERENCES app.actividad (actividad_id, clase_id) ON DELETE RESTRICT,
    CHECK ((forma = 'A') = (modo = 'practica')),
    CHECK (estado = 'reservada' OR abierta_en IS NOT NULL),
    CHECK (modo = 'practica' OR estado = 'reservada' OR (actividad_id IS NOT NULL AND cierra_en IS NOT NULL)),
    CHECK ((estado = 'cerrada') = (cerrada_en IS NOT NULL))
);

CREATE TABLE app.sesion_alumno (
    practica_id uuid NOT NULL REFERENCES app.practica ON DELETE CASCADE,
    alias_hash char(64) NOT NULL CHECK (alias_hash ~ '^[0-9a-f]{64}$'),
    origen text NOT NULL CHECK (origen IN ('casa', 'clase', 'papel')),
    items text[] NOT NULL CHECK (cardinality(items) BETWEEN 1 AND 3),
    revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
    indice integer NOT NULL DEFAULT 0 CHECK (indice >= 0),
    paso_orden integer NOT NULL DEFAULT 1 CHECK (paso_orden > 0),
    fase text NOT NULL DEFAULT 'paso' CHECK (fase IN ('paso', 'gemelo', 'fin')),
    pista_nivel smallint NOT NULL DEFAULT 0 CHECK (pista_nivel BETWEEN 0 AND 3),
    pista_ce text,
    pista_desde timestamptz,
    iniciada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
    vence_en timestamptz,
    PRIMARY KEY (practica_id, alias_hash),
    CHECK (indice <= cardinality(items)),
    CHECK ((fase = 'fin') = (indice = cardinality(items))),
    CHECK ((pista_nivel = 0) = (pista_desde IS NULL))
);

CREATE TABLE app.sesion_token (
    token_hash char(64) PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    practica_id uuid NOT NULL,
    alias_hash char(64) NOT NULL,
    vence_en timestamptz NOT NULL,
    FOREIGN KEY (practica_id, alias_hash) REFERENCES app.sesion_alumno ON DELETE CASCADE
);
CREATE INDEX sesion_token_por_alumno ON app.sesion_token (practica_id, alias_hash);

CREATE TABLE app.avance_item (
    practica_id uuid NOT NULL,
    alias_hash char(64) NOT NULL,
    banco_digest text NOT NULL,
    item_id text NOT NULL,
    terminado boolean NOT NULL DEFAULT false,
    correcto_final boolean NOT NULL DEFAULT false,
    max_pista smallint NOT NULL DEFAULT 0 CHECK (max_pista BETWEEN 0 AND 3),
    con_solucion boolean NOT NULL DEFAULT false,
    sin_resolver boolean NOT NULL DEFAULT false,
    PRIMARY KEY (practica_id, alias_hash, item_id),
    FOREIGN KEY (practica_id, alias_hash) REFERENCES app.sesion_alumno ON DELETE CASCADE,
    FOREIGN KEY (practica_id, banco_digest) REFERENCES app.practica (practica_id, banco_digest) ON DELETE CASCADE,
    FOREIGN KEY (banco_digest, item_id) REFERENCES app.item ON DELETE RESTRICT,
    CHECK (terminado OR NOT (correcto_final OR sin_resolver)),
    CHECK (NOT (sin_resolver AND correcto_final))
);

CREATE TABLE app.intento (
    intento_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    practica_id uuid NOT NULL,
    alias_hash char(64) NOT NULL,
    banco_digest text NOT NULL,
    item_id text NOT NULL,
    paso_id text NOT NULL,
    forma char(1) NOT NULL CHECK (forma IN ('A', 'B')),
    accion text NOT NULL CHECK (accion IN ('responder', 'otra_pista', 'ver_solucion', 'finalizar_sin_resolver')),
    respuesta text,
    razon text,
    correcta boolean,
    ce_id text,
    pista_nivel smallint NOT NULL DEFAULT 0 CHECK (pista_nivel BETWEEN 0 AND 3),
    es_gemelo boolean NOT NULL DEFAULT false,
    origen text NOT NULL CHECK (origen IN ('casa', 'clase', 'papel')),
    revision integer NOT NULL CHECK (revision >= 0),
    clave uuid NOT NULL,
    ts timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY (practica_id, alias_hash) REFERENCES app.sesion_alumno ON DELETE CASCADE,
    FOREIGN KEY (practica_id, banco_digest) REFERENCES app.practica (practica_id, banco_digest) ON DELETE CASCADE,
    FOREIGN KEY (banco_digest, paso_id, item_id) REFERENCES app.paso (banco_digest, paso_id, item_id) ON DELETE RESTRICT,
    FOREIGN KEY (banco_digest, ce_id) REFERENCES app.concepto_erroneo ON DELETE RESTRICT,
    CHECK (accion <> 'responder' OR (respuesta IS NOT NULL AND razon IS NOT NULL AND correcta IS NOT NULL)),
    CHECK (accion = 'responder' OR (respuesta IS NULL AND razon IS NULL AND correcta IS NULL AND ce_id IS NULL)),
    CHECK (correcta IS NOT TRUE OR ce_id IS NULL)
);
CREATE INDEX intento_por_alumno_paso ON app.intento (practica_id, alias_hash, paso_id);
CREATE INDEX intento_por_ce ON app.intento (practica_id, ce_id) WHERE ce_id IS NOT NULL;
CREATE INDEX intento_por_item ON app.intento (practica_id, item_id);
CREATE INDEX intento_por_clave ON app.intento (clave);
COMMENT ON TABLE app.intento IS 'Sin nombres ni número de lista: solo alias_hash seudónimo.';

CREATE TABLE app.idempotencia (
    clave uuid PRIMARY KEY,
    ruta text NOT NULL,
    actor text NOT NULL,
    cuerpo_sha256 char(64) NOT NULL CHECK (cuerpo_sha256 ~ '^[0-9a-f]{64}$'),
    status smallint NOT NULL CHECK (status BETWEEN 200 AND 299),
    respuesta jsonb NOT NULL,
    creada_en timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX idempotencia_por_fecha ON app.idempotencia (creada_en);

CREATE TABLE app.log_llm (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    clave uuid UNIQUE,
    workflow text NOT NULL CHECK (workflow IN ('W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'SW-LLM')),
    tarea text NOT NULL CHECK (btrim(tarea) <> ''),
    latencia_ms integer NOT NULL CHECK (latencia_ms >= 0),
    intentos smallint NOT NULL CHECK (intentos BETWEEN 0 AND 3),
    codigo text NOT NULL CHECK (codigo IN ('IA_OK', 'PLANTILLA', 'OLLAMA_TIMEOUT', 'PC2_SIN_RED', 'JSON_INVALIDO',
        'MODELO_AUSENTE', 'E1_INVALIDO', 'PRESUPUESTO_AGOTADO')),
    ts timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE app.log_error (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    clave uuid UNIQUE,
    workflow text NOT NULL CHECK (workflow IN ('W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'SW-LLM')),
    tarea text NOT NULL CHECK (btrim(tarea) <> ''),
    latencia_ms integer NOT NULL DEFAULT 0 CHECK (latencia_ms >= 0),
    intentos smallint NOT NULL DEFAULT 0 CHECK (intentos BETWEEN 0 AND 3),
    codigo text NOT NULL CHECK (codigo IN ('OLLAMA_TIMEOUT', 'PC2_SIN_RED', 'JSON_INVALIDO', 'PG_ERROR', 'MODELO_AUSENTE', 'OTRO')),
    ts timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE app.salud (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    estado jsonb NOT NULL,
    actualizado_en timestamptz NOT NULL DEFAULT clock_timestamp()
);
