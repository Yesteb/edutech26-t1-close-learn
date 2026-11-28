-- 005 · Fachada única para n8n: SELECT app.api_web($1::jsonb) AS resultado
-- Entrada: {op, rol, credencial, p}. Salida: {ok, status, cuerpo}; nunca lanza por errores de dominio.
-- La autorización (token docente con alcance de clase o sesión de alumno) y la operación ocurren en la
-- misma transacción; un fallo revierte ambas. Solo un fallo de conexión llega a n8n como error del nodo.

-- Pasos privados de la hoja asignada a una lista, para recalificar la captura en papel con el motor.
CREATE FUNCTION app.leer_pasos_hoja(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
    c app.clase := app._clase(app.p_uuid(p, 'clase_id'));
    pr app.practica;
    v_alias text;
    v_items text[];
BEGIN
    SELECT * INTO pr FROM app.practica WHERE codigo = upper(app.p_texto(p, 'codigo', 5));
    IF NOT FOUND THEN
        PERFORM app.fallo(404, 'NO_EXISTE', 'La práctica no existe.');
    ELSIF pr.clase_id <> c.clase_id THEN
        PERFORM app.fallo(403, 'FUERA_DE_ALCANCE', 'La práctica es de otra clase.');
    END IF;
    v_alias := app._alias_de(p, c);
    SELECT items INTO v_items FROM app.sesion_alumno WHERE practica_id = pr.practica_id AND alias_hash = v_alias;
    v_items := coalesce(v_items, app._items_asignados(pr, v_alias));
    RETURN jsonb_build_object('practica_id', pr.practica_id, 'forma', pr.forma, 'pasos', (
        SELECT jsonb_agg(jsonb_build_object('paso_id', ps.paso_id, 'item_id', ps.item_id, 'orden', ps.orden,
            'enunciado', ps.enunciado, 'respuesta_esperada', ps.respuesta_esperada, 'tolerancia', ps.tolerancia,
            'es_final', ps.es_final, 'razones', ps.razones, 'opciones', ps.opciones) ORDER BY ps.item_id, ps.orden)
        FROM app.paso ps WHERE ps.banco_digest = pr.banco_digest AND ps.item_id = ANY (v_items)));
END;
$$;

CREATE FUNCTION app._api_error(p_status integer, p_codigo text, p_mensaje text, p_reintentable boolean) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
    SELECT jsonb_build_object('ok', false, 'status', p_status, 'cuerpo', jsonb_build_object('error',
        jsonb_build_object('codigo', p_codigo, 'mensaje', p_mensaje, 'reintentable', p_reintentable)))
$$;

-- Lista fija de operaciones por rol. 'instalacion' = Basic Auth ya verificada por el webhook;
-- 'sistema' = disparadores internos (Schedule, Error Trigger, subflujos), nunca una petición HTTP.
CREATE FUNCTION app._api_permitida(p_rol text, p_op text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE p_rol
        WHEN 'publico' THEN p_op IN ('leer_codigo', 'abrir_sesion')
        WHEN 'instalacion' THEN p_op IN ('crear_clase')
        WHEN 'alumno' THEN p_op IN ('leer_estado', 'leer_paso', 'registrar_intento')
        WHEN 'docente' THEN p_op IN ('adaptar', 'leer_papel', 'leer_pasos_hoja', 'capturar_hoja', 'leer_panel', 'leer_intentos',
            'contexto_refuerzo', 'guardar_borrador', 'registrar_espera', 'leer_actividad', 'aprobar', 'abrir_cierre',
            'leer_proyeccion')
        WHEN 'sistema' THEN p_op IN ('barrer_cierres', 'log_llm', 'log_error', 'registrar_salud', 'pendientes_reanudar',
            'marcar_reanudada')
        ELSE false END
$$;

CREATE FUNCTION app.api_web(e jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
    v_op text := e->>'op';
    v_rol text := e->>'rol';
    v_cred text := e->>'credencial';
    p jsonb := e->'p';
    v jsonb;
    a jsonb;
    v_state text;
    v_msg text;
    v_detail text;
    v_status integer;
BEGIN
    IF jsonb_typeof(e) IS DISTINCT FROM 'object' OR jsonb_typeof(p) IS DISTINCT FROM 'object' THEN
        RETURN app._api_error(400, 'JSON_INVALIDO', 'El cuerpo debe ser un objeto JSON.', false);
    END IF;
    IF NOT coalesce(app._api_permitida(v_rol, v_op), false) THEN
        RETURN app._api_error(403, 'FUERA_DE_ALCANCE', 'Operación no permitida.', false);
    END IF;
    BEGIN
        IF v_rol = 'docente' THEN
            a := app.autorizar_docente(jsonb_build_object('token', v_cred)
                || jsonb_strip_nulls(jsonb_build_object('clase_id', p->'clase_id', 'actividad_id', p->'actividad_id')));
            p := p || jsonb_build_object('clase_id', a->'clase_id');
        ELSIF v_rol = 'alumno' THEN
            a := app.resolver_sesion(jsonb_build_object('sesion', v_cred));
            -- La sesión decide práctica, alias y origen; el cliente no puede suplantarlos.
            p := p || jsonb_build_object('practica_id', a->'practica_id', 'alias_hash', a->'alias_hash', 'origen', a->'origen');
        END IF;
        EXECUTE format('SELECT app.%I($1)', v_op) INTO v USING p;
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT, v_detail = PG_EXCEPTION_DETAIL;
        IF v_state LIKE 'CQ%' THEN
            v_status := substr(v_state, 3)::integer;
            RETURN app._api_error(v_status, v_msg, coalesce(v_detail, v_msg), v_status IN (503, 504));
        ELSIF v_state = '57014' THEN
            RETURN app._api_error(504, 'PLAZO_AGOTADO', 'La base no respondió a tiempo.', true);
        ELSIF v_state IN ('55P03', '40001', '40P01', '53300') OR v_state LIKE '08%' THEN
            RETURN app._api_error(503, 'PG_ERROR', 'La base está ocupada; reintenta.', true);
        ELSIF v_state LIKE '22%' THEN
            RETURN app._api_error(422, 'CAMPO_INVALIDO', 'Un campo tiene un formato inválido.', false);
        END IF;
        RAISE WARNING 'app.api_web % falló con SQLSTATE %', v_op, v_state;  -- sin parámetros: pueden traer datos
        RETURN app._api_error(503, 'PG_ERROR', 'Error interno de la base.', false);
    END;
    v_status := CASE v_op WHEN 'crear_clase' THEN 201 WHEN 'guardar_borrador' THEN 201
                          WHEN 'abrir_cierre' THEN coalesce((v->>'_http')::integer, 201) ELSE 200 END;
    RETURN jsonb_build_object('ok', true, 'status', v_status, 'cuerpo', v - '_http');
END;
$$;

-- Cuerpo canónico de /intento para idempotencia: el mensaje original del alumno, sin veredicto derivado.
CREATE FUNCTION app._cuerpo_intento(p jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    v_accion text := app.p_texto(p, 'accion', 30);
BEGIN
    RETURN jsonb_build_object('paso_id', app.p_texto(p, 'paso_id', 40), 'revision', app.p_entero(p, 'revision', 0, 100000000),
        'accion', v_accion,
        'respuesta', CASE WHEN v_accion = 'responder' THEN app.p_texto(p, 'respuesta', 200) END,
        'razon', CASE WHEN v_accion = 'responder' THEN app.p_texto(p, 'razon', 40) END);
END;
$$;

-- leer_paso solo atajo un replay si el cuerpo coincide; con otro cuerpo responde 409 CLAVE_REUTILIZADA
-- (antes devolvía la respuesta guardada sin comparar, detectado por la prueba E2E por webhooks).
CREATE OR REPLACE FUNCTION app.leer_paso(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
    v_practica uuid := app.p_uuid(p, 'practica_id');
    v_alias text := app.p_alias(p);
    s app.sesion_alumno;
    ps app.paso;
    prev app.idempotencia;
BEGIN
    IF p ? 'clave' THEN
        SELECT * INTO prev FROM app.idempotencia WHERE clave = app.p_uuid(p, 'clave');
        IF FOUND THEN
            IF prev.ruta <> '/intento' OR prev.actor <> v_alias OR (p ? 'accion' AND
                prev.cuerpo_sha256 <> app.sha256_hex(app._cuerpo_intento(p)::text)) THEN
                PERFORM app.fallo(409, 'CLAVE_REUTILIZADA', 'La clave ya se usó con otra petición.');
            END IF;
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
