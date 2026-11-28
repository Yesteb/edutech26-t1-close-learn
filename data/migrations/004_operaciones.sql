-- 004 · Operaciones del contrato §7: SELECT app.<operacion>($1::jsonb) AS resultado.
-- Errores de dominio: SQLSTATE 'CQ' || status HTTP (CQ401, CQ409, ...), MESSAGE = código de CONTRACTS §8,
-- DETAIL = mensaje para el usuario. n8n traduce sin interpretar: status = substr(sqlstate, 3).
-- Un RAISE revierte toda la transacción: una petición rechazada nunca deja mutación ni clave registrada.

-- Utilidades ----------------------------------------------------------------------------------------

CREATE FUNCTION app.ahora() RETURNS timestamptz
LANGUAGE sql VOLATILE AS $$
    -- Reloj de servidor. 'app.ahora' solo lo fija el arnés de pruebas para simular el paso del tiempo.
    SELECT coalesce(nullif(current_setting('app.ahora', true), '')::timestamptz, clock_timestamp())
$$;

CREATE FUNCTION app.rfc3339(t timestamptz) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
    SELECT to_char(t AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;

CREATE FUNCTION app.sha256_hex(t text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
    SELECT encode(sha256(convert_to(t, 'UTF8')), 'hex')
$$;

CREATE FUNCTION app.fallo(p_status integer, p_codigo text, p_mensaje text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION USING ERRCODE = 'CQ' || p_status::text, MESSAGE = p_codigo, DETAIL = p_mensaje;
END;
$$;

CREATE FUNCTION app.sal() RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE
    v text;
BEGIN
    SELECT valor INTO v FROM app.config WHERE clave = 'sal';
    IF v IS NULL THEN
        PERFORM app.fallo(503, 'PG_ERROR', 'La instalación no tiene SAL configurada.');
    END IF;
    RETURN v;
END;
$$;

-- alias_hash = SHA-256 hex de UUID de clase en minúsculas + número de lista decimal + SAL (CONTRACTS §7).
CREATE FUNCTION app.alias(p_clase uuid, p_numero integer) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT app.sha256_hex(lower(p_clase::text) || p_numero::text || app.sal())
$$;

CREATE FUNCTION app.p_texto(p jsonb, campo text, max_len integer DEFAULT 2000) RETURNS text
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
    IF jsonb_typeof(p->campo) IS DISTINCT FROM 'string' OR btrim(p->>campo) = '' OR length(p->>campo) > max_len THEN
        PERFORM app.fallo(422, 'CAMPO_INVALIDO', format('Campo %s inválido.', campo));
    END IF;
    RETURN p->>campo;
END;
$$;

CREATE FUNCTION app.p_uuid(p jsonb, campo text) RETURNS uuid
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
    IF jsonb_typeof(p->campo) IS DISTINCT FROM 'string'
        OR (p->>campo) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        PERFORM app.fallo(422, 'CAMPO_INVALIDO', format('Campo %s debe ser un UUID.', campo));
    END IF;
    RETURN (p->>campo)::uuid;
END;
$$;

CREATE FUNCTION app.p_entero(p jsonb, campo text, minimo integer, maximo integer) RETURNS integer
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
    IF NOT app._entero_json(p->campo) OR length(p->>campo) > 9 OR (p->>campo)::integer NOT BETWEEN minimo AND maximo THEN
        PERFORM app.fallo(422, 'CAMPO_INVALIDO', format('Campo %s fuera de rango.', campo));
    END IF;
    RETURN (p->>campo)::integer;
END;
$$;

CREATE FUNCTION app.p_bool(p jsonb, campo text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
    IF jsonb_typeof(p->campo) IS DISTINCT FROM 'boolean' THEN
        PERFORM app.fallo(422, 'CAMPO_INVALIDO', format('Campo %s debe ser booleano.', campo));
    END IF;
    RETURN (p->>campo)::boolean;
END;
$$;

CREATE FUNCTION app.p_alias(p jsonb) RETURNS text
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
    IF jsonb_typeof(p->'alias_hash') IS DISTINCT FROM 'string' OR (p->>'alias_hash') !~ '^[0-9a-f]{64}$' THEN
        PERFORM app.fallo(422, 'CAMPO_INVALIDO', 'alias_hash inválido.');
    END IF;
    RETURN p->>'alias_hash';
END;
$$;

-- Alias desde alias_hash o desde numero_lista (el número nunca se guarda).
CREATE FUNCTION app._alias_de(p jsonb, c app.clase) RETURNS text
LANGUAGE plpgsql STABLE AS $$
BEGIN
    IF p ? 'alias_hash' THEN
        RETURN app.p_alias(p);
    END IF;
    RETURN app.alias(c.clase_id, app.p_entero(p, 'numero_lista', 1, c.n_estudiantes));
END;
$$;

CREATE FUNCTION app._clase(p_clase uuid, bloquear boolean DEFAULT false) RETURNS app.clase
LANGUAGE plpgsql AS $$
DECLARE
    c app.clase;
BEGIN
    IF bloquear THEN
        SELECT * INTO c FROM app.clase WHERE clase_id = p_clase FOR UPDATE;
    ELSE
        SELECT * INTO c FROM app.clase WHERE clase_id = p_clase;
    END IF;
    IF NOT FOUND THEN
        PERFORM app.fallo(404, 'NO_EXISTE', 'La clase no existe.');
    END IF;
    RETURN c;
END;
$$;

CREATE FUNCTION app._practica(p_clase uuid, p_forma char, bloquear boolean DEFAULT false) RETURNS app.practica
LANGUAGE plpgsql AS $$
DECLARE
    r app.practica;
BEGIN
    IF bloquear THEN
        SELECT * INTO r FROM app.practica WHERE clase_id = p_clase AND forma = p_forma FOR UPDATE;
    ELSE
        SELECT * INTO r FROM app.practica WHERE clase_id = p_clase AND forma = p_forma;
    END IF;
    IF NOT FOUND THEN
        PERFORM app.fallo(404, 'NO_EXISTE', 'La práctica no existe.');
    END IF;
    RETURN r;
END;
$$;

-- Idempotencia (CONTRACTS §4): misma clave+ruta+actor+cuerpo canónico -> mismo resultado confirmado;
-- otro cuerpo -> 409 CLAVE_REUTILIZADA. El bloqueo consultivo serializa reenvíos simultáneos de una clave.
CREATE FUNCTION app.idem_previo(p_clave uuid, p_ruta text, p_actor text, p_cuerpo jsonb) RETURNS app.idempotencia
LANGUAGE plpgsql AS $$
DECLARE
    r app.idempotencia;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_clave::text, 603267855));
    SELECT * INTO r FROM app.idempotencia WHERE clave = p_clave;
    IF FOUND AND (r.ruta <> p_ruta OR r.actor <> p_actor OR r.cuerpo_sha256 <> app.sha256_hex(p_cuerpo::text)) THEN
        PERFORM app.fallo(409, 'CLAVE_REUTILIZADA', 'La clave ya se usó con otra petición.');
    END IF;
    RETURN r;
END;
$$;

CREATE FUNCTION app.idem_guardar(p_clave uuid, p_ruta text, p_actor text, p_cuerpo jsonb, p_status integer, p_respuesta jsonb)
RETURNS void
LANGUAGE sql AS $$
    INSERT INTO app.idempotencia (clave, ruta, actor, cuerpo_sha256, status, respuesta)
    VALUES (p_clave, p_ruta, p_actor, app.sha256_hex(p_cuerpo::text), p_status, p_respuesta)
$$;

CREATE FUNCTION app._codigo_nuevo() RETURNS char(5)
LANGUAGE plpgsql VOLATILE AS $$
DECLARE
    alfabeto constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';  -- 32 símbolos: byte % 32 es uniforme
    b bytea;
    c text;
BEGIN
    LOOP
        b := uuid_send(gen_random_uuid());
        c := '';
        FOR i IN 0..4 LOOP
            c := c || substr(alfabeto, get_byte(b, i) % 32 + 1, 1);
        END LOOP;
        EXIT WHEN NOT EXISTS (SELECT FROM app.practica WHERE codigo = c);
    END LOOP;
    RETURN c;
END;
$$;

-- Vistas públicas del banco ---------------------------------------------------------------------------

CREATE FUNCTION app._paso_publico(ps app.paso) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
    SELECT jsonb_build_object('paso_id', ps.paso_id, 'orden', ps.orden, 'enunciado', ps.enunciado,
        'razones', ps.razones, 'opciones', ps.opciones)
$$;

CREATE FUNCTION app._pista(ps app.paso, p_ce text, p_nivel smallint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('nivel', h.nivel, 'texto', h.texto, 'parrafo_ref', h.parrafo_ref)
    FROM app.pista h
    WHERE h.banco_digest = ps.banco_digest AND h.paso_id = ps.paso_id AND h.nivel = p_nivel AND h.aprobada
      AND (h.ce_id IS NULL OR h.ce_id = p_ce)
    ORDER BY h.ce_id IS NULL, h.pista_id
    LIMIT 1
$$;

CREATE FUNCTION app._actividad_json(a app.actividad) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN a.actividad_id IS NULL THEN NULL ELSE jsonb_build_object(
        'actividad_id', a.actividad_id, 'clase_id', a.clase_id, 'cat_id', a.cat_id, 'fuente', a.fuente, 'ce_id', a.ce_id,
        'contenido', a.contenido, 'origen', a.origen, 'estado', a.estado, 'editada', a.editada, 'version', a.version) END
$$;

-- Validación E1 (CONTRACTS §6). minutos/materiales NULL = solo forma.
CREATE FUNCTION app._errores_e1(c jsonb, p_minutos integer, p_materiales jsonb) RETURNS text[]
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    e text[] := '{}';
    k text;
    campo record;
BEGIN
    IF jsonb_typeof(c) IS DISTINCT FROM 'object' THEN
        RETURN ARRAY['El contenido debe ser un objeto.'];
    END IF;
    FOR k IN SELECT jsonb_object_keys(c) LOOP
        IF k NOT IN ('titulo', 'objetivo', 'materiales', 'pasos', 'minutos', 'pregunta_cierre') THEN
            e := e || format('Campo no permitido: %s.', k);
        END IF;
    END LOOP;
    FOR campo IN SELECT * FROM (VALUES ('titulo', 60), ('objetivo', 160), ('pregunta_cierre', 120)) AS v(nombre, maximo) LOOP
        IF NOT app._texto_json(c->campo.nombre) OR length(c->>campo.nombre) > campo.maximo
            OR (c->>campo.nombre) ~* 'todas las anteriores' THEN
            e := e || format('Texto inválido: %s.', campo.nombre);
        END IF;
    END LOOP;
    IF NOT app._lista_textos(c->'pasos', 3, 5)
        OR EXISTS (SELECT FROM jsonb_array_elements_text(c->'pasos') x WHERE length(x) > 160 OR x ~* 'todas las anteriores') THEN
        e := e || 'Los pasos deben ser de 3 a 5 textos de hasta 160 caracteres.'::text;
    END IF;
    IF NOT app._lista_textos(c->'materiales', 0, 5) THEN
        e := e || 'Materiales inválidos.'::text;
    ELSIF p_materiales IS NOT NULL AND EXISTS (
        SELECT FROM jsonb_array_elements(c->'materiales') m WHERE NOT p_materiales @> jsonb_build_array(m)) THEN
        e := e || 'Materiales no autorizados.'::text;
    END IF;
    IF NOT app._entero_json(c->'minutos') OR (c->>'minutos')::numeric NOT BETWEEN 5 AND 20 THEN
        e := e || 'Minutos fuera de 5-20.'::text;
    ELSIF p_minutos IS NOT NULL AND (c->>'minutos')::integer <> p_minutos THEN
        e := e || 'Los minutos deben coincidir con el tiempo autorizado.'::text;
    END IF;
    RETURN e;
END;
$$;

-- Estado del alumno -----------------------------------------------------------------------------------

CREATE FUNCTION app._paso_de_sesion(s app.sesion_alumno) RETURNS app.paso
LANGUAGE plpgsql STABLE AS $$
DECLARE
    v_digest text;
    v_item text;
    r app.paso;
BEGIN
    IF s.fase = 'fin' THEN
        RETURN r;
    END IF;
    SELECT banco_digest INTO v_digest FROM app.practica WHERE practica_id = s.practica_id;
    v_item := s.items[s.indice + 1];
    IF s.fase = 'gemelo' THEN
        SELECT g.item_id INTO v_item FROM app.item g WHERE g.banco_digest = v_digest AND g.gemelo_de = v_item;
    END IF;
    SELECT * INTO r FROM app.paso WHERE banco_digest = v_digest AND item_id = v_item AND orden = s.paso_orden;
    RETURN r;
END;
$$;

CREATE FUNCTION app.estado_alumno(p_practica uuid, p_alias text) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
    s app.sesion_alumno;
    pr app.practica;
    ps app.paso;
    it app.item;
    v_actual jsonb;
    v_texto jsonb;
    v_pista jsonb;
    v_adapt jsonb;
    v_terminados integer;
    v_sin_ayuda integer;
    v_insignias jsonb;
BEGIN
    SELECT * INTO s FROM app.sesion_alumno WHERE practica_id = p_practica AND alias_hash = p_alias;
    IF NOT FOUND THEN
        PERFORM app.fallo(404, 'NO_EXISTE', 'La sesión no existe.');
    END IF;
    SELECT * INTO pr FROM app.practica WHERE practica_id = p_practica;
    ps := app._paso_de_sesion(s);
    IF ps.paso_id IS NOT NULL THEN
        SELECT * INTO it FROM app.item WHERE banco_digest = ps.banco_digest AND item_id = ps.item_id;
        IF it.texto_id IS NOT NULL THEN
            SELECT jsonb_build_object('titulo', t.titulo, 'parrafos', t.parrafos) INTO v_texto
            FROM app.texto t WHERE t.banco_digest = it.banco_digest AND t.texto_id = it.texto_id;
        END IF;
        v_actual := jsonb_build_object('item_id', it.item_id, 'enunciado', it.enunciado,
            'paso', app._paso_publico(ps), 'texto', v_texto);
    END IF;
    IF pr.modo = 'practica' AND s.fase = 'paso' AND s.pista_nivel > 0 THEN
        v_pista := app._pista(ps, s.pista_ce, s.pista_nivel);
    END IF;

    SELECT jsonb_build_object('menos_items', coalesce(a.menos_items, false), 'mas_tiempo', coalesce(a.mas_tiempo, false),
        'voz', coalesce(a.voz, false), 'letra_grande', coalesce(a.letra_grande, false),
        'alto_contraste', coalesce(a.alto_contraste, false))
    INTO v_adapt
    FROM (SELECT 1) AS uno LEFT JOIN app.adaptacion a ON a.clase_id = pr.clase_id AND a.alias_hash = p_alias;

    SELECT count(*) FILTER (WHERE terminado),
           count(*) FILTER (WHERE pr.modo = 'practica' AND terminado AND correcto_final AND max_pista = 0
                            AND NOT con_solucion AND NOT sin_resolver),
           coalesce(jsonb_agg('sin_ayuda:' || item_id ORDER BY item_id) FILTER (
               WHERE pr.modo = 'practica' AND terminado AND correcto_final AND max_pista = 0
                 AND NOT con_solucion AND NOT sin_resolver), '[]')
    INTO v_terminados, v_sin_ayuda, v_insignias
    FROM app.avance_item WHERE practica_id = p_practica AND alias_hash = p_alias;

    RETURN jsonb_build_object(
        'revision', s.revision, 'modo', pr.modo, 'actual', v_actual, 'fase', s.fase,
        'items_asignados', cardinality(s.items), 'items_terminados', v_terminados, 'sin_ayuda', v_sin_ayuda,
        'pista', v_pista,
        'solucion_disponible_desde', CASE WHEN pr.modo = 'practica' AND s.fase = 'paso' AND s.pista_nivel = 3
            THEN app.rfc3339(s.pista_desde + interval '8 seconds') END,
        'vence_en', app.rfc3339(s.vence_en),
        'adaptaciones', v_adapt, 'insignias', v_insignias);
END;
$$;

CREATE FUNCTION app._siguiente_item(p_practica uuid, p_alias text) RETURNS void
LANGUAGE sql AS $$
    UPDATE app.sesion_alumno
    SET indice = indice + 1, paso_orden = 1,
        fase = CASE WHEN indice + 1 >= cardinality(items) THEN 'fin' ELSE 'paso' END,
        pista_nivel = 0, pista_desde = NULL, pista_ce = NULL
    WHERE practica_id = p_practica AND alias_hash = p_alias
$$;

-- W1 ------------------------------------------------------------------------------------------------

CREATE FUNCTION app.crear_clase(p jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
    v_clave uuid := app.p_uuid(p, 'clave');
    v_cuerpo jsonb := p - 'clave';
    prev app.idempotencia;
    v_digest text;
    v_area text := app.p_texto(p, 'area', 20);
    v_destreza text := app.p_texto(p, 'destreza_codigo', 40);
    v_clase uuid := gen_random_uuid();
    v_practica uuid := gen_random_uuid();
    v_codigo char(5);
    v_token text;
    v_resp jsonb;
BEGIN
    prev := app.idem_previo(v_clave, '/clases', 'instalacion', v_cuerpo);
    IF prev.clave IS NOT NULL THEN
        RETURN prev.respuesta || jsonb_build_object('token',
            app.sha256_hex('docente|' || v_clave || '|' || (prev.respuesta->>'clase_id') || '|' || app.sal()));
    END IF;

    IF v_area NOT IN ('Matemática', 'Lengua') THEN
        PERFORM app.fallo(422, 'CAMPO_INVALIDO', 'Área debe ser Matemática o Lengua.');
    END IF;
    IF NOT app._lista_textos(coalesce(p->'materiales', 'null'), 0, 5)
        OR EXISTS (SELECT FROM jsonb_array_elements_text(p->'materiales') m WHERE length(m) > 60) THEN
        PERFORM app.fallo(422, 'CAMPO_INVALIDO', 'Materiales debe ser una lista de hasta 5 textos.');
    END IF;
    IF app.p_entero(p, 'minutos_refuerzo', 8, 15) NOT IN (8, 10, 15) THEN
        PERFORM app.fallo(422, 'CAMPO_INVALIDO', 'Minutos de refuerzo: 8, 10 o 15.');
    END IF;

    SELECT digest INTO v_digest FROM app.banco_version WHERE vigente;
    IF v_digest IS NULL THEN
        PERFORM app.fallo(503, 'PG_ERROR', 'No hay banco instalado.');
    END IF;
    IF NOT EXISTS (SELECT FROM app.destreza WHERE banco_digest = v_digest AND codigo = v_destreza AND area = v_area)
        OR NOT EXISTS (SELECT FROM app.item WHERE banco_digest = v_digest AND destreza_codigo = v_destreza AND forma = 'A' AND gemelo_de IS NULL)
        OR NOT EXISTS (SELECT FROM app.item WHERE banco_digest = v_digest AND destreza_codigo = v_destreza AND forma = 'B') THEN
        PERFORM app.fallo(422, 'CAMPO_INVALIDO', 'La destreza no existe en el banco para esa área.');
    END IF;

    v_token := app.sha256_hex('docente|' || v_clave || '|' || v_clase || '|' || app.sal());
    INSERT INTO app.clase (clase_id, grado, paralelo, area, banco_digest, destreza_codigo, minutos_refuerzo, materiales,
                           n_estudiantes, docente_codigo, token_hash, token_vence)
    VALUES (v_clase, app.p_texto(p, 'grado', 40), app.p_texto(p, 'paralelo', 10), v_area, v_digest, v_destreza,
            (p->>'minutos_refuerzo')::integer, p->'materiales', app.p_entero(p, 'n_estudiantes', 1, 60),
            app.p_texto(p, 'docente_codigo', 40), app.sha256_hex(v_token), app.ahora() + interval '30 days');

    v_codigo := app._codigo_nuevo();
    INSERT INTO app.practica (practica_id, clase_id, banco_digest, forma, modo, codigo, estado, abierta_en)
    VALUES (v_practica, v_clase, v_digest, 'A', 'practica', v_codigo, 'abierta', app.ahora());
    INSERT INTO app.practica (clase_id, banco_digest, forma, modo, codigo, estado)
    VALUES (v_clase, v_digest, 'B', 'cierre', app._codigo_nuevo(), 'reservada');

    v_resp := jsonb_build_object('clase_id', v_clase, 'practica_id', v_practica, 'codigo', v_codigo);
    PERFORM app.idem_guardar(v_clave, '/clases', 'instalacion', v_cuerpo, 201, v_resp);  -- el token no se guarda
    RETURN v_resp || jsonb_build_object('token', v_token);
END;
$$;

-- Autorización: token docente con alcance de clase; sesión de alumno.
CREATE FUNCTION app.autorizar_docente(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
    c app.clase;
    v_clase uuid;
BEGIN
    IF jsonb_typeof(p->'token') IS DISTINCT FROM 'string' OR (p->>'token') !~ '^[0-9a-f]{64}$' THEN
        PERFORM app.fallo(401, 'SIN_ACCESO', 'Credencial docente ausente.');
    END IF;
    SELECT * INTO c FROM app.clase WHERE token_hash = app.sha256_hex(p->>'token') AND token_vence > app.ahora();
    IF NOT FOUND THEN
        PERFORM app.fallo(401, 'SIN_ACCESO', 'Credencial docente inválida o vencida.');
    END IF;
    IF p ? 'actividad_id' THEN
        SELECT clase_id INTO v_clase FROM app.actividad WHERE actividad_id = app.p_uuid(p, 'actividad_id');
        IF v_clase IS NULL THEN
            PERFORM app.fallo(404, 'NO_EXISTE', 'La actividad no existe.');
        END IF;
    ELSIF p ? 'clase_id' THEN
        v_clase := app.p_uuid(p, 'clase_id');
    END IF;
    IF v_clase IS NOT NULL AND v_clase <> c.clase_id THEN
        PERFORM app.fallo(403, 'FUERA_DE_ALCANCE', 'La credencial no autoriza esa clase.');
    END IF;
    RETURN jsonb_build_object('clase_id', c.clase_id);
END;
$$;

CREATE FUNCTION app.adaptar(p jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
    v_clave uuid := app.p_uuid(p, 'clave');
    c app.clase := app._clase(app.p_uuid(p, 'clase_id'), true);
    v_alias text := app._alias_de(p, c);
    v_cuerpo jsonb := jsonb_build_object('alias_hash', v_alias) || (p - 'clave' - 'numero_lista' - 'alias_hash');
    prev app.idempotencia;
    v_resp jsonb := '{"guardado":true}';
BEGIN
    prev := app.idem_previo(v_clave, '/adaptaciones', 'clase:' || c.clase_id, v_cuerpo);
    IF prev.clave IS NOT NULL THEN
        RETURN prev.respuesta;
    END IF;
    IF EXISTS (SELECT FROM app.sesion_alumno s JOIN app.practica pr USING (practica_id)
               WHERE pr.clase_id = c.clase_id AND s.alias_hash = v_alias) THEN
        PERFORM app.fallo(409, 'ACCION_NO_PERMITIDA', 'La asignación ya empezó y quedó congelada.');
    END IF;
    INSERT INTO app.adaptacion (clase_id, alias_hash, menos_items, mas_tiempo, voz, letra_grande, alto_contraste)
    VALUES (c.clase_id, v_alias, app.p_bool(p, 'menos_items'), app.p_bool(p, 'mas_tiempo'), app.p_bool(p, 'voz'),
            app.p_bool(p, 'letra_grande'), app.p_bool(p, 'alto_contraste'))
    ON CONFLICT (clase_id, alias_hash) DO UPDATE SET
        menos_items = EXCLUDED.menos_items, mas_tiempo = EXCLUDED.mas_tiempo, voz = EXCLUDED.voz,
        letra_grande = EXCLUDED.letra_grande, alto_contraste = EXCLUDED.alto_contraste, actualizada_en = clock_timestamp();
    PERFORM app.idem_guardar(v_clave, '/adaptaciones', 'clase:' || c.clase_id, v_cuerpo, 200, v_resp);
    RETURN v_resp;
END;
$$;

-- W2 ------------------------------------------------------------------------------------------------

CREATE FUNCTION app.leer_codigo(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
    r record;
BEGIN
    SELECT pr.codigo, c.area, pr.modo, pr.estado = 'abierta' AS abierta, pr.estado INTO r
    FROM app.practica pr JOIN app.clase c USING (clase_id)
    WHERE pr.codigo = upper(app.p_texto(p, 'codigo', 5));
    IF NOT FOUND OR r.estado = 'reservada' THEN
        PERFORM app.fallo(404, 'NO_EXISTE', 'Código desconocido.');
    END IF;
    RETURN jsonb_build_object('codigo', r.codigo, 'area', r.area, 'modo', r.modo, 'abierta', r.abierta);
END;
$$;

CREATE FUNCTION app._items_asignados(pr app.practica, p_alias text) RETURNS text[]
LANGUAGE sql STABLE AS $$
    SELECT array_agg(item_id ORDER BY orden) FROM (
        SELECT i.item_id, i.orden
        FROM app.item i JOIN app.clase c ON c.clase_id = pr.clase_id
        WHERE i.banco_digest = pr.banco_digest AND i.destreza_codigo = c.destreza_codigo AND i.forma = pr.forma
          AND i.gemelo_de IS NULL
        ORDER BY i.orden
        LIMIT CASE WHEN EXISTS (SELECT FROM app.adaptacion a WHERE a.clase_id = pr.clase_id AND a.alias_hash = p_alias
                                AND a.menos_items) THEN 2 ELSE 3 END) AS asignados
$$;

CREATE FUNCTION app._vence_individual(pr app.practica, p_alias text) RETURNS timestamptz
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN pr.modo = 'cierre' THEN pr.abierta_en + CASE WHEN EXISTS (
        SELECT FROM app.adaptacion a WHERE a.clase_id = pr.clase_id AND a.alias_hash = p_alias AND a.mas_tiempo)
        THEN interval '15 minutes' ELSE interval '10 minutes' END END
$$;

CREATE FUNCTION app._crear_sesion(pr app.practica, p_alias text, p_origen text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    v_items text[] := app._items_asignados(pr, p_alias);
BEGIN
    INSERT INTO app.sesion_alumno (practica_id, alias_hash, origen, items, vence_en, iniciada_en)
    VALUES (pr.practica_id, p_alias, p_origen, v_items, app._vence_individual(pr, p_alias), app.ahora());
    INSERT INTO app.avance_item (practica_id, alias_hash, banco_digest, item_id)
    SELECT pr.practica_id, p_alias, pr.banco_digest, x FROM unnest(v_items) AS x;
END;
$$;

CREATE FUNCTION app.abrir_sesion(p jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
    v_clave uuid := app.p_uuid(p, 'clave');
    v_codigo text := upper(app.p_texto(p, 'codigo', 5));
    v_origen text := app.p_texto(p, 'origen', 10);
    v_cuerpo jsonb := p - 'clave';
    pr app.practica;
    c app.clase;
    v_alias text;
    prev app.idempotencia;
    v_token text;
    v_vence timestamptz;
    v_resp jsonb;
BEGIN
    IF v_origen NOT IN ('casa', 'clase') THEN
        PERFORM app.fallo(422, 'CAMPO_INVALIDO', 'Origen debe ser casa o clase.');
    END IF;
    prev := app.idem_previo(v_clave, '/sesion', 'codigo:' || v_codigo, v_cuerpo);
    SELECT * INTO pr FROM app.practica WHERE codigo = v_codigo;
    IF NOT FOUND OR pr.estado = 'reservada' THEN
        PERFORM app.fallo(404, 'NO_EXISTE', 'Código desconocido.');
    END IF;
    c := app._clase(pr.clase_id);
    v_alias := app.alias(c.clase_id, app.p_entero(p, 'numero_lista', 1, c.n_estudiantes));
    v_token := app.sha256_hex('sesion|' || v_clave || '|' || pr.practica_id || '|' || v_alias || '|' || app.sal());
    IF prev.clave IS NOT NULL THEN
        RETURN prev.respuesta || jsonb_build_object('sesion', v_token);
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended(pr.practica_id::text || v_alias, 1));
    IF NOT EXISTS (SELECT FROM app.sesion_alumno WHERE practica_id = pr.practica_id AND alias_hash = v_alias) THEN
        IF pr.estado <> 'abierta' OR app.ahora() > coalesce(app._vence_individual(pr, v_alias), 'infinity') THEN
            PERFORM app.fallo(410, 'PRACTICA_CERRADA', 'La práctica ya cerró.');
        END IF;
        PERFORM app._crear_sesion(pr, v_alias, v_origen);
    END IF;
    SELECT vence_en INTO v_vence FROM app.sesion_alumno WHERE practica_id = pr.practica_id AND alias_hash = v_alias;
    INSERT INTO app.sesion_token (token_hash, practica_id, alias_hash, vence_en)
    VALUES (app.sha256_hex(v_token), pr.practica_id, v_alias,
            CASE WHEN v_vence IS NULL THEN app.ahora() + interval '12 hours' ELSE v_vence + interval '30 minutes' END)
    ON CONFLICT (token_hash) DO NOTHING;

    v_resp := jsonb_build_object('practica_id', pr.practica_id, 'estado', app.estado_alumno(pr.practica_id, v_alias));
    PERFORM app.idem_guardar(v_clave, '/sesion', 'codigo:' || v_codigo, v_cuerpo, 200, v_resp);  -- sin el token
    RETURN v_resp || jsonb_build_object('sesion', v_token);
END;
$$;

CREATE FUNCTION app.resolver_sesion(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
    r record;
BEGIN
    IF jsonb_typeof(p->'sesion') IS DISTINCT FROM 'string' OR (p->>'sesion') !~ '^[0-9a-f]{64}$' THEN
        PERFORM app.fallo(401, 'SIN_ACCESO', 'Sesión ausente.');
    END IF;
    SELECT t.practica_id, t.alias_hash, s.origen, pr.clase_id, pr.modo INTO r
    FROM app.sesion_token t
    JOIN app.sesion_alumno s USING (practica_id, alias_hash)
    JOIN app.practica pr USING (practica_id)
    WHERE t.token_hash = app.sha256_hex(p->>'sesion') AND t.vence_en > app.ahora();
    IF NOT FOUND THEN
        PERFORM app.fallo(401, 'SIN_ACCESO', 'Sesión inválida o vencida.');
    END IF;
    RETURN to_jsonb(r);
END;
$$;

CREATE FUNCTION app.leer_estado(p jsonb) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT app.estado_alumno(app.p_uuid(p, 'practica_id'), app.p_alias(p))
$$;

-- Paso privado para el nodo Code de calificación. Si la clave ya se confirmó, devuelve el replay
-- antes de exigir que el paso siga vigente (pérdida de respuesta tras COMMIT).
CREATE FUNCTION app.leer_paso(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
    v_practica uuid := app.p_uuid(p, 'practica_id');
    v_alias text := app.p_alias(p);
    s app.sesion_alumno;
    ps app.paso;
    prev app.idempotencia;
BEGIN
    IF p ? 'clave' THEN
        SELECT * INTO prev FROM app.idempotencia
        WHERE clave = app.p_uuid(p, 'clave') AND ruta = '/intento' AND actor = v_alias;
        IF FOUND THEN
            RETURN jsonb_build_object('replay', true, 'respuesta', prev.respuesta);
        END IF;
    END IF;
    SELECT * INTO s FROM app.sesion_alumno WHERE practica_id = v_practica AND alias_hash = v_alias;
    IF NOT FOUND THEN
        PERFORM app.fallo(404, 'NO_EXISTE', 'La sesión no existe.');
    END IF;
    IF s.fase = 'fin' THEN
        PERFORM app.fallo(409, 'ACCION_NO_PERMITIDA', 'La forma ya terminó.');
    END IF;
    ps := app._paso_de_sesion(s);
    IF ps.paso_id IS DISTINCT FROM app.p_texto(p, 'paso_id', 40) THEN
        PERFORM app.fallo(409, 'REVISION_OBSOLETA', 'Recarga el paso.');
    END IF;
    RETURN jsonb_build_object('replay', false, 'revision', s.revision,
        'paso', jsonb_build_object('paso_id', ps.paso_id, 'item_id', ps.item_id, 'orden', ps.orden,
            'enunciado', ps.enunciado, 'respuesta_esperada', ps.respuesta_esperada, 'tolerancia', ps.tolerancia,
            'es_final', ps.es_final, 'razones', ps.razones, 'opciones', ps.opciones),
        'estado', app.estado_alumno(v_practica, v_alias));
END;
$$;

CREATE FUNCTION app.registrar_intento(p jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
    v_clave uuid := app.p_uuid(p, 'clave');
    v_practica uuid := app.p_uuid(p, 'practica_id');
    v_alias text := app.p_alias(p);
    v_paso_id text := app.p_texto(p, 'paso_id', 40);
    v_rev integer := app.p_entero(p, 'revision', 0, 100000000);
    v_accion text := app.p_texto(p, 'accion', 30);
    v_resp text;
    v_razon text;
    v_correcta boolean;
    v_ce text;
    v_cuerpo jsonb;
    prev app.idempotencia;
    s app.sesion_alumno;
    pr app.practica;
    ps app.paso;
    original app.paso;
    v_ahora timestamptz := app.ahora();
    v_nivel smallint;
    v_solucion text;
    v_estado jsonb;
    v_resultado jsonb;
BEGIN
    IF v_accion NOT IN ('responder', 'otra_pista', 'ver_solucion', 'finalizar_sin_resolver') THEN
        PERFORM app.fallo(422, 'CAMPO_INVALIDO', 'Acción desconocida.');
    END IF;
    IF v_accion = 'responder' THEN
        v_resp := app.p_texto(p, 'respuesta', 200);
        v_razon := app.p_texto(p, 'razon', 40);
        v_correcta := app.p_bool(p, 'correcta');
        IF jsonb_typeof(coalesce(p->'ce_id', 'null')) NOT IN ('null', 'string') THEN
            PERFORM app.fallo(422, 'CAMPO_INVALIDO', 'ce_id inválido.');
        END IF;
        v_ce := nullif(p->>'ce_id', '');
    ELSIF coalesce(p->'respuesta', 'null') <> 'null' OR coalesce(p->'razon', 'null') <> 'null' THEN
        PERFORM app.fallo(422, 'CAMPO_INVALIDO', 'Las acciones de ayuda no llevan respuesta ni razón.');
    END IF;
    -- Hash sobre el mensaje original del alumno, no sobre el veredicto derivado.
    v_cuerpo := jsonb_build_object('paso_id', v_paso_id, 'revision', v_rev, 'accion', v_accion,
                                   'respuesta', v_resp, 'razon', v_razon);

    -- Serializa por alumno y práctica sin bloquear otras listas.
    PERFORM set_config('lock_timeout', '1500ms', true);
    SELECT * INTO s FROM app.sesion_alumno WHERE practica_id = v_practica AND alias_hash = v_alias FOR UPDATE;
    IF NOT FOUND THEN
        PERFORM app.fallo(404, 'NO_EXISTE', 'La sesión no existe.');
    END IF;
    prev := app.idem_previo(v_clave, '/intento', v_alias, v_cuerpo);
    IF prev.clave IS NOT NULL THEN
        RETURN prev.respuesta;  -- replay antes de rechazar una revisión ya superada
    END IF;

    SELECT * INTO pr FROM app.practica WHERE practica_id = v_practica;
    IF pr.estado <> 'abierta' OR (s.vence_en IS NOT NULL AND v_ahora > s.vence_en) THEN
        PERFORM app.fallo(410, 'PRACTICA_CERRADA', 'La práctica ya cerró.');
    END IF;
    IF s.revision <> v_rev THEN
        PERFORM app.fallo(409, 'REVISION_OBSOLETA', 'Recarga el paso.');
    END IF;
    IF s.fase = 'fin' THEN
        PERFORM app.fallo(409, 'ACCION_NO_PERMITIDA', 'La forma ya terminó.');
    END IF;
    ps := app._paso_de_sesion(s);
    IF ps.paso_id IS DISTINCT FROM v_paso_id THEN
        PERFORM app.fallo(409, 'REVISION_OBSOLETA', 'Recarga el paso.');
    END IF;
    IF v_accion = 'responder' THEN
        IF NOT EXISTS (SELECT FROM jsonb_array_elements(ps.razones) z WHERE z->>'id' = v_razon) THEN
            PERFORM app.fallo(422, 'CAMPO_INVALIDO', 'La razón no está entre las opciones del paso.');
        END IF;
        IF v_correcta AND v_ce IS NOT NULL THEN
            PERFORM app.fallo(422, 'CAMPO_INVALIDO', 'Una respuesta correcta no lleva CE.');
        END IF;
        IF v_ce IS NOT NULL AND NOT EXISTS (
            SELECT FROM app.concepto_erroneo WHERE banco_digest = pr.banco_digest AND ce_id = v_ce) THEN
            PERFORM app.fallo(422, 'CAMPO_INVALIDO', 'CE desconocido para el banco de la práctica.');
        END IF;
    END IF;

    IF pr.modo = 'cierre' THEN
        -- Forma B: una respuesta por paso, sin ayudas ni segunda oportunidad.
        IF v_accion <> 'responder' THEN
            PERFORM app.fallo(409, 'ACCION_NO_PERMITIDA', 'El cierre no admite ayudas.');
        END IF;
        INSERT INTO app.intento (practica_id, alias_hash, banco_digest, item_id, paso_id, forma, accion, respuesta, razon,
                                 correcta, ce_id, pista_nivel, origen, revision, clave, ts)
        VALUES (v_practica, v_alias, pr.banco_digest, ps.item_id, ps.paso_id, 'B', 'responder', v_resp, v_razon,
                v_correcta, v_ce, 0, s.origen, s.revision, v_clave, v_ahora);
        IF ps.es_final THEN
            UPDATE app.avance_item SET terminado = true, correcto_final = v_correcta
            WHERE practica_id = v_practica AND alias_hash = v_alias AND item_id = ps.item_id;
            PERFORM app._siguiente_item(v_practica, v_alias);
        ELSE
            UPDATE app.sesion_alumno SET paso_orden = paso_orden + 1
            WHERE practica_id = v_practica AND alias_hash = v_alias;
        END IF;

    ELSIF s.fase = 'gemelo' THEN
        -- Gemelo sin ayuda y sin peso diagnóstico; al resolverlo se retoma el ítem original.
        IF v_accion IN ('otra_pista', 'ver_solucion') THEN
            PERFORM app.fallo(409, 'ACCION_NO_PERMITIDA', 'El gemelo no admite ayudas.');
        END IF;
        SELECT * INTO original FROM app.paso
        WHERE banco_digest = pr.banco_digest AND item_id = s.items[s.indice + 1] AND orden = s.paso_orden;
        INSERT INTO app.intento (practica_id, alias_hash, banco_digest, item_id, paso_id, forma, accion, respuesta, razon,
                                 correcta, ce_id, pista_nivel, es_gemelo, origen, revision, clave, ts)
        VALUES (v_practica, v_alias, pr.banco_digest, ps.item_id, ps.paso_id, 'A', v_accion, v_resp, v_razon,
                v_correcta, v_ce, 0, true, s.origen, s.revision, v_clave, v_ahora);
        IF v_accion = 'finalizar_sin_resolver' THEN
            UPDATE app.avance_item SET terminado = true, sin_resolver = true, correcto_final = false
            WHERE practica_id = v_practica AND alias_hash = v_alias AND item_id = original.item_id;
            PERFORM app._siguiente_item(v_practica, v_alias);
        ELSIF v_correcta AND original.es_final THEN
            UPDATE app.avance_item SET terminado = true, correcto_final = true
            WHERE practica_id = v_practica AND alias_hash = v_alias AND item_id = original.item_id;
            PERFORM app._siguiente_item(v_practica, v_alias);
        ELSIF v_correcta THEN
            UPDATE app.sesion_alumno SET fase = 'paso', paso_orden = paso_orden + 1
            WHERE practica_id = v_practica AND alias_hash = v_alias;
        END IF;

    ELSE
        -- Forma A, paso original con pistas escalonadas (CONTRACTS §5.1-5.3).
        v_nivel := s.pista_nivel;
        IF v_accion = 'responder' AND v_correcta THEN
            INSERT INTO app.intento (practica_id, alias_hash, banco_digest, item_id, paso_id, forma, accion, respuesta, razon,
                                     correcta, ce_id, pista_nivel, origen, revision, clave, ts)
            VALUES (v_practica, v_alias, pr.banco_digest, ps.item_id, ps.paso_id, 'A', 'responder', v_resp, v_razon,
                    true, NULL, v_nivel, s.origen, s.revision, v_clave, v_ahora);
            IF ps.es_final THEN
                UPDATE app.avance_item SET terminado = true, correcto_final = true
                WHERE practica_id = v_practica AND alias_hash = v_alias AND item_id = ps.item_id;
                PERFORM app._siguiente_item(v_practica, v_alias);
            ELSE
                UPDATE app.sesion_alumno SET paso_orden = paso_orden + 1, pista_nivel = 0, pista_desde = NULL, pista_ce = NULL
                WHERE practica_id = v_practica AND alias_hash = v_alias;
            END IF;

        ELSIF v_accion IN ('responder', 'otra_pista') THEN
            IF v_accion = 'otra_pista' THEN
                IF s.pista_nivel = 3 THEN
                    PERFORM app.fallo(409, 'ACCION_NO_PERMITIDA', 'No hay una cuarta pista.');
                ELSIF s.pista_nivel > 0 AND v_ahora < s.pista_desde + interval '8 seconds' THEN
                    PERFORM app.fallo(409, 'PISTA_TEMPRANA', 'Lee la pista unos segundos más.');
                END IF;
                v_nivel := s.pista_nivel + 1;
            ELSIF s.pista_nivel = 0 THEN
                v_nivel := 1;
            ELSIF s.pista_nivel < 3 AND v_ahora >= s.pista_desde + interval '8 seconds' THEN
                v_nivel := s.pista_nivel + 1;
            END IF;  -- error antes de 8 s: conserva la pista actual
            INSERT INTO app.intento (practica_id, alias_hash, banco_digest, item_id, paso_id, forma, accion, respuesta, razon,
                                     correcta, ce_id, pista_nivel, origen, revision, clave, ts)
            VALUES (v_practica, v_alias, pr.banco_digest, ps.item_id, ps.paso_id, 'A', v_accion, v_resp, v_razon,
                    v_correcta, v_ce, CASE WHEN v_accion = 'otra_pista' THEN v_nivel ELSE s.pista_nivel END,
                    s.origen, s.revision, v_clave, v_ahora);
            IF v_nivel <> s.pista_nivel THEN
                UPDATE app.sesion_alumno SET pista_nivel = v_nivel, pista_desde = v_ahora, pista_ce = coalesce(v_ce, pista_ce)
                WHERE practica_id = v_practica AND alias_hash = v_alias;
                UPDATE app.avance_item SET max_pista = greatest(max_pista, v_nivel)
                WHERE practica_id = v_practica AND alias_hash = v_alias AND item_id = ps.item_id;
            END IF;

        ELSIF v_accion = 'ver_solucion' THEN
            IF s.pista_nivel < 3 THEN
                PERFORM app.fallo(409, 'ACCION_NO_PERMITIDA', 'La solución se habilita después de la tercera pista.');
            ELSIF v_ahora < s.pista_desde + interval '8 seconds' THEN
                PERFORM app.fallo(409, 'PISTA_TEMPRANA', 'Lee la pista unos segundos más.');
            END IF;
            INSERT INTO app.intento (practica_id, alias_hash, banco_digest, item_id, paso_id, forma, accion,
                                     pista_nivel, origen, revision, clave, ts)
            VALUES (v_practica, v_alias, pr.banco_digest, ps.item_id, ps.paso_id, 'A', 'ver_solucion', 3,
                    s.origen, s.revision, v_clave, v_ahora);
            UPDATE app.avance_item SET con_solucion = true, max_pista = 3
            WHERE practica_id = v_practica AND alias_hash = v_alias AND item_id = ps.item_id;
            v_solucion := ps.solucion;
            UPDATE app.sesion_alumno SET fase = 'gemelo', pista_nivel = 0, pista_desde = NULL, pista_ce = NULL
            WHERE practica_id = v_practica AND alias_hash = v_alias;

        ELSE  -- finalizar_sin_resolver
            INSERT INTO app.intento (practica_id, alias_hash, banco_digest, item_id, paso_id, forma, accion,
                                     pista_nivel, origen, revision, clave, ts)
            VALUES (v_practica, v_alias, pr.banco_digest, ps.item_id, ps.paso_id, 'A', 'finalizar_sin_resolver',
                    s.pista_nivel, s.origen, s.revision, v_clave, v_ahora);
            UPDATE app.avance_item SET terminado = true, sin_resolver = true, correcto_final = false
            WHERE practica_id = v_practica AND alias_hash = v_alias AND item_id = ps.item_id;
            PERFORM app._siguiente_item(v_practica, v_alias);
        END IF;
    END IF;

    UPDATE app.sesion_alumno SET revision = revision + 1 WHERE practica_id = v_practica AND alias_hash = v_alias;
    v_estado := app.estado_alumno(v_practica, v_alias);
    v_resultado := jsonb_build_object(
        'correcta', CASE WHEN pr.modo = 'cierre' OR v_accion <> 'responder' THEN NULL ELSE v_correcta END,
        'ce_id', CASE WHEN pr.modo = 'cierre' THEN NULL ELSE v_ce END,
        'pista', v_estado->'pista',
        'solucion', v_solucion,
        'estado', v_estado);
    PERFORM app.idem_guardar(v_clave, '/intento', v_alias, v_cuerpo, 200, v_resultado);
    RETURN v_resultado;
END;
$$;

CREATE FUNCTION app.leer_papel(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
    c app.clase := app._clase(app.p_uuid(p, 'clase_id'));
    v_forma text := coalesce(p->>'forma', 'A');
    pr app.practica;
    v_limite integer := 3;
BEGIN
    IF v_forma NOT IN ('A', 'B') THEN
        PERFORM app.fallo(422, 'CAMPO_INVALIDO', 'Forma debe ser A o B.');
    END IF;
    pr := app._practica(c.clase_id, v_forma);
    IF p ? 'numero_lista' AND EXISTS (SELECT FROM app.adaptacion a WHERE a.clase_id = c.clase_id
            AND a.alias_hash = app._alias_de(p - 'alias_hash', c) AND a.menos_items) THEN
        v_limite := 2;
    END IF;
    RETURN jsonb_build_object('forma', v_forma, 'texto', (
            SELECT jsonb_build_object('titulo', t.titulo, 'parrafos', t.parrafos)
            FROM app.item i JOIN app.texto t ON t.banco_digest = i.banco_digest AND t.texto_id = i.texto_id
            WHERE i.banco_digest = pr.banco_digest AND i.destreza_codigo = c.destreza_codigo AND i.forma = v_forma
            ORDER BY i.orden LIMIT 1),
        'items', (
            SELECT coalesce(jsonb_agg(jsonb_build_object('item_id', i.item_id, 'enunciado', i.enunciado, 'pasos', (
                    SELECT jsonb_agg(app._paso_publico(ps) ORDER BY ps.orden) FROM app.paso ps
                    WHERE ps.banco_digest = i.banco_digest AND ps.item_id = i.item_id)) ORDER BY i.orden), '[]')
            FROM (SELECT * FROM app.item i
                  WHERE i.banco_digest = pr.banco_digest AND i.destreza_codigo = c.destreza_codigo AND i.forma = v_forma
                    AND i.gemelo_de IS NULL ORDER BY i.orden LIMIT v_limite) AS i));
END;
$$;

-- Captura docente de una hoja de papel: todo o nada.
CREATE FUNCTION app.capturar_hoja(p jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
    v_clave uuid := app.p_uuid(p, 'clave');
    c app.clase := app._clase(app.p_uuid(p, 'clase_id'));
    pr app.practica;
    v_alias text;
    v_cuerpo jsonb;
    prev app.idempotencia;
    s app.sesion_alumno;
    v_esperados text[];
    v_n integer;
    v_resp jsonb;
BEGIN
    IF coalesce(p->>'origen', 'papel') <> 'papel' THEN
        PERFORM app.fallo(422, 'CAMPO_INVALIDO', 'La captura solo admite origen papel.');
    END IF;
    IF p ? 'practica_id' THEN
        SELECT * INTO pr FROM app.practica WHERE practica_id = app.p_uuid(p, 'practica_id');
    ELSE
        SELECT * INTO pr FROM app.practica WHERE codigo = upper(app.p_texto(p, 'codigo', 5));
    END IF;
    IF NOT FOUND THEN
        PERFORM app.fallo(404, 'NO_EXISTE', 'La práctica no existe.');
    ELSIF pr.clase_id <> c.clase_id THEN
        PERFORM app.fallo(403, 'FUERA_DE_ALCANCE', 'La práctica es de otra clase.');
    ELSIF pr.estado = 'reservada' THEN
        PERFORM app.fallo(409, 'REQUIERE_APROBACION', 'El cierre aún no se abrió.');
    END IF;
    IF jsonb_typeof(p->'filas') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'filas') NOT BETWEEN 1 AND 30 THEN
        PERFORM app.fallo(422, 'CAMPO_INVALIDO', 'filas debe ser una lista de 1 a 30 respuestas.');
    END IF;
    v_alias := app._alias_de(p, c);
    v_cuerpo := jsonb_build_object('practica_id', pr.practica_id, 'alias_hash', v_alias, 'filas',
        (SELECT jsonb_agg(f - 'correcta' - 'ce_id' ORDER BY n) FROM jsonb_array_elements(p->'filas') WITH ORDINALITY AS x(f, n)));
    prev := app.idem_previo(v_clave, '/captura', 'clase:' || c.clase_id, v_cuerpo);
    IF prev.clave IS NOT NULL THEN
        RETURN prev.respuesta;
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended(pr.practica_id::text || v_alias, 1));
    SELECT * INTO s FROM app.sesion_alumno WHERE practica_id = pr.practica_id AND alias_hash = v_alias FOR UPDATE;
    IF FOUND AND EXISTS (SELECT FROM app.intento WHERE practica_id = pr.practica_id AND alias_hash = v_alias) THEN
        PERFORM app.fallo(409, 'ACCION_NO_PERMITIDA', 'Esta asignación ya tiene respuestas registradas.');
    ELSIF NOT FOUND THEN
        PERFORM app._crear_sesion(pr, v_alias, 'papel');
        SELECT * INTO s FROM app.sesion_alumno WHERE practica_id = pr.practica_id AND alias_hash = v_alias;
    END IF;

    SELECT array_agg(ps.paso_id ORDER BY ps.paso_id) INTO v_esperados
    FROM app.paso ps WHERE ps.banco_digest = pr.banco_digest AND ps.item_id = ANY (s.items);
    IF EXISTS (
        SELECT FROM jsonb_array_elements(p->'filas') f
        WHERE jsonb_typeof(f) <> 'object' OR NOT app._texto_json(f->'paso_id') OR NOT app._texto_json(f->'respuesta')
           OR NOT app._texto_json(f->'razon') OR jsonb_typeof(f->'correcta') IS DISTINCT FROM 'boolean'
           OR jsonb_typeof(coalesce(f->'ce_id', 'null')) NOT IN ('null', 'string')
           OR ((f->>'correcta')::boolean AND f->>'ce_id' IS NOT NULL)
    ) OR (SELECT array_agg(f->>'paso_id' ORDER BY f->>'paso_id') FROM jsonb_array_elements(p->'filas') f) IS DISTINCT FROM v_esperados
      OR EXISTS (
        SELECT FROM jsonb_array_elements(p->'filas') f
        JOIN app.paso ps ON ps.banco_digest = pr.banco_digest AND ps.paso_id = f->>'paso_id'
        WHERE NOT EXISTS (SELECT FROM jsonb_array_elements(ps.razones) z WHERE z->>'id' = f->>'razon')
           OR (f->>'ce_id' IS NOT NULL AND NOT EXISTS (
                SELECT FROM app.concepto_erroneo ce WHERE ce.banco_digest = pr.banco_digest AND ce.ce_id = f->>'ce_id'))
    ) THEN
        PERFORM app.fallo(422, 'CAMPO_INVALIDO', 'La hoja debe traer una respuesta válida por cada paso asignado.');
    END IF;

    INSERT INTO app.intento (practica_id, alias_hash, banco_digest, item_id, paso_id, forma, accion, respuesta, razon,
                             correcta, ce_id, pista_nivel, origen, revision, clave, ts)
    SELECT pr.practica_id, v_alias, pr.banco_digest, ps.item_id, ps.paso_id, pr.forma, 'responder', f->>'respuesta',
           f->>'razon', (f->>'correcta')::boolean, f->>'ce_id', 0, 'papel', s.revision, v_clave, app.ahora()
    FROM jsonb_array_elements(p->'filas') f
    JOIN app.paso ps ON ps.banco_digest = pr.banco_digest AND ps.paso_id = f->>'paso_id';
    GET DIAGNOSTICS v_n = ROW_COUNT;

    UPDATE app.avance_item av SET terminado = true, correcto_final = (f->>'correcta')::boolean
    FROM jsonb_array_elements(p->'filas') f
    JOIN app.paso ps ON ps.banco_digest = pr.banco_digest AND ps.paso_id = f->>'paso_id' AND ps.es_final
    WHERE av.practica_id = pr.practica_id AND av.alias_hash = v_alias AND av.item_id = ps.item_id;
    UPDATE app.sesion_alumno SET indice = cardinality(items), fase = 'fin', paso_orden = 1, revision = revision + 1
    WHERE practica_id = pr.practica_id AND alias_hash = v_alias;

    v_resp := jsonb_build_object('guardados', v_n, 'origen', 'papel');
    PERFORM app.idem_guardar(v_clave, '/captura', 'clase:' || c.clase_id, v_cuerpo, 200, v_resp);
    RETURN v_resp;
END;
$$;

-- W3 ------------------------------------------------------------------------------------------------

CREATE FUNCTION app.leer_panel(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
    c app.clase := app._clase(app.p_uuid(p, 'clase_id'));
    pa app.practica := app._practica(c.clase_id, 'A');
    pb app.practica := app._practica(c.clase_id, 'B');
    v_practicaron integer;
    v_con integer := 0;
    v_ce text;
    v_paso integer;
    v_insuficiente boolean;
    v_ayuda jsonb;
    v_por_nivel jsonb;
    v_comp jsonb;
    v_actividad app.actividad;
    v_salud jsonb;
BEGIN
    SELECT count(DISTINCT alias_hash) INTO v_practicaron
    FROM app.intento WHERE practica_id = pa.practica_id AND NOT es_gemelo;
    v_insuficiente := v_practicaron < 10;

    -- Patrón: mismo CE en >= 2 ítems distintos de A (gemelos excluidos). Empate: ce_id ascendente.
    SELECT ce_id, n INTO v_ce, v_con FROM (
        SELECT ce_id, count(*) AS n FROM (
            SELECT ce_id, alias_hash FROM app.intento
            WHERE practica_id = pa.practica_id AND NOT es_gemelo AND ce_id IS NOT NULL
            GROUP BY ce_id, alias_hash HAVING count(DISTINCT item_id) >= 2) AS con_patron
        GROUP BY ce_id) AS por_ce
    ORDER BY n DESC, ce_id LIMIT 1;
    v_con := coalesce(v_con, 0);

    SELECT ps.orden INTO v_paso
    FROM app.intento i JOIN app.paso ps ON ps.banco_digest = i.banco_digest AND ps.paso_id = i.paso_id
    WHERE i.practica_id = pa.practica_id AND NOT i.es_gemelo AND i.correcta = false AND (v_ce IS NULL OR i.ce_id = v_ce)
    GROUP BY ps.orden ORDER BY count(DISTINCT (i.alias_hash, i.item_id)) DESC, ps.orden LIMIT 1;

    -- Estado por alumno según el peor nivel de ayuda de sus ítems terminados.
    WITH alumnos AS (
        SELECT DISTINCT alias_hash FROM app.intento WHERE practica_id = pa.practica_id AND NOT es_gemelo
    ), estado AS (
        SELECT CASE
            WHEN count(*) FILTER (WHERE av.terminado) = 0 OR bool_or(av.terminado AND av.sin_resolver) THEN 'sin_resolver'
            WHEN bool_or(av.terminado AND av.con_solucion) THEN 'con_solucion'
            WHEN bool_or(av.terminado AND av.max_pista > 0) THEN 'con_pistas'
            ELSE 'sin_ayuda' END AS e
        FROM alumnos a LEFT JOIN app.avance_item av ON av.practica_id = pa.practica_id AND av.alias_hash = a.alias_hash
        GROUP BY a.alias_hash
    )
    SELECT jsonb_build_object('sin_ayuda', count(*) FILTER (WHERE e = 'sin_ayuda'),
        'con_pistas', count(*) FILTER (WHERE e = 'con_pistas'), 'con_solucion', count(*) FILTER (WHERE e = 'con_solucion'),
        'sin_resolver', count(*) FILTER (WHERE e = 'sin_resolver'))
    INTO v_ayuda FROM estado;

    -- Pasos resueltos según la pista máxima vista en ese paso.
    SELECT jsonb_build_array(count(*) FILTER (WHERE pista_nivel = 1), count(*) FILTER (WHERE pista_nivel = 2),
                             count(*) FILTER (WHERE pista_nivel = 3))
    INTO v_por_nivel
    FROM app.intento WHERE practica_id = pa.practica_id AND NOT es_gemelo AND accion = 'responder' AND correcta;
    v_ayuda := v_ayuda || jsonb_build_object('por_nivel', v_por_nivel);

    -- Comparación A/B solo con alumnos que terminaron todos sus ítems en ambas formas.
    WITH fa AS (
        SELECT s.alias_hash, cardinality(s.items) AS n, s.fase = 'fin' AS completo,
               EXISTS (SELECT FROM app.intento i WHERE i.practica_id = s.practica_id AND i.alias_hash = s.alias_hash
                       AND NOT i.es_gemelo) AS empezo
        FROM app.sesion_alumno s WHERE s.practica_id = pa.practica_id
    ), fb AS (
        SELECT s.alias_hash, cardinality(s.items) AS n, s.fase = 'fin' AS completo,
               EXISTS (SELECT FROM app.intento i WHERE i.practica_id = s.practica_id AND i.alias_hash = s.alias_hash) AS empezo
        FROM app.sesion_alumno s WHERE s.practica_id = pb.practica_id
    ), u AS (
        SELECT alias_hash, coalesce(fa.completo, false) AS ca, coalesce(fa.empezo, false) AS sa,
               coalesce(fb.completo, false) AS cb, coalesce(fb.empezo, false) AS sb, fa.n AS na, fb.n AS nb
        FROM fa FULL JOIN fb USING (alias_hash)
        WHERE pb.estado <> 'reservada'
    ), pares AS (
        SELECT * FROM u WHERE ca AND cb
    ), totales AS (
        SELECT
            (SELECT count(*) FROM pares) AS pares,
            (SELECT count(*) FROM u WHERE ca AND NOT sb) AS solo_a,
            (SELECT count(*) FROM u WHERE cb AND NOT sa) AS solo_b,
            (SELECT count(*) FROM u WHERE (sa OR sb) AND NOT (ca AND cb) AND NOT (ca AND NOT sb) AND NOT (cb AND NOT sa)) AS parciales,
            (SELECT count(*) FROM app.avance_item av JOIN pares USING (alias_hash)
             WHERE av.practica_id = pa.practica_id AND av.terminado AND av.correcto_final AND av.max_pista = 0
               AND NOT av.con_solucion AND NOT av.sin_resolver) AS antes,
            (SELECT count(*) FROM app.avance_item av JOIN pares USING (alias_hash)
             WHERE av.practica_id = pb.practica_id AND av.correcto_final) AS despues,
            (SELECT coalesce(sum(na), 0) FROM pares) AS total_a,
            (SELECT coalesce(sum(nb), 0) FROM pares) AS total_b
    )
    SELECT jsonb_build_object('pares', pares, 'solo_a', solo_a, 'solo_b', solo_b, 'parciales', parciales,
        'antes', antes, 'despues', despues, 'total_a', total_a, 'total_b', total_b,
        'delta_pp', CASE WHEN total_a > 0 AND total_b > 0
            THEN round((despues::numeric / total_b - antes::numeric / total_a) * 100, 1) END)
    INTO v_comp FROM totales;

    SELECT * INTO v_actividad FROM app.actividad WHERE clase_id = c.clase_id AND vigente;
    SELECT estado INTO v_salud FROM app.salud;

    RETURN jsonb_build_object(
        'clase_id', c.clase_id, 'destreza_codigo', c.destreza_codigo, 'datos_ficticios', c.datos_ficticios,
        'practicaron', v_practicaron, 'con_patron', v_con,
        'porcentaje', CASE WHEN NOT v_insuficiente THEN round(100.0 * v_con / v_practicaron, 1) END,
        'ce_id', CASE WHEN NOT v_insuficiente THEN v_ce END,
        'paso_frecuente', CASE WHEN NOT v_insuficiente THEN v_paso END,
        'datos_insuficientes', v_insuficiente,
        'ayuda', v_ayuda,
        'adaptaciones_activas', (SELECT count(*) FROM app.adaptacion a WHERE a.clase_id = c.clase_id
            AND (a.menos_items OR a.mas_tiempo OR a.voz OR a.letra_grande OR a.alto_contraste)),
        'comparacion', v_comp,
        'actividad', app._actividad_json(v_actividad),
        'salud', coalesce(v_salud, '{"n8n":"ok","postgres":"ok","ollama":"desconocido","semaforo":"amarillo"}'));
END;
$$;

CREATE FUNCTION app.leer_intentos(p jsonb) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('intentos', coalesce(jsonb_agg(jsonb_build_object(
        'item_id', i.item_id, 'paso_id', i.paso_id, 'ce_id', i.ce_id, 'correcta', i.correcta, 'pista_nivel', i.pista_nivel,
        'origen', i.origen, 'ts', app.rfc3339(i.ts)) ORDER BY i.ts, i.intento_id), '[]'))
    FROM app.intento i JOIN app.practica pr USING (practica_id)
    WHERE pr.clase_id = (app._clase(app.p_uuid(p, 'clase_id'))).clase_id AND NOT i.es_gemelo
$$;

-- W4 ------------------------------------------------------------------------------------------------

CREATE FUNCTION app.contexto_refuerzo(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
    c app.clase := app._clase(app.p_uuid(p, 'clase_id'));
    v_panel jsonb := app.leer_panel(jsonb_build_object('clase_id', c.clase_id));
    v_ce text := v_panel->>'ce_id';
    v_base jsonb;
    v_ejemplo text;
    d app.destreza;
    ce app.concepto_erroneo;
BEGIN
    IF v_ce IS NULL AND coalesce(p->>'accion', 'proponer') = 'usar_base' THEN
        SELECT cc.ce_id INTO v_ce FROM app.catalogo_ce cc
        JOIN app.concepto_erroneo e ON e.banco_digest = cc.banco_digest AND e.ce_id = cc.ce_id
        WHERE cc.banco_digest = c.banco_digest AND e.destreza_codigo = c.destreza_codigo
        ORDER BY cc.cat_id, cc.ce_id LIMIT 1;
    END IF;
    IF v_ce IS NULL THEN
        PERFORM app.fallo(409, 'DATOS_INSUFICIENTES', 'Aún no hay un patrón con muestra suficiente.');
    END IF;
    SELECT * INTO d FROM app.destreza WHERE banco_digest = c.banco_digest AND codigo = c.destreza_codigo;
    SELECT * INTO ce FROM app.concepto_erroneo WHERE banco_digest = c.banco_digest AND ce_id = v_ce;
    SELECT r->>'respuesta' INTO v_ejemplo
    FROM app.item i JOIN app.paso ps ON ps.banco_digest = i.banco_digest AND ps.item_id = i.item_id
    CROSS JOIN LATERAL jsonb_array_elements(ps.tolerancia->'reglas_ce') r
    WHERE i.banco_digest = c.banco_digest AND i.destreza_codigo = c.destreza_codigo AND i.forma = 'A'
      AND i.gemelo_de IS NULL AND r->>'ce_id' = v_ce
    ORDER BY i.orden, ps.orden LIMIT 1;
    SELECT jsonb_build_object('cat_id', ac.cat_id, 'ce_ids', (SELECT jsonb_agg(x.ce_id ORDER BY x.ce_id) FROM app.catalogo_ce x
               WHERE x.banco_digest = ac.banco_digest AND x.cat_id = ac.cat_id),
           'nombre', ac.nombre, 'fuente', ac.fuente, 'pasos', ac.pasos, 'minutos', ac.minutos,
           'materiales', ac.materiales, 'objetivo', ac.objetivo, 'pregunta_cierre', ac.pregunta_cierre)
    INTO v_base
    FROM app.actividad_catalogo ac JOIN app.catalogo_ce cc USING (banco_digest, cat_id)
    WHERE ac.banco_digest = c.banco_digest AND cc.ce_id = v_ce ORDER BY ac.cat_id LIMIT 1;
    IF v_base IS NULL THEN
        PERFORM app.fallo(409, 'DATOS_INSUFICIENTES', 'El catálogo no tiene actividad para ese CE.');
    END IF;
    -- Solo agregados: ni alias, ni respuestas individuales, ni adaptaciones.
    RETURN jsonb_build_object('contexto', jsonb_build_object(
            'area', c.area, 'destreza_codigo', c.destreza_codigo, 'texto_destreza', d.texto, 'ce_id', v_ce,
            'descripcion_ce', ce.descripcion, 'ejemplo_error', v_ejemplo,
            'n_patron', (v_panel->>'con_patron')::integer, 'n_total', (v_panel->>'practicaron')::integer,
            'paso', (v_panel->>'paso_frecuente')::integer, 'minutos', c.minutos_refuerzo, 'materiales', c.materiales),
        'base', v_base);
END;
$$;

CREATE FUNCTION app.guardar_borrador(p jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
    v_clave uuid := app.p_uuid(p, 'clave');
    c app.clase := app._clase(app.p_uuid(p, 'clase_id'), true);  -- serializa borradores de la clase
    v_cuerpo jsonb := p - 'clave' - 'resume_url';
    v_origen text := app.p_texto(p, 'origen', 10);
    v_cat text := app.p_texto(p, 'cat_id', 60);
    v_ce text := app.p_texto(p, 'ce_id', 60);
    v_errores text[];
    v_fuente text;
    a app.actividad;
    prev app.idempotencia;
BEGIN
    prev := app.idem_previo(v_clave, '/refuerzo', 'clase:' || c.clase_id, v_cuerpo);
    IF prev.clave IS NOT NULL THEN
        RETURN prev.respuesta;  -- una inferencia tardía de la misma petición no crea otro borrador
    END IF;
    IF v_origen NOT IN ('ia', 'plantilla') THEN
        PERFORM app.fallo(422, 'CAMPO_INVALIDO', 'Origen debe ser ia o plantilla.');
    END IF;
    IF EXISTS (SELECT FROM app.actividad WHERE clase_id = c.clase_id AND estado = 'aprobada') THEN
        PERFORM app.fallo(409, 'ACCION_NO_PERMITIDA', 'La clase ya tiene una actividad aprobada.');
    END IF;
    SELECT ac.fuente INTO v_fuente FROM app.actividad_catalogo ac JOIN app.catalogo_ce cc USING (banco_digest, cat_id)
    WHERE ac.banco_digest = c.banco_digest AND ac.cat_id = v_cat AND cc.ce_id = v_ce;
    IF v_fuente IS NULL THEN
        PERFORM app.fallo(422, 'CAMPO_INVALIDO', 'La actividad del catálogo no corresponde a ese CE.');
    END IF;
    -- La IA debe respetar minutos y materiales autorizados; la plantilla conserva los de su fuente.
    v_errores := app._errores_e1(p->'contenido',
        CASE WHEN v_origen = 'ia' THEN c.minutos_refuerzo END,
        CASE WHEN v_origen = 'ia' THEN c.materiales END);
    IF cardinality(v_errores) > 0 THEN
        PERFORM app.fallo(422, 'CAMPO_INVALIDO', array_to_string(v_errores, ' '));
    END IF;

    UPDATE app.actividad SET vigente = false WHERE clase_id = c.clase_id AND vigente;
    INSERT INTO app.actividad (clase_id, banco_digest, cat_id, ce_id, fuente, contenido, contenido_original, origen, motivo,
                               version, resume_url)
    VALUES (c.clase_id, c.banco_digest, v_cat, v_ce, v_fuente, p->'contenido', p->'contenido', v_origen,
            left(p->>'motivo', 200),
            coalesce((SELECT max(version) FROM app.actividad WHERE clase_id = c.clase_id), 0) + 1,
            nullif(p->>'resume_url', ''))
    RETURNING * INTO a;
    PERFORM app.idem_guardar(v_clave, '/refuerzo', 'clase:' || c.clase_id, v_cuerpo, 201, app._actividad_json(a));
    RETURN app._actividad_json(a);
END;
$$;

CREATE FUNCTION app.registrar_espera(p jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
    v_url text := app.p_texto(p, 'resume_url', 500);
BEGIN
    UPDATE app.actividad SET resume_url = v_url
    WHERE actividad_id = app.p_uuid(p, 'actividad_id') AND estado = 'borrador';
    IF NOT FOUND THEN
        PERFORM app.fallo(409, 'ACCION_NO_PERMITIDA', 'La actividad no admite espera.');
    END IF;
    RETURN '{"guardado":true}';
END;
$$;

CREATE FUNCTION app.leer_actividad(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
    a app.actividad;
BEGIN
    SELECT * INTO a FROM app.actividad WHERE actividad_id = app.p_uuid(p, 'actividad_id');
    IF NOT FOUND THEN
        PERFORM app.fallo(404, 'NO_EXISTE', 'La actividad no existe.');
    END IF;
    RETURN app._actividad_json(a);
END;
$$;

CREATE FUNCTION app.aprobar(p jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
    v_clave uuid := app.p_uuid(p, 'clave');
    c app.clase := app._clase(app.p_uuid(p, 'clase_id'), true);
    v_cuerpo jsonb := p - 'clave';
    v_version integer := app.p_entero(p, 'version', 1, 1000000);
    v_errores text[];
    a app.actividad;
    prev app.idempotencia;
BEGIN
    prev := app.idem_previo(v_clave, '/aprobar', 'clase:' || c.clase_id, v_cuerpo);
    IF prev.clave IS NOT NULL THEN
        RETURN prev.respuesta;
    END IF;
    SELECT * INTO a FROM app.actividad WHERE actividad_id = app.p_uuid(p, 'actividad_id') FOR UPDATE;
    IF NOT FOUND THEN
        PERFORM app.fallo(404, 'NO_EXISTE', 'La actividad no existe.');
    ELSIF a.clase_id <> c.clase_id THEN
        PERFORM app.fallo(403, 'FUERA_DE_ALCANCE', 'La actividad es de otra clase.');
    ELSIF a.estado = 'aprobada' OR NOT a.vigente OR a.version <> v_version THEN
        PERFORM app.fallo(409, 'REVISION_OBSOLETA', 'El borrador cambió; recarga la revisión.');
    END IF;
    v_errores := app._errores_e1(p->'contenido', NULL, NULL);
    IF cardinality(v_errores) > 0 THEN
        PERFORM app.fallo(422, 'CAMPO_INVALIDO', array_to_string(v_errores, ' '));
    END IF;
    UPDATE app.actividad SET estado = 'aprobada', aprobada_en = app.ahora(), version = version + 1,
        editada = (p->'contenido') <> a.contenido, contenido = p->'contenido',
        reanudacion_pendiente = (resume_url IS NOT NULL)
    WHERE actividad_id = a.actividad_id
    RETURNING * INTO a;
    PERFORM app.idem_guardar(v_clave, '/aprobar', 'clase:' || c.clase_id, v_cuerpo, 200, app._actividad_json(a));
    RETURN app._actividad_json(a);
END;
$$;

-- Marca durable entre la transacción de aprobación y la reanudación del Wait.
CREATE FUNCTION app.pendientes_reanudar(p jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('pendientes', coalesce(jsonb_agg(jsonb_build_object(
        'actividad_id', actividad_id, 'resume_url', resume_url) ORDER BY aprobada_en), '[]'))
    FROM app.actividad WHERE reanudacion_pendiente
$$;

CREATE FUNCTION app.marcar_reanudada(p jsonb) RETURNS jsonb
LANGUAGE sql AS $$
    UPDATE app.actividad SET reanudacion_pendiente = false WHERE actividad_id = app.p_uuid(p, 'actividad_id');
    SELECT '{"guardado":true}'::jsonb;
$$;

-- W5 ------------------------------------------------------------------------------------------------

CREATE FUNCTION app.abrir_cierre(p jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
    v_clave uuid := app.p_uuid(p, 'clave');
    v_clase uuid := app.p_uuid(p, 'clase_id');
    v_cuerpo jsonb := p - 'clave';
    pb app.practica;
    v_aprobada uuid;
    v_resp jsonb;
    v_status integer := 201;
    prev app.idempotencia;
BEGIN
    prev := app.idem_previo(v_clave, '/cierre', 'clase:' || v_clase, v_cuerpo);
    IF prev.clave IS NOT NULL THEN
        RETURN prev.respuesta;
    END IF;
    pb := app._practica(v_clase, 'B', true);  -- dos aperturas simultáneas se serializan aquí
    IF pb.estado = 'reservada' THEN
        SELECT actividad_id INTO v_aprobada FROM app.actividad WHERE clase_id = v_clase AND estado = 'aprobada';
        IF v_aprobada IS NULL THEN
            PERFORM app.fallo(409, 'REQUIERE_APROBACION', 'Aprueba una actividad antes de abrir el cierre.');
        END IF;
        UPDATE app.practica SET estado = 'abierta', abierta_en = app.ahora(), cierra_en = app.ahora() + interval '10 minutes',
            actividad_id = v_aprobada
        WHERE practica_id = pb.practica_id
        RETURNING * INTO pb;
    ELSE
        v_status := 200;  -- recupera el cierre ya abierto con su vencimiento original
    END IF;
    v_resp := jsonb_build_object('practica_id', pb.practica_id, 'codigo', pb.codigo, 'cierra_en', app.rfc3339(pb.cierra_en),
                                 '_http', v_status);
    PERFORM app.idem_guardar(v_clave, '/cierre', 'clase:' || v_clase, v_cuerpo, v_status, v_resp);
    RETURN v_resp;
END;
$$;

CREATE FUNCTION app.leer_proyeccion(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
    pb app.practica := app._practica(app.p_uuid(p, 'clase_id'), 'B');
BEGIN
    IF pb.estado = 'reservada' THEN
        PERFORM app.fallo(409, 'REQUIERE_APROBACION', 'El cierre aún no se abrió.');
    END IF;
    RETURN jsonb_build_object('codigo', pb.codigo, 'cierra_en', app.rfc3339(pb.cierra_en));
END;
$$;

-- Barrido de W5 cada minuto: la forma termina cuando vence la última extensión individual.
CREATE FUNCTION app.barrer_cierres(p jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
    v_n integer;
BEGIN
    UPDATE app.practica pr SET estado = 'cerrada', cerrada_en = app.ahora()
    WHERE pr.modo = 'cierre' AND pr.estado = 'abierta'
      AND app.ahora() > pr.abierta_en + CASE WHEN EXISTS (
            SELECT FROM app.adaptacion a WHERE a.clase_id = pr.clase_id AND a.mas_tiempo)
          THEN interval '15 minutes' ELSE interval '10 minutes' END;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    DELETE FROM app.sesion_token WHERE vence_en < app.ahora() - interval '1 day';
    RETURN jsonb_build_object('cerradas', v_n);
END;
$$;

-- Logs y salud (W6, SW-LLM) ---------------------------------------------------------------------------

CREATE FUNCTION app.log_llm(p jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO app.log_llm (clave, workflow, tarea, latencia_ms, intentos, codigo, ts)
    VALUES (CASE WHEN p ? 'clave' THEN app.p_uuid(p, 'clave') END, app.p_texto(p, 'workflow', 10), app.p_texto(p, 'tarea', 60),
            app.p_entero(p, 'latencia_ms', 0, 600000), app.p_entero(p, 'intentos', 0, 3), app.p_texto(p, 'codigo', 30),
            coalesce((p->>'ts')::timestamptz, app.ahora()))
    ON CONFLICT (clave) DO NOTHING;
    RETURN '{"guardado":true}';
EXCEPTION WHEN check_violation THEN
    PERFORM app.fallo(422, 'CAMPO_INVALIDO', 'Registro técnico fuera del contrato.');
END;
$$;

CREATE FUNCTION app.log_error(p jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO app.log_error (clave, workflow, tarea, latencia_ms, intentos, codigo, ts)
    VALUES (CASE WHEN p ? 'clave' THEN app.p_uuid(p, 'clave') END, app.p_texto(p, 'workflow', 10), app.p_texto(p, 'tarea', 60),
            coalesce((p->>'latencia_ms')::integer, 0), coalesce((p->>'intentos')::smallint, 0), app.p_texto(p, 'codigo', 30),
            coalesce((p->>'ts')::timestamptz, app.ahora()))
    ON CONFLICT (clave) DO NOTHING;  -- la reconciliación tras caída de PG no duplica
    RETURN '{"guardado":true}';
EXCEPTION WHEN check_violation THEN
    PERFORM app.fallo(422, 'CAMPO_INVALIDO', 'Registro técnico fuera del contrato.');
END;
$$;

CREATE FUNCTION app.registrar_salud(p jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF coalesce(p->>'semaforo', '') NOT IN ('verde', 'amarillo', 'rojo') THEN
        PERFORM app.fallo(422, 'CAMPO_INVALIDO', 'Semáforo inválido.');
    END IF;
    INSERT INTO app.salud (id, estado, actualizado_en)
    VALUES (true, jsonb_build_object('n8n', p->>'n8n', 'postgres', p->>'postgres', 'ollama', p->>'ollama',
                                     'semaforo', p->>'semaforo'), app.ahora())
    ON CONFLICT (id) DO UPDATE SET estado = EXCLUDED.estado, actualizado_en = EXCLUDED.actualizado_en;
    RETURN '{"guardado":true}';
END;
$$;
