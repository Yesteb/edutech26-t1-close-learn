CREATE TABLE app.clase (
    clase_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    creada_en timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE app.banco_version (
    digest text PRIMARY KEY CHECK (digest ~ '^[0-9a-f]{64}$'),
    perfil text NOT NULL CHECK (perfil IN ('mock', 'real')),
    banco jsonb NOT NULL CHECK (jsonb_typeof(banco) = 'object'),
    cargado_en timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE FUNCTION app.importar_banco(p_digest text, p_perfil text, p_banco jsonb)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
    vector text;
    campo_id text;
    insertado boolean;
BEGIN
    IF p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$'
        OR p_perfil IS NULL OR p_perfil NOT IN ('mock', 'real') THEN
        RAISE EXCEPTION 'Digest o perfil del banco inválido' USING ERRCODE = '22023';
    END IF;

    IF jsonb_typeof(p_banco) IS DISTINCT FROM 'object'
        OR (p_banco ? 'version' AND p_banco->'version' <> '1'::jsonb) THEN
        RAISE EXCEPTION 'Banco incompatible con la ABI v1' USING ERRCODE = '22023';
    END IF;

    FOR vector, campo_id IN
        SELECT * FROM (VALUES ('destrezas', 'codigo'), ('conceptos', 'ce_id'),
            ('textos', 'texto_id'), ('items', 'item_id'), ('pasos', 'paso_id'),
            ('pistas', 'pista_id'), ('catalogo', 'cat_id')) AS vectores(vector, campo_id)
    LOOP
        IF jsonb_typeof(p_banco->vector) IS DISTINCT FROM 'array' THEN
            RAISE EXCEPTION 'Falta el vector % del banco', vector USING ERRCODE = '22023';
        END IF;

        IF EXISTS (
            SELECT FROM jsonb_array_elements(p_banco->vector) AS fila
            WHERE jsonb_typeof(fila->campo_id) IS DISTINCT FROM 'string'
                OR btrim(fila->>campo_id) = ''
        ) OR EXISTS (
            SELECT FROM jsonb_array_elements(p_banco->vector) AS fila
            GROUP BY fila->>campo_id HAVING count(*) > 1
        ) THEN
            RAISE EXCEPTION 'Identificador ausente o duplicado en %', vector USING ERRCODE = '22023';
        END IF;
    END LOOP;

    IF EXISTS (
        SELECT FROM jsonb_to_recordset(p_banco->'conceptos') AS ce(destreza_codigo text)
        WHERE NOT EXISTS (
            SELECT FROM jsonb_to_recordset(p_banco->'destrezas') AS d(codigo text)
            WHERE d.codigo = ce.destreza_codigo
        )
    ) THEN
        RAISE EXCEPTION 'Concepto sin destreza en el banco' USING ERRCODE = '23503';
    END IF;

    IF EXISTS (
        SELECT FROM jsonb_to_recordset(p_banco->'items') AS i(
            item_id text, destreza_codigo text, forma text, orden integer, texto_id text, gemelo_de text)
        WHERE i.forma IS NULL OR i.forma NOT IN ('A', 'B') OR i.orden IS NULL OR i.orden < 1
            OR NOT EXISTS (
                SELECT FROM jsonb_to_recordset(p_banco->'destrezas') AS d(codigo text)
                WHERE d.codigo = i.destreza_codigo
            ) OR (i.texto_id IS NOT NULL AND NOT EXISTS (
                SELECT FROM jsonb_to_recordset(p_banco->'textos') AS t(texto_id text)
                WHERE t.texto_id = i.texto_id
            )) OR (i.gemelo_de IS NOT NULL AND (i.forma <> 'A' OR NOT EXISTS (
                SELECT FROM jsonb_to_recordset(p_banco->'items') AS original(
                    item_id text, destreza_codigo text, forma text, gemelo_de text)
                WHERE original.item_id = i.gemelo_de AND original.gemelo_de IS NULL
                    AND original.forma = 'A' AND original.destreza_codigo = i.destreza_codigo
            )))
    ) OR EXISTS (
        SELECT FROM jsonb_to_recordset(p_banco->'items') AS i(
            destreza_codigo text, forma text, orden integer, gemelo_de text)
        WHERE i.gemelo_de IS NULL
        GROUP BY i.destreza_codigo, i.forma
        HAVING max(i.orden) <> count(*) OR count(DISTINCT i.orden) <> count(*)
    ) THEN
        RAISE EXCEPTION 'Referencia, forma u orden inválido en ítems' USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
        SELECT FROM jsonb_to_recordset(p_banco->'pasos') AS p(item_id text, orden integer)
        WHERE p.orden IS NULL OR p.orden < 1 OR NOT EXISTS (
            SELECT FROM jsonb_to_recordset(p_banco->'items') AS i(item_id text)
            WHERE i.item_id = p.item_id
        )
    ) OR EXISTS (
        SELECT FROM jsonb_to_recordset(p_banco->'items') AS i(item_id text)
        LEFT JOIN jsonb_to_recordset(p_banco->'pasos') AS p(
            paso_id text, item_id text, orden integer, es_final boolean) USING (item_id)
        GROUP BY i.item_id
        HAVING count(p.paso_id) = 0 OR max(p.orden) <> count(p.paso_id)
            OR count(DISTINCT p.orden) <> count(p.paso_id)
            OR count(p.es_final) <> count(p.paso_id)
            OR count(*) FILTER (WHERE p.es_final) <> 1
            OR max(p.orden) FILTER (WHERE p.es_final) IS DISTINCT FROM max(p.orden)
    ) THEN
        RAISE EXCEPTION 'Referencia, orden o paso final inválido en ítems' USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
        SELECT FROM jsonb_array_elements(p_banco->'pasos') AS paso
        WHERE jsonb_typeof(paso->'es_final') IS DISTINCT FROM 'boolean'
            OR jsonb_typeof(paso->'razones') IS DISTINCT FROM 'array'
            OR jsonb_typeof(paso #> '{tolerancia,razones_validas}') IS DISTINCT FROM 'array'
            OR jsonb_typeof(paso #> '{tolerancia,reglas_ce}') IS DISTINCT FROM 'array'
            OR coalesce(paso #>> '{tolerancia,tipo}', '') NOT IN (
                'entero', 'par_ordenado', 'fraccion_exacta', 'fraccion_equivalente', 'opcion')
    ) THEN
        RAISE EXCEPTION 'Tolerancia, razones o marca final inválidas en pasos' USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
        SELECT FROM jsonb_to_recordset(p_banco->'pasos') AS paso(item_id text, razones jsonb, tolerancia jsonb)
        JOIN jsonb_to_recordset(p_banco->'items') AS item(item_id text, destreza_codigo text) USING (item_id)
        CROSS JOIN LATERAL jsonb_to_recordset(paso.tolerancia->'reglas_ce') AS regla(ce_id text, razon_id text)
        WHERE NOT EXISTS (
            SELECT FROM jsonb_to_recordset(p_banco->'conceptos') AS ce(ce_id text, destreza_codigo text)
            WHERE ce.ce_id = regla.ce_id AND ce.destreza_codigo = item.destreza_codigo
        ) OR (regla.razon_id IS NOT NULL AND NOT EXISTS (
            SELECT FROM jsonb_to_recordset(paso.razones) AS razon(id text)
            WHERE razon.id = regla.razon_id
        ))
    ) OR EXISTS (
        SELECT FROM jsonb_to_recordset(p_banco->'pasos') AS paso(razones jsonb, tolerancia jsonb)
        CROSS JOIN LATERAL jsonb_array_elements_text(paso.tolerancia->'razones_validas') AS valida(id)
        WHERE NOT EXISTS (
            SELECT FROM jsonb_to_recordset(paso.razones) AS razon(id text)
            WHERE razon.id = valida.id
        )
    ) THEN
        RAISE EXCEPTION 'Referencia a concepto o razón inválida en pasos' USING ERRCODE = '23503';
    END IF;

    IF EXISTS (
        SELECT FROM jsonb_to_recordset(p_banco->'pistas') AS pista(
            paso_id text, ce_id text, nivel integer, aprobada jsonb, aprobada_por text)
        WHERE pista.nivel IS NULL OR pista.nivel NOT BETWEEN 1 AND 3
            OR jsonb_typeof(pista.aprobada) IS DISTINCT FROM 'boolean'
            OR (pista.aprobada = 'true'::jsonb AND nullif(btrim(pista.aprobada_por), '') IS NULL)
            OR NOT EXISTS (
                SELECT FROM jsonb_to_recordset(p_banco->'pasos') AS p(paso_id text)
                WHERE p.paso_id = pista.paso_id
            ) OR (pista.ce_id IS NOT NULL AND NOT EXISTS (
                SELECT FROM jsonb_to_recordset(p_banco->'conceptos') AS ce(ce_id text, destreza_codigo text)
                JOIN jsonb_to_recordset(p_banco->'items') AS i(item_id text, destreza_codigo text)
                    ON i.destreza_codigo = ce.destreza_codigo
                JOIN jsonb_to_recordset(p_banco->'pasos') AS p(paso_id text, item_id text) USING (item_id)
                WHERE ce.ce_id = pista.ce_id AND p.paso_id = pista.paso_id
            ))
    ) OR EXISTS (
        SELECT FROM jsonb_to_recordset(p_banco->'pistas') AS pista(paso_id text, ce_id text, nivel integer)
        GROUP BY pista.paso_id, pista.ce_id, pista.nivel HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION 'Referencia, nivel o aprobación inválida en pistas' USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
        SELECT FROM jsonb_to_recordset(p_banco->'catalogo') AS c(ce_ids jsonb)
        WHERE jsonb_typeof(c.ce_ids) IS DISTINCT FROM 'array'
    ) OR EXISTS (
        SELECT FROM jsonb_to_recordset(p_banco->'catalogo') AS c(ce_ids jsonb)
        CROSS JOIN LATERAL jsonb_array_elements_text(c.ce_ids) AS vinculo(ce_id)
        WHERE NOT EXISTS (
            SELECT FROM jsonb_to_recordset(p_banco->'conceptos') AS ce(ce_id text)
            WHERE ce.ce_id = vinculo.ce_id
        )
    ) THEN
        RAISE EXCEPTION 'Referencia a concepto inválida en catálogo' USING ERRCODE = '23503';
    END IF;

    INSERT INTO app.banco_version(digest, perfil, banco)
    VALUES (p_digest, p_perfil, p_banco)
    ON CONFLICT (digest) DO NOTHING;
    insertado := FOUND;

    IF NOT insertado AND NOT EXISTS (
        SELECT FROM app.banco_version
        WHERE digest = p_digest AND perfil = p_perfil AND banco = p_banco
    ) THEN
        RAISE EXCEPTION 'El digest de banco ya identifica otro paquete o perfil' USING ERRCODE = '23505';
    END IF;

    RETURN jsonb_build_object('digest', p_digest, 'perfil', p_perfil, 'insertado', insertado);
END;
$$;
