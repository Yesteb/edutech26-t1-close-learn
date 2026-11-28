-- 003 · Importador estricto y normalizado del banco ABI v1 (CONTRACTS §3).
-- Valida tipos antes de convertir, exige pistas aprobadas, gemelos, formas comparables y los
-- literales canónicos; luego carga banco -> destrezas -> CE -> textos -> ítems -> pasos -> pistas -> catálogo.

CREATE FUNCTION app._entero_json(valor jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
    SELECT coalesce(jsonb_typeof(valor) = 'number' AND valor::text ~ '^[0-9]+$', false)  -- campo ausente = inválido
$$;

CREATE FUNCTION app._texto_json(valor jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
    SELECT coalesce(jsonb_typeof(valor) = 'string' AND btrim(valor #>> '{}') <> '', false)
$$;

CREATE FUNCTION app._lista_textos(valor jsonb, minimo integer, maximo integer) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
    SELECT coalesce(jsonb_typeof(valor) = 'array', false)
        AND CASE WHEN jsonb_typeof(valor) = 'array' THEN jsonb_array_length(valor) BETWEEN minimo AND maximo
                 AND NOT EXISTS (SELECT FROM jsonb_array_elements(valor) AS e WHERE NOT app._texto_json(e)) ELSE false END
$$;

CREATE FUNCTION app._fallo_banco(mensaje text, codigo text DEFAULT '22023') RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION '%', mensaje USING ERRCODE = codigo;
END;
$$;

CREATE FUNCTION app._validar_banco(b jsonb) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    vector text;
    campo_id text;
BEGIN
    IF jsonb_typeof(b) IS DISTINCT FROM 'object' OR (b ? 'version' AND b->'version' <> '1'::jsonb) THEN
        PERFORM app._fallo_banco('Banco incompatible con la ABI v1');
    END IF;

    FOR vector, campo_id IN
        SELECT * FROM (VALUES ('destrezas', 'codigo'), ('conceptos', 'ce_id'), ('textos', 'texto_id'),
            ('items', 'item_id'), ('pasos', 'paso_id'), ('pistas', 'pista_id'), ('catalogo', 'cat_id')) AS v(vector, campo_id)
    LOOP
        IF jsonb_typeof(b->vector) IS DISTINCT FROM 'array' THEN
            PERFORM app._fallo_banco(format('Falta el vector %s del banco', vector));
        END IF;
        IF EXISTS (SELECT FROM jsonb_array_elements(b->vector) AS f
                   WHERE jsonb_typeof(f) IS DISTINCT FROM 'object' OR NOT app._texto_json(f->campo_id))
           OR EXISTS (SELECT FROM jsonb_array_elements(b->vector) AS f GROUP BY f->>campo_id HAVING count(*) > 1) THEN
            PERFORM app._fallo_banco(format('Identificador ausente o duplicado en %s', vector));
        END IF;
    END LOOP;

    -- Tipos primitivos antes de cualquier jsonb_to_recordset (evita errores de conversión no controlados).
    IF EXISTS (SELECT FROM jsonb_array_elements(b->'destrezas') d
               WHERE NOT app._texto_json(d->'texto') OR coalesce(d->>'area', '') NOT IN ('Matemática', 'Lengua'))
    THEN PERFORM app._fallo_banco('Destreza sin texto o con área distinta de Matemática|Lengua'); END IF;

    IF EXISTS (SELECT FROM jsonb_array_elements(b->'conceptos') c
               WHERE NOT app._texto_json(c->'destreza_codigo') OR NOT app._texto_json(c->'descripcion')
                  OR (c ? 'regla' AND jsonb_typeof(c->'regla') <> 'object'))
    THEN PERFORM app._fallo_banco('Concepto erróneo incompleto'); END IF;

    IF EXISTS (SELECT FROM jsonb_array_elements(b->'textos') t
               WHERE NOT app._texto_json(t->'titulo') OR NOT app._lista_textos(t->'parrafos', 1, 50))
    THEN PERFORM app._fallo_banco('Texto sin título o párrafos'); END IF;

    IF EXISTS (SELECT FROM jsonb_array_elements(b->'items') i
               WHERE NOT app._entero_json(i->'orden') OR (i->>'orden')::integer < 1
                  OR coalesce(i->>'forma', '') NOT IN ('A', 'B')
                  OR NOT app._texto_json(i->'destreza_codigo') OR NOT app._texto_json(i->'enunciado')
                  OR NOT app._texto_json(i->'fuente')
                  OR jsonb_typeof(coalesce(i->'texto_id', 'null')) NOT IN ('null', 'string')
                  OR jsonb_typeof(coalesce(i->'gemelo_de', 'null')) NOT IN ('null', 'string'))
    THEN PERFORM app._fallo_banco('Ítem con tipo, forma, orden, enunciado o fuente inválidos'); END IF;

    IF EXISTS (SELECT FROM jsonb_array_elements(b->'pasos') p
               WHERE NOT app._entero_json(p->'orden') OR (p->>'orden')::integer < 1
                  OR NOT app._texto_json(p->'item_id') OR NOT app._texto_json(p->'enunciado')
                  OR NOT app._texto_json(p->'respuesta_esperada') OR NOT app._texto_json(p->'solucion')
                  OR jsonb_typeof(p->'es_final') IS DISTINCT FROM 'boolean'
                  OR jsonb_typeof(p->'tolerancia') IS DISTINCT FROM 'object'
                  OR coalesce(p #>> '{tolerancia,tipo}', '') NOT IN ('entero', 'par_ordenado', 'fraccion_exacta', 'fraccion_equivalente', 'opcion')
                  OR NOT app._lista_textos(p #> '{tolerancia,razones_validas}', 1, 20)
                  OR jsonb_typeof(p #> '{tolerancia,reglas_ce}') IS DISTINCT FROM 'array'
                  OR left(p->>'paso_id', length(p->>'item_id') + 2) <> (p->>'item_id') || '-P'
                  OR substr(p->>'paso_id', length(p->>'item_id') + 3) !~ '^[0-9]+$')
    THEN PERFORM app._fallo_banco('Paso incompleto: enunciado, respuesta, solución, tolerancia o ID <item>-P<n>'); END IF;

    -- razones/opciones: [{id,texto}] con id único; tipo opcion exige opciones y esperada entre ellas.
    IF EXISTS (SELECT FROM jsonb_array_elements(b->'pasos') p
               CROSS JOIN LATERAL (VALUES ('razones'), ('opciones')) AS campo(nombre)
               WHERE (campo.nombre = 'razones' OR p ? 'opciones')
                 AND (jsonb_typeof(p->campo.nombre) IS DISTINCT FROM 'array'
                   OR (campo.nombre = 'razones' AND jsonb_array_length(p->'razones') = 0)
                   OR EXISTS (SELECT FROM jsonb_array_elements(p->campo.nombre) e
                              WHERE jsonb_typeof(e) <> 'object' OR NOT app._texto_json(e->'id') OR NOT app._texto_json(e->'texto'))
                   OR EXISTS (SELECT FROM jsonb_array_elements(p->campo.nombre) e GROUP BY e->>'id' HAVING count(*) > 1)))
       OR EXISTS (SELECT FROM jsonb_array_elements(b->'pasos') p
                  WHERE p #>> '{tolerancia,tipo}' = 'opcion'
                    AND (jsonb_typeof(p->'opciones') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'opciones') = 0
                      OR NOT EXISTS (SELECT FROM jsonb_array_elements(p->'opciones') o WHERE o->>'id' = p->>'respuesta_esperada')))
    THEN PERFORM app._fallo_banco('Razones u opciones inválidas en pasos'); END IF;

    IF EXISTS (SELECT FROM jsonb_array_elements(b->'pistas') h
               WHERE NOT app._entero_json(h->'nivel') OR NOT app._texto_json(h->'paso_id') OR NOT app._texto_json(h->'texto')
                  OR jsonb_typeof(h->'aprobada') IS DISTINCT FROM 'boolean'
                  OR jsonb_typeof(coalesce(h->'ce_id', 'null')) NOT IN ('null', 'string')
                  OR (jsonb_typeof(coalesce(h->'parrafo_ref', 'null')) <> 'null' AND NOT app._entero_json(h->'parrafo_ref')))
    THEN PERFORM app._fallo_banco('Pista con tipos inválidos'); END IF;

    IF EXISTS (SELECT FROM jsonb_array_elements(b->'catalogo') c
               WHERE NOT app._texto_json(c->'nombre') OR NOT app._texto_json(c->'fuente')
                  OR NOT app._texto_json(c->'objetivo') OR NOT app._texto_json(c->'pregunta_cierre')
                  OR NOT app._entero_json(c->'minutos') OR (c->>'minutos')::integer NOT BETWEEN 5 AND 20
                  OR NOT app._lista_textos(c->'pasos', 3, 5) OR NOT app._lista_textos(c->'materiales', 0, 5)
                  OR NOT app._lista_textos(c->'ce_ids', 1, 20))
    THEN PERFORM app._fallo_banco('Catálogo sin fuente, nombre, objetivo, pregunta, 3-5 pasos, minutos 5-20 o CE'); END IF;

    -- Referencias, orden y paso final (reglas heredadas de 001).
    IF EXISTS (SELECT FROM jsonb_to_recordset(b->'conceptos') ce(destreza_codigo text)
               WHERE NOT EXISTS (SELECT FROM jsonb_to_recordset(b->'destrezas') d(codigo text) WHERE d.codigo = ce.destreza_codigo))
    THEN PERFORM app._fallo_banco('Concepto sin destreza en el banco', '23503'); END IF;

    IF EXISTS (
        SELECT FROM jsonb_to_recordset(b->'items') i(item_id text, destreza_codigo text, forma text, texto_id text, gemelo_de text)
        WHERE NOT EXISTS (SELECT FROM jsonb_to_recordset(b->'destrezas') d(codigo text) WHERE d.codigo = i.destreza_codigo)
           OR (i.texto_id IS NOT NULL AND NOT EXISTS (SELECT FROM jsonb_to_recordset(b->'textos') t(texto_id text) WHERE t.texto_id = i.texto_id))
           OR (i.gemelo_de IS NOT NULL AND (i.forma <> 'A' OR NOT EXISTS (
                SELECT FROM jsonb_to_recordset(b->'items') o(item_id text, destreza_codigo text, forma text, gemelo_de text)
                WHERE o.item_id = i.gemelo_de AND o.gemelo_de IS NULL AND o.forma = 'A' AND o.destreza_codigo = i.destreza_codigo)))
    ) OR EXISTS (
        SELECT FROM jsonb_to_recordset(b->'items') i(destreza_codigo text, forma text, orden integer, gemelo_de text)
        WHERE i.gemelo_de IS NULL GROUP BY i.destreza_codigo, i.forma
        HAVING max(i.orden) <> count(*) OR count(DISTINCT i.orden) <> count(*) OR count(*) > 3
    ) OR EXISTS (
        SELECT FROM jsonb_to_recordset(b->'items') i(gemelo_de text) WHERE i.gemelo_de IS NOT NULL
        GROUP BY i.gemelo_de HAVING count(*) > 1
    ) THEN PERFORM app._fallo_banco('Referencia, forma, orden o gemelo inválido en ítems'); END IF;

    IF EXISTS (SELECT FROM jsonb_to_recordset(b->'pasos') p(item_id text)
               WHERE NOT EXISTS (SELECT FROM jsonb_to_recordset(b->'items') i(item_id text) WHERE i.item_id = p.item_id))
       OR EXISTS (
        SELECT FROM jsonb_to_recordset(b->'items') i(item_id text)
        LEFT JOIN jsonb_to_recordset(b->'pasos') p(paso_id text, item_id text, orden integer, es_final boolean) USING (item_id)
        GROUP BY i.item_id
        HAVING count(p.paso_id) = 0 OR max(p.orden) <> count(p.paso_id) OR count(DISTINCT p.orden) <> count(p.paso_id)
            OR count(*) FILTER (WHERE p.es_final) <> 1 OR max(p.orden) FILTER (WHERE p.es_final) IS DISTINCT FROM max(p.orden))
    THEN PERFORM app._fallo_banco('Referencia, orden o paso final inválido en pasos'); END IF;

    IF EXISTS (
        SELECT FROM jsonb_to_recordset(b->'pasos') p(item_id text, razones jsonb, tolerancia jsonb)
        JOIN jsonb_to_recordset(b->'items') i(item_id text, destreza_codigo text) USING (item_id)
        CROSS JOIN LATERAL jsonb_array_elements(p.tolerancia->'reglas_ce') r
        WHERE jsonb_typeof(r) <> 'object' OR NOT app._texto_json(r->'respuesta') OR NOT app._texto_json(r->'ce_id')
           OR jsonb_typeof(coalesce(r->'razon_id', 'null')) NOT IN ('null', 'string')
           OR NOT EXISTS (SELECT FROM jsonb_to_recordset(b->'conceptos') ce(ce_id text, destreza_codigo text)
                          WHERE ce.ce_id = r->>'ce_id' AND ce.destreza_codigo = i.destreza_codigo)
           OR (r->>'razon_id' IS NOT NULL AND NOT EXISTS (SELECT FROM jsonb_array_elements(p.razones) z WHERE z->>'id' = r->>'razon_id'))
    ) OR EXISTS (
        SELECT FROM jsonb_to_recordset(b->'pasos') p(razones jsonb, tolerancia jsonb)
        CROSS JOIN LATERAL jsonb_array_elements_text(p.tolerancia->'razones_validas') v(id)
        WHERE NOT EXISTS (SELECT FROM jsonb_array_elements(p.razones) z WHERE z->>'id' = v.id)
    ) THEN PERFORM app._fallo_banco('Regla CE o razón válida que no existe en el paso', '23503'); END IF;

    IF EXISTS (
        SELECT FROM jsonb_to_recordset(b->'pistas') h(paso_id text, ce_id text, aprobada boolean, aprobada_por text)
        WHERE (h.aprobada AND nullif(btrim(h.aprobada_por), '') IS NULL)
           OR NOT EXISTS (SELECT FROM jsonb_to_recordset(b->'pasos') p(paso_id text) WHERE p.paso_id = h.paso_id)
           OR (h.ce_id IS NOT NULL AND NOT EXISTS (
                SELECT FROM jsonb_to_recordset(b->'conceptos') ce(ce_id text, destreza_codigo text)
                JOIN jsonb_to_recordset(b->'items') i(item_id text, destreza_codigo text) USING (destreza_codigo)
                JOIN jsonb_to_recordset(b->'pasos') p(paso_id text, item_id text) USING (item_id)
                WHERE ce.ce_id = h.ce_id AND p.paso_id = h.paso_id))
    ) OR EXISTS (
        SELECT FROM jsonb_to_recordset(b->'pistas') h(nivel integer) WHERE h.nivel NOT BETWEEN 1 AND 3
    ) OR EXISTS (
        SELECT FROM jsonb_to_recordset(b->'pistas') h(paso_id text, ce_id text, nivel integer)
        GROUP BY h.paso_id, h.ce_id, h.nivel HAVING count(*) > 1
    ) THEN PERFORM app._fallo_banco('Referencia, nivel o aprobación inválida en pistas'); END IF;

    -- Cada paso de un ítem A original tiene las tres pistas generales aprobadas (CONTRACTS §5.1).
    IF EXISTS (
        SELECT FROM jsonb_to_recordset(b->'items') i(item_id text, forma text, gemelo_de text)
        JOIN jsonb_to_recordset(b->'pasos') p(paso_id text, item_id text) USING (item_id)
        WHERE i.forma = 'A' AND i.gemelo_de IS NULL
          AND (SELECT count(DISTINCT h.nivel) FROM jsonb_to_recordset(b->'pistas') h(paso_id text, ce_id text, nivel integer, aprobada boolean)
               WHERE h.paso_id = p.paso_id AND h.ce_id IS NULL AND h.aprobada) <> 3
    ) THEN PERFORM app._fallo_banco('Un paso de la forma A no tiene las pistas generales aprobadas de niveles 1, 2 y 3'); END IF;

    -- Gemelo por ítem A, con el mismo número de pasos; formas A y B con igual número de ítems.
    IF EXISTS (
        SELECT FROM jsonb_to_recordset(b->'items') i(item_id text, forma text, gemelo_de text)
        WHERE i.forma = 'A' AND i.gemelo_de IS NULL AND NOT EXISTS (
            SELECT FROM jsonb_to_recordset(b->'items') g(item_id text, gemelo_de text)
            WHERE g.gemelo_de = i.item_id
              AND (SELECT count(*) FROM jsonb_to_recordset(b->'pasos') p(item_id text) WHERE p.item_id = g.item_id)
                = (SELECT count(*) FROM jsonb_to_recordset(b->'pasos') p(item_id text) WHERE p.item_id = i.item_id))
    ) OR EXISTS (
        SELECT FROM jsonb_to_recordset(b->'items') i(destreza_codigo text, forma text, gemelo_de text)
        WHERE i.gemelo_de IS NULL GROUP BY i.destreza_codigo
        HAVING count(*) FILTER (WHERE i.forma = 'A') <> count(*) FILTER (WHERE i.forma = 'B')
    ) THEN PERFORM app._fallo_banco('Falta un gemelo comparable o las formas A y B tienen distinto número de ítems'); END IF;

    IF EXISTS (
        SELECT FROM jsonb_to_recordset(b->'catalogo') c(ce_ids jsonb)
        CROSS JOIN LATERAL jsonb_array_elements_text(c.ce_ids) v(ce_id)
        WHERE NOT EXISTS (SELECT FROM jsonb_to_recordset(b->'conceptos') ce(ce_id text) WHERE ce.ce_id = v.ce_id)
    ) THEN PERFORM app._fallo_banco('Referencia a concepto inválida en catálogo', '23503'); END IF;

    -- Literales canónicos (CONTRACTS §3) cuando el banco trae la destreza de fracciones.
    IF EXISTS (SELECT FROM jsonb_to_recordset(b->'destrezas') d(codigo text) WHERE d.codigo = 'M.3.1.39') AND EXISTS (
        SELECT FROM unnest(ARRAY['A1', 'A2', 'A3', 'B1', 'B2', 'B3']) AS canon(item_id)
        CROSS JOIN LATERAL (VALUES (1, 'R-MULT'), (2, 'R-ESCALA'), (3, 'R-PARTES')) AS req(orden, razon)
        WHERE NOT EXISTS (
            SELECT FROM jsonb_array_elements(b->'pasos') p
            WHERE p->>'paso_id' = canon.item_id || '-P' || req.orden
              AND EXISTS (SELECT FROM jsonb_array_elements(p->'razones') z WHERE z->>'id' = req.razon)
              AND EXISTS (SELECT FROM jsonb_array_elements(p->'razones') z WHERE z->>'id' = 'R-SUMA')
              AND (p #> '{tolerancia,razones_validas}') ? req.razon)
    ) THEN PERFORM app._fallo_banco('Faltan los ítems A1-A3/B1-B3 o las razones canónicas R-MULT, R-ESCALA, R-PARTES y R-SUMA'); END IF;
END;
$$;

CREATE FUNCTION app._normalizar_banco(p_digest text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    b jsonb;
BEGIN
    SELECT banco INTO STRICT b FROM app.banco_version WHERE digest = p_digest;
    IF EXISTS (SELECT FROM app.destreza WHERE banco_digest = p_digest) THEN
        RETURN;  -- ya normalizado: las filas de una versión son inmutables
    END IF;

    INSERT INTO app.destreza (banco_digest, codigo, texto, area)
    SELECT p_digest, d->>'codigo', d->>'texto', d->>'area' FROM jsonb_array_elements(b->'destrezas') d;

    INSERT INTO app.concepto_erroneo (banco_digest, ce_id, destreza_codigo, descripcion, regla)
    SELECT p_digest, c->>'ce_id', c->>'destreza_codigo', c->>'descripcion', coalesce(c->'regla', '{}')
    FROM jsonb_array_elements(b->'conceptos') c;

    INSERT INTO app.texto (banco_digest, texto_id, titulo, parrafos)
    SELECT p_digest, t->>'texto_id', t->>'titulo', t->'parrafos' FROM jsonb_array_elements(b->'textos') t;

    -- Originales antes que gemelos para respetar la FK gemelo_de.
    INSERT INTO app.item (banco_digest, item_id, destreza_codigo, forma, orden, enunciado, texto_id, fuente, gemelo_de)
    SELECT p_digest, i->>'item_id', i->>'destreza_codigo', i->>'forma', (i->>'orden')::integer, i->>'enunciado',
           i->>'texto_id', i->>'fuente', i->>'gemelo_de'
    FROM jsonb_array_elements(b->'items') i
    ORDER BY (i->>'gemelo_de') IS NOT NULL;

    INSERT INTO app.paso (banco_digest, paso_id, item_id, orden, enunciado, respuesta_esperada, tolerancia, es_final,
                          solucion, razones, opciones)
    SELECT p_digest, p->>'paso_id', p->>'item_id', (p->>'orden')::integer, p->>'enunciado', p->>'respuesta_esperada',
           p->'tolerancia', (p->>'es_final')::boolean, p->>'solucion', p->'razones', coalesce(p->'opciones', '[]')
    FROM jsonb_array_elements(b->'pasos') p;

    INSERT INTO app.pista (banco_digest, pista_id, paso_id, ce_id, nivel, texto, parrafo_ref, aprobada, aprobada_por)
    SELECT p_digest, h->>'pista_id', h->>'paso_id', h->>'ce_id', (h->>'nivel')::smallint, h->>'texto',
           (h->>'parrafo_ref')::integer, (h->>'aprobada')::boolean, nullif(btrim(h->>'aprobada_por'), '')
    FROM jsonb_array_elements(b->'pistas') h;

    INSERT INTO app.actividad_catalogo (banco_digest, cat_id, nombre, fuente, pasos, minutos, materiales, objetivo, pregunta_cierre)
    SELECT p_digest, c->>'cat_id', c->>'nombre', c->>'fuente', c->'pasos', (c->>'minutos')::integer, c->'materiales',
           c->>'objetivo', c->>'pregunta_cierre'
    FROM jsonb_array_elements(b->'catalogo') c;

    INSERT INTO app.catalogo_ce (banco_digest, cat_id, ce_id)
    SELECT DISTINCT p_digest, c->>'cat_id', v.ce_id
    FROM jsonb_array_elements(b->'catalogo') c CROSS JOIN LATERAL jsonb_array_elements_text(c->'ce_ids') v(ce_id);
END;
$$;

CREATE OR REPLACE FUNCTION app.importar_banco(p_digest text, p_perfil text, p_banco jsonb)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
    insertado boolean;
BEGIN
    IF p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$' OR p_perfil IS NULL OR p_perfil NOT IN ('mock', 'real') THEN
        PERFORM app._fallo_banco('Digest o perfil del banco inválido');
    END IF;
    PERFORM app._validar_banco(p_banco);

    INSERT INTO app.banco_version (digest, perfil, banco) VALUES (p_digest, p_perfil, p_banco)
    ON CONFLICT (digest) DO NOTHING;
    insertado := FOUND;
    IF NOT insertado AND NOT EXISTS (
        SELECT FROM app.banco_version WHERE digest = p_digest AND perfil = p_perfil AND banco = p_banco
    ) THEN
        PERFORM app._fallo_banco('El digest de banco ya identifica otro paquete o perfil', '23505');
    END IF;

    PERFORM app._normalizar_banco(p_digest);
    -- La versión recién instalada se usa para clases nuevas; las abiertas conservan la suya por FK.
    UPDATE app.banco_version SET vigente = false WHERE vigente AND digest <> p_digest;
    UPDATE app.banco_version SET vigente = true WHERE digest = p_digest AND NOT vigente;

    RETURN jsonb_build_object('digest', p_digest, 'perfil', p_perfil, 'insertado', insertado, 'vigente', true);
END;
$$;

CREATE FUNCTION app.fijar_sal(p_sal text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
    actual text;
BEGIN
    IF p_sal IS NULL OR length(p_sal) < 32 OR p_sal LIKE '%REEMPLAZAR%' THEN
        PERFORM app._fallo_banco('SAL ausente o demasiado corta (mínimo 32 caracteres)');
    END IF;
    SELECT valor INTO actual FROM app.config WHERE clave = 'sal' FOR UPDATE;
    IF actual IS NULL THEN
        INSERT INTO app.config (clave, valor) VALUES ('sal', p_sal);
        RETURN jsonb_build_object('sal', 'fijada');
    ELSIF actual = p_sal THEN
        RETURN jsonb_build_object('sal', 'sin_cambios');
    ELSIF EXISTS (SELECT FROM app.clase) THEN
        PERFORM app._fallo_banco('La SAL de .env difiere de la instalada y ya hay clases: cambiarla rompería los alias', '55000');
    END IF;
    UPDATE app.config SET valor = p_sal, actualizada_en = clock_timestamp() WHERE clave = 'sal';
    RETURN jsonb_build_object('sal', 'reemplazada');
END;
$$;

-- Bancos cargados con 001 se validan con las reglas nuevas y se normalizan.
DO $$
DECLARE
    v record;
BEGIN
    FOR v IN SELECT digest, banco FROM app.banco_version ORDER BY cargado_en LOOP
        PERFORM app._validar_banco(v.banco);
        PERFORM app._normalizar_banco(v.digest);
    END LOOP;
    UPDATE app.banco_version SET vigente = true
    WHERE digest = (SELECT digest FROM app.banco_version ORDER BY cargado_en DESC, digest LIMIT 1)
      AND NOT EXISTS (SELECT FROM app.banco_version WHERE vigente);
END;
$$;
