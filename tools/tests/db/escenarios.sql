-- Pruebas de la BD de B (CONTRACTS §§4-8, SDD §8.3). Se ejecutan en una transacción que se revierte:
-- no dejan clases, intentos ni claves en la base. Salida: una fila por verificación; código != 0 si alguna falla.
\set ON_ERROR_STOP 1
\pset pager off
\set QUIET on
BEGIN;
SELECT set_config('app.ahora', '', true);
SELECT CASE WHEN NOT EXISTS (SELECT FROM app.config WHERE clave = 'sal') THEN app.fijar_sal(repeat('sal-de-prueba-', 4)) END;

CREATE TEMP TABLE resultado (n serial, prueba text, ok boolean, detalle text);

CREATE FUNCTION pg_temp.check(p_prueba text, p_obtenido jsonb, p_esperado jsonb) RETURNS void
LANGUAGE sql AS $$
    INSERT INTO resultado (prueba, ok, detalle)
    VALUES (p_prueba, p_obtenido IS NOT DISTINCT FROM p_esperado,
            CASE WHEN p_obtenido IS DISTINCT FROM p_esperado THEN format('obtenido %s · esperado %s', p_obtenido, p_esperado) END)
$$;

-- Devuelve 'SQLSTATE MENSAJE' de una operación que debe fallar (subtransacción: el fallo no aborta la prueba).
CREATE FUNCTION pg_temp.err(p_fn text, p jsonb) RETURNS text
LANGUAGE plpgsql AS $$
BEGIN
    EXECUTE format('SELECT app.%I($1)', p_fn) USING p;
    RETURN 'sin error';
EXCEPTION WHEN OTHERS THEN
    RETURN SQLSTATE || ' ' || SQLERRM;
END;
$$;

CREATE FUNCTION pg_temp.err_sql(p_sql text) RETURNS text
LANGUAGE plpgsql AS $$
BEGIN
    EXECUTE p_sql;
    RETURN 'sin error';
EXCEPTION WHEN OTHERS THEN
    RETURN SQLSTATE;
END;
$$;

-- Doble del motor para las pruebas SQL: coincidencia exacta + reglas CE con prioridad de razón específica.
-- (La calificación real la hace motor.js en n8n; aquí solo se necesitan los vectores del contrato.)
CREATE FUNCTION pg_temp.calificar(paso jsonb, resp text, razon text) RETURNS jsonb
LANGUAGE sql AS $$
    SELECT CASE WHEN (paso #> '{tolerancia,razones_validas}') ? razon AND resp = paso->>'respuesta_esperada'
        THEN '{"correcta":true,"ce_id":null}'::jsonb
        ELSE jsonb_build_object('correcta', false, 'ce_id', (
            SELECT r->>'ce_id' FROM jsonb_array_elements(paso #> '{tolerancia,reglas_ce}') r
            WHERE r->>'respuesta' = resp AND (r->>'razon_id' = razon OR r->>'razon_id' IS NULL)
            ORDER BY r->>'razon_id' IS NULL LIMIT 1)) END
$$;

CREATE FUNCTION pg_temp.nueva_clase(n integer DEFAULT 20) RETURNS jsonb
LANGUAGE sql AS $$
    SELECT app.crear_clase(jsonb_build_object('clave', gen_random_uuid(), 'grado', '8vo EGB', 'paralelo', 'B',
        'area', 'Matemática', 'destreza_codigo', 'M.3.1.39', 'minutos_refuerzo', 8, 'materiales', '["papel"]'::jsonb,
        'n_estudiantes', n, 'docente_codigo', 'DOC-02'))
$$;

CREATE FUNCTION pg_temp.entrar(p_codigo text, p_numero integer) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
    r jsonb := app.abrir_sesion(jsonb_build_object('clave', gen_random_uuid(), 'codigo', p_codigo,
        'numero_lista', p_numero, 'origen', 'clase'));
BEGIN
    RETURN app.resolver_sesion(jsonb_build_object('sesion', r->>'sesion'));
END;
$$;

CREATE FUNCTION pg_temp.cuerpo(s jsonb, p_accion text, p_resp text, p_razon text, p_clave uuid) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
    e jsonb := app.leer_estado(s);
    lp jsonb := app.leer_paso(s || jsonb_build_object('paso_id', e #>> '{actual,paso,paso_id}'));
    v jsonb := '{"correcta":null,"ce_id":null}';
BEGIN
    IF p_accion = 'responder' THEN
        v := pg_temp.calificar(lp->'paso', p_resp, p_razon);
    END IF;
    RETURN jsonb_build_object('clave', coalesce(p_clave, gen_random_uuid()), 'practica_id', s->'practica_id',
        'alias_hash', s->'alias_hash', 'paso_id', e #>> '{actual,paso,paso_id}', 'revision', (e->>'revision')::integer,
        'accion', p_accion, 'respuesta', p_resp, 'razon', p_razon, 'correcta', v->'correcta', 'ce_id', v->'ce_id',
        'origen', 'clase');
END;
$$;

CREATE FUNCTION pg_temp.hacer(s jsonb, p_accion text, p_resp text DEFAULT NULL, p_razon text DEFAULT NULL,
                              p_clave uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE sql AS $$
    SELECT app.registrar_intento(pg_temp.cuerpo(s, p_accion, p_resp, p_razon, p_clave))
$$;

CREATE FUNCTION pg_temp.bien(s jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
    e jsonb := app.leer_estado(s);
    lp jsonb := app.leer_paso(s || jsonb_build_object('paso_id', e #>> '{actual,paso,paso_id}'));
BEGIN
    RETURN pg_temp.hacer(s, 'responder', lp #>> '{paso,respuesta_esperada}', lp #>> '{paso,tolerancia,razones_validas,0}');
END;
$$;

-- Un ítem de 3 pasos: error opcional en el primer paso y luego los tres pasos correctos.
CREATE FUNCTION pg_temp.item(s jsonb, p_error text DEFAULT NULL, p_razon text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    IF p_error IS NOT NULL THEN
        PERFORM pg_temp.hacer(s, 'responder', p_error, p_razon);
    END IF;
    PERFORM pg_temp.bien(s); PERFORM pg_temp.bien(s); PERFORM pg_temp.bien(s);
END;
$$;

-- Distribución canónica de CONTRACTS §8 para base19 (todas las listas menos la 4).
CREATE FUNCTION pg_temp.base19(p_codigo text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    s jsonb;
BEGIN
    FOR l IN 1..20 LOOP
        CONTINUE WHEN l = 4;
        s := pg_temp.entrar(p_codigo, l);
        IF l BETWEEN 1 AND 11 THEN
            PERFORM pg_temp.item(s, '2/5', 'R-SUMA');
            PERFORM pg_temp.item(s, '2/6', 'R-SUMA');
        ELSE
            PERFORM pg_temp.item(s); PERFORM pg_temp.item(s);
        END IF;
        IF l BETWEEN 1 AND 13 THEN
            PERFORM pg_temp.item(s, '97', 'R-MULT');
        ELSE
            PERFORM pg_temp.item(s);
        END IF;
    END LOOP;
END;
$$;

CREATE FUNCTION pg_temp.contenido_e1() RETURNS jsonb
LANGUAGE sql AS $$
    SELECT '{"titulo":"Dos tiras del mismo largo","objetivo":"Reconocer partes del mismo tamaño.","materiales":["papel"],"pasos":["Doblen tiras iguales en medios y tercios.","Pinten una mitad y un tercio.","Comparen dos quintos con una mitad en la recta.","Marquen sextos y cuenten las partes pintadas."],"minutos":8,"pregunta_cierre":"¿Cómo representarían un cuarto más una mitad?"}'::jsonb
$$;

CREATE FUNCTION pg_temp.panel(c jsonb) RETURNS jsonb
LANGUAGE sql AS $$
    SELECT app.leer_panel(jsonb_build_object('clase_id', c->'clase_id'))
$$;

-- 1. base19 -> 10/19 (52,6 %); lista 4 sin patrón -> 10/20; cierre18 -> 22/54 -> 39/54 (+31,5 pp) ---------
DO $$
DECLARE
    c jsonb := pg_temp.nueva_clase();
    p jsonb;
    s jsonb;
    ctx jsonb;
    borrador jsonb;
    aprobada jsonb;
    cierre jsonb;
    cierre2 jsonb;
    clave_cierre uuid := gen_random_uuid();
BEGIN
    PERFORM pg_temp.check('crear_clase devuelve código del alfabeto', to_jsonb(c->>'codigo' ~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{5}$'), 'true');
    PERFORM pg_temp.check('panel vacío: datos insuficientes y nulos',
        jsonb_build_array(pg_temp.panel(c)->'datos_insuficientes', pg_temp.panel(c)->'porcentaje', pg_temp.panel(c)->'ce_id',
                          pg_temp.panel(c)#>'{comparacion,delta_pp}', pg_temp.panel(c)->'actividad'),
        '[true, null, null, null, null]');
    PERFORM pg_temp.check('W5 antes de aprobar -> 409 REQUIERE_APROBACION',
        to_jsonb(pg_temp.err('abrir_cierre', jsonb_build_object('clave', gen_random_uuid(), 'clase_id', c->'clase_id'))),
        '"CQ409 REQUIERE_APROBACION"');

    PERFORM pg_temp.base19(c->>'codigo');
    p := pg_temp.panel(c);
    PERFORM pg_temp.check('base19: 10/19 = 52,6 % con CE-FR-01 en el paso 1',
        jsonb_build_array(p->'practicaron', p->'con_patron', p->'porcentaje', p->'ce_id', p->'paso_frecuente', p->'datos_insuficientes'),
        '[19, 10, 52.6, "CE-FR-01", 1, false]');
    PERFORM pg_temp.check('base19: ayuda por alumno y por nivel', p->'ayuda',
        '{"sin_ayuda":7,"con_pistas":12,"con_solucion":0,"sin_resolver":0,"por_nivel":[32,0,0]}');

    s := pg_temp.entrar(c->>'codigo', 4);
    PERFORM pg_temp.item(s); PERFORM pg_temp.item(s); PERFORM pg_temp.item(s);
    p := pg_temp.panel(c);
    PERFORM pg_temp.check('vigésima A sin patrón: 10/20 = 50,0 %',
        jsonb_build_array(p->'practicaron', p->'con_patron', p->'porcentaje'), '[20, 10, 50.0]');

    ctx := app.contexto_refuerzo(jsonb_build_object('clase_id', c->'clase_id'));
    PERFORM pg_temp.check('contexto P1 agregado (igual al ejemplo del contrato)', ctx->'contexto',
        '{"area":"Matemática","destreza_codigo":"M.3.1.39","texto_destreza":"denominador común","ce_id":"CE-FR-01","descripcion_ce":"suma por componentes","ejemplo_error":"2/5","n_patron":10,"n_total":20,"paso":1,"minutos":8,"materiales":["papel"]}');
    PERFORM pg_temp.check('base del catálogo por CE', ctx #> '{base,cat_id}', '"CAT-TIRAS"');
    PERFORM pg_temp.check('contexto sin alias ni respuestas individuales',
        to_jsonb(ctx::text !~ '[0-9a-f]{64}' AND ctx::text !~ 'alias|numero_lista|EST-'), 'true');

    PERFORM pg_temp.check('borrador IA con minutos ajenos -> 422',
        to_jsonb(pg_temp.err('guardar_borrador', jsonb_build_object('clave', gen_random_uuid(), 'clase_id', c->'clase_id',
            'cat_id', 'CAT-TIRAS', 'ce_id', 'CE-FR-01', 'origen', 'ia', 'contenido', pg_temp.contenido_e1() || '{"minutos":12}'))),
        '"CQ422 CAMPO_INVALIDO"');
    borrador := app.guardar_borrador(jsonb_build_object('clave', gen_random_uuid(), 'clase_id', c->'clase_id',
        'cat_id', 'CAT-TIRAS', 'ce_id', 'CE-FR-01', 'origen', 'ia', 'contenido', pg_temp.contenido_e1()));
    PERFORM pg_temp.check('borrador IA v1 con fuente del catálogo',
        jsonb_build_array(borrador->'estado', borrador->'version', borrador->'fuente', borrador->'origen'),
        '["borrador", 1, "Guía IES de fracciones", "ia"]');
    aprobada := app.aprobar(jsonb_build_object('clave', gen_random_uuid(), 'clase_id', c->'clase_id',
        'actividad_id', borrador->'actividad_id', 'version', 1, 'contenido', pg_temp.contenido_e1()));
    PERFORM pg_temp.check('aprobación humana: aprobada, sin editar, versión 2',
        jsonb_build_array(aprobada->'estado', aprobada->'editada', aprobada->'version'), '["aprobada", false, 2]');
    PERFORM pg_temp.check('doble clic con versión vieja no aprueba otra versión -> 409',
        to_jsonb(pg_temp.err('aprobar', jsonb_build_object('clave', gen_random_uuid(), 'clase_id', c->'clase_id',
            'actividad_id', borrador->'actividad_id', 'version', 1, 'contenido', pg_temp.contenido_e1()))),
        '"CQ409 REVISION_OBSOLETA"');

    cierre := app.abrir_cierre(jsonb_build_object('clave', clave_cierre, 'clase_id', c->'clase_id'));
    cierre2 := app.abrir_cierre(jsonb_build_object('clave', gen_random_uuid(), 'clase_id', c->'clase_id'));
    PERFORM pg_temp.check('W5 abre B una vez (201) y otra clave recupera el mismo vencimiento (200)',
        jsonb_build_array(cierre->'_http', cierre2->'_http', cierre2->'cierra_en' = cierre->'cierra_en',
                          cierre2->'codigo' = cierre->'codigo'), '[201, 200, true, true]');
    PERFORM pg_temp.check('replay de la apertura devuelve el JSON original',
        app.abrir_cierre(jsonb_build_object('clave', clave_cierre, 'clase_id', c->'clase_id')), cierre);

    FOR l IN 1..18 LOOP
        s := pg_temp.entrar(cierre->>'codigo', l);
        PERFORM pg_temp.bien(s); PERFORM pg_temp.bien(s); PERFORM pg_temp.bien(s);   -- B1
        PERFORM pg_temp.bien(s); PERFORM pg_temp.bien(s); PERFORM pg_temp.bien(s);   -- B2
        PERFORM pg_temp.bien(s); PERFORM pg_temp.bien(s);                            -- B3 P1-P2
        IF l <= 15 THEN
            PERFORM pg_temp.hacer(s, 'responder', '2/7', 'R-SUMA');
        ELSE
            PERFORM pg_temp.bien(s);
        END IF;
    END LOOP;
    p := pg_temp.panel(c);
    PERFORM pg_temp.check('cierre18: 18 pares, 2 solo A, 22/54 -> 39/54, +31,5 pp', p->'comparacion',
        '{"pares":18,"solo_a":2,"solo_b":0,"parciales":0,"antes":22,"despues":39,"total_a":54,"total_b":54,"delta_pp":31.5}');
    PERFORM pg_temp.check('panel muestra la actividad aprobada', p #> '{actividad,estado}', '"aprobada"');
    PERFORM pg_temp.check('regenerar tras aprobar -> 409',
        to_jsonb(pg_temp.err('guardar_borrador', jsonb_build_object('clave', gen_random_uuid(), 'clase_id', c->'clase_id',
            'cat_id', 'CAT-TIRAS', 'ce_id', 'CE-FR-01', 'origen', 'plantilla', 'contenido', pg_temp.contenido_e1()))),
        '"CQ409 ACCION_NO_PERMITIDA"');

    s := pg_temp.entrar(cierre->>'codigo', 19);
    PERFORM pg_temp.check('B rechaza ayudas -> 409',
        to_jsonb(pg_temp.err('registrar_intento', pg_temp.cuerpo(s, 'otra_pista', NULL, NULL, NULL))), '"CQ409 ACCION_NO_PERMITIDA"');
    PERFORM pg_temp.check('B oculta veredicto y pista', (pg_temp.bien(s) - 'estado'),
        '{"correcta":null,"ce_id":null,"pista":null,"solucion":null}');
    PERFORM pg_temp.check('B parcial queda fuera de los pares', pg_temp.panel(c) #> '{comparacion,parciales}', '1');
    PERFORM set_config('app.ahora', app.rfc3339(clock_timestamp() + interval '11 minutes'), true);
    PERFORM pg_temp.check('respuesta después del vencimiento individual -> 410',
        to_jsonb(pg_temp.err('registrar_intento', pg_temp.cuerpo(s, 'responder', '6', 'R-MULT', NULL))), '"CQ410 PRACTICA_CERRADA"');
    PERFORM app.barrer_cierres('{}');
    PERFORM pg_temp.check('barrido de W5 cierra la forma vencida',
        (SELECT to_jsonb(estado) FROM app.practica WHERE clase_id = (c->>'clase_id')::uuid AND forma = 'B'), '"cerrada"');
    PERFORM set_config('app.ahora', '', true);
END;
$$;

-- 2. Variantes de la vigésima A en clases independientes ------------------------------------------------
DO $$
DECLARE
    c jsonb;
    s jsonb;
    r jsonb;
BEGIN
    c := pg_temp.nueva_clase();
    PERFORM pg_temp.base19(c->>'codigo');
    s := pg_temp.entrar(c->>'codigo', 4);
    r := pg_temp.hacer(s, 'responder', '2/5', 'R-SUMA');
    PERFORM pg_temp.check('jurado: 2/5 -> CE-FR-01, pista 1 del paso 1, sin solución (contrato §8)',
        jsonb_build_array(r->'correcta', r->'ce_id', r #> '{pista,nivel}', r #> '{pista,texto}', r->'solucion', r #> '{estado,revision}'),
        '[false, "CE-FR-01", 1, "Para sumar, ¿cómo deben ser las partes?", null, 1]');
    PERFORM pg_temp.bien(s); PERFORM pg_temp.bien(s); PERFORM pg_temp.bien(s);
    PERFORM pg_temp.item(s, '2/6', 'R-SUMA');
    PERFORM pg_temp.item(s);
    PERFORM pg_temp.check('variante del jurado: 11/20 = 55,0 %',
        jsonb_build_array(pg_temp.panel(c)->'con_patron', pg_temp.panel(c)->'porcentaje'), '[11, 55.0]');

    c := pg_temp.nueva_clase();
    PERFORM pg_temp.base19(c->>'codigo');
    s := pg_temp.entrar(c->>'codigo', 4);
    PERFORM pg_temp.item(s, '2/6', 'R-MULT');   -- A1 2/6 = CE-FR-03
    PERFORM pg_temp.item(s, '2/6', 'R-SUMA');   -- A2 2/6 = CE-FR-01
    PERFORM pg_temp.item(s);
    PERFORM pg_temp.check('A1 2/6 (FR-03) + A2 2/6 (FR-01) no forman patrón: 10/20',
        pg_temp.panel(c)->'con_patron', '10');

    c := pg_temp.nueva_clase();
    PERFORM pg_temp.base19(c->>'codigo');
    s := pg_temp.entrar(c->>'codigo', 4);
    PERFORM pg_temp.hacer(s, 'responder', '2/5', 'R-SUMA');
    PERFORM pg_temp.hacer(s, 'responder', '2/5', 'R-SUMA');   -- repetir A1 no suma al numerador
    PERFORM pg_temp.item(s); PERFORM pg_temp.item(s); PERFORM pg_temp.item(s);
    PERFORM pg_temp.check('repetir el error en A1 no aumenta el numerador: 10/20', pg_temp.panel(c)->'con_patron', '10');
END;
$$;

-- 3. Pistas a 8 s con reloj de servidor, solución bajo petición y gemelo sin ayuda --------------------------
DO $$
DECLARE
    c jsonb := pg_temp.nueva_clase();
    s jsonb := pg_temp.entrar(c->>'codigo', 1);
    t0 timestamptz := clock_timestamp();
    r jsonb;
BEGIN
    PERFORM set_config('app.ahora', app.rfc3339(t0), true);
    r := pg_temp.hacer(s, 'responder', '2/5', 'R-SUMA');
    PERFORM pg_temp.check('primer error: pista 1', r #> '{pista,nivel}', '1');
    PERFORM pg_temp.check('botón antes de 8 s -> 409 PISTA_TEMPRANA',
        to_jsonb(pg_temp.err('registrar_intento', pg_temp.cuerpo(s, 'otra_pista', NULL, NULL, NULL))), '"CQ409 PISTA_TEMPRANA"');
    r := pg_temp.hacer(s, 'responder', '5', 'R-MULT');
    PERFORM pg_temp.check('error antes de 8 s conserva la pista actual', r #> '{pista,nivel}', '1');
    PERFORM set_config('app.ahora', app.rfc3339(t0 + interval '8 seconds'), true);
    r := pg_temp.hacer(s, 'otra_pista');
    PERFORM pg_temp.check('a los 8 s el botón da la pista 2', r #> '{pista,nivel}', '2');
    PERFORM set_config('app.ahora', app.rfc3339(t0 + interval '16 seconds'), true);
    r := pg_temp.hacer(s, 'responder', '5', 'R-MULT');
    PERFORM pg_temp.check('error tras 8 s avanza a la pista 3 y anuncia la solución',
        jsonb_build_array(r #> '{pista,nivel}', r->'solucion', r #> '{estado,solucion_disponible_desde}' IS NOT NULL), '[3, null, true]');
    PERFORM pg_temp.check('ver solución antes de 8 s -> 409 PISTA_TEMPRANA',
        to_jsonb(pg_temp.err('registrar_intento', pg_temp.cuerpo(s, 'ver_solucion', NULL, NULL, NULL))), '"CQ409 PISTA_TEMPRANA"');
    PERFORM set_config('app.ahora', app.rfc3339(t0 + interval '24 seconds'), true);
    PERFORM pg_temp.check('no hay cuarta pista -> 409',
        to_jsonb(pg_temp.err('registrar_intento', pg_temp.cuerpo(s, 'otra_pista', NULL, NULL, NULL))), '"CQ409 ACCION_NO_PERMITIDA"');
    r := pg_temp.hacer(s, 'ver_solucion');
    PERFORM pg_temp.check('solución solo bajo petición, seguida de gemelo sin pista',
        jsonb_build_array(r->'solucion', r #> '{estado,fase}', r #> '{estado,actual,item_id}', r->'pista'),
        '["El denominador común es 6.", "gemelo", "A1-G", null]');
    PERFORM pg_temp.check('gemelo rechaza ayudas -> 409',
        to_jsonb(pg_temp.err('registrar_intento', pg_temp.cuerpo(s, 'otra_pista', NULL, NULL, NULL))), '"CQ409 ACCION_NO_PERMITIDA"');
    r := pg_temp.bien(s);
    PERFORM pg_temp.check('resolver el gemelo retoma el paso siguiente del original',
        jsonb_build_array(r #> '{estado,fase}', r #> '{estado,actual,paso,paso_id}'), '["paso", "A1-P2"]');
    PERFORM pg_temp.bien(s); PERFORM pg_temp.bien(s);
    PERFORM pg_temp.hacer(s, 'finalizar_sin_resolver');
    PERFORM pg_temp.item(s);
    PERFORM pg_temp.check('ítem con solución y abandono registrados aparte; peor nivel = sin_resolver',
        jsonb_build_array((SELECT jsonb_agg(jsonb_build_array(item_id, con_solucion, sin_resolver) ORDER BY item_id)
                           FROM app.avance_item WHERE practica_id = (s->>'practica_id')::uuid),
                          pg_temp.panel(c) #> '{ayuda,sin_resolver}'),
        '[[["A1", true, false], ["A2", false, true], ["A3", false, false]], 1]');
    PERFORM set_config('app.ahora', '', true);
END;
$$;

-- 4. Idempotencia y revisión ------------------------------------------------------------------------------
DO $$
DECLARE
    c jsonb := pg_temp.nueva_clase();
    s jsonb := pg_temp.entrar(c->>'codigo', 2);
    k uuid := gen_random_uuid();
    cuerpo jsonb := pg_temp.cuerpo(s, 'responder', '2/5', 'R-SUMA', k);
    r1 jsonb;
BEGIN
    r1 := app.registrar_intento(cuerpo);
    PERFORM pg_temp.check('reenvío tras COMMIT devuelve el JSON original', app.registrar_intento(cuerpo), r1);
    PERFORM pg_temp.check('reenvío no duplica la fila', (SELECT to_jsonb(count(*)) FROM app.intento WHERE clave = k), '1');
    PERFORM pg_temp.bien(s);   -- el paso avanza
    PERFORM pg_temp.check('replay aun con el paso ya avanzado', app.registrar_intento(cuerpo), r1);
    PERFORM pg_temp.check('leer_paso detecta el replay antes de exigir el paso vigente',
        app.leer_paso(s || jsonb_build_object('paso_id', 'A1-P1', 'clave', k)) -> 'respuesta', r1);
    PERFORM pg_temp.check('misma clave con otro cuerpo -> 409 CLAVE_REUTILIZADA',
        to_jsonb(pg_temp.err('registrar_intento', cuerpo || '{"respuesta":"2/6"}')), '"CQ409 CLAVE_REUTILIZADA"');
    PERFORM pg_temp.check('revisión obsoleta con clave nueva -> 409 REVISION_OBSOLETA',
        to_jsonb(pg_temp.err('registrar_intento', cuerpo || jsonb_build_object('clave', gen_random_uuid()))), '"CQ409 REVISION_OBSOLETA"');
    PERFORM pg_temp.check('razón fuera de las opciones -> 422',
        to_jsonb(pg_temp.err('registrar_intento', pg_temp.cuerpo(s, 'responder', '3/6,2/6', 'R-INVENTADA', NULL))), '"CQ422 CAMPO_INVALIDO"');
    PERFORM pg_temp.check('reingreso recupera el mismo estado',
        to_jsonb((pg_temp.entrar(c->>'codigo', 2) = s) AND (app.leer_estado(s) #>> '{actual,paso,paso_id}' = 'A1-P2')), 'true');
END;
$$;

-- 5. Adaptaciones, pocos, papel, autorización --------------------------------------------------------------
DO $$
DECLARE
    c jsonb := pg_temp.nueva_clase();
    c2 jsonb := pg_temp.nueva_clase();
    s jsonb;
    hoja jsonb;
    k uuid := gen_random_uuid();
BEGIN
    PERFORM app.adaptar(jsonb_build_object('clave', gen_random_uuid(), 'clase_id', c->'clase_id', 'numero_lista', 7,
        'menos_items', true, 'mas_tiempo', true, 'voz', true, 'letra_grande', false, 'alto_contraste', false));
    s := pg_temp.entrar(c->>'codigo', 7);
    PERFORM pg_temp.check('adaptado: dos ítems de la misma destreza y audio activo',
        jsonb_build_array(app.leer_estado(s)->'items_asignados', app.leer_estado(s) #> '{adaptaciones,voz}'), '[2, true]');
    PERFORM pg_temp.check('adaptación tras iniciar A -> 409 (asignación congelada)',
        to_jsonb(pg_temp.err('adaptar', jsonb_build_object('clave', gen_random_uuid(), 'clase_id', c->'clase_id', 'numero_lista', 7,
            'menos_items', false, 'mas_tiempo', false, 'voz', false, 'letra_grande', false, 'alto_contraste', false))),
        '"CQ409 ACCION_NO_PERMITIDA"');
    PERFORM pg_temp.item(s, '2/5', 'R-SUMA'); PERFORM pg_temp.item(s, '2/6', 'R-SUMA');
    PERFORM pg_temp.check('adaptado: patrón 2 de 2 y forma terminada',
        jsonb_build_array(app.leer_estado(s)->'fase', pg_temp.panel(c)->'con_patron', pg_temp.panel(c)->'adaptaciones_activas'),
        '["fin", 1, 1]');

    FOR l IN 1..8 LOOP
        s := pg_temp.entrar(c->>'codigo', l + 10);
        PERFORM pg_temp.item(s); PERFORM pg_temp.item(s); PERFORM pg_temp.item(s);
    END LOOP;
    PERFORM pg_temp.check('pocos: N=9 muestra datos insuficientes',
        jsonb_build_array(pg_temp.panel(c)->'practicaron', pg_temp.panel(c)->'datos_insuficientes', pg_temp.panel(c)->'porcentaje'),
        '[9, true, null]');
    PERFORM pg_temp.check('proponer refuerzo con N<10 -> 409 DATOS_INSUFICIENTES',
        to_jsonb(pg_temp.err('contexto_refuerzo', jsonb_build_object('clase_id', c->'clase_id'))), '"CQ409 DATOS_INSUFICIENTES"');

    hoja := jsonb_build_object('clave', k, 'clase_id', c->'clase_id', 'codigo', c->'codigo', 'numero_lista', 20, 'filas', (
        SELECT jsonb_agg(jsonb_build_object('paso_id', paso_id, 'respuesta', respuesta_esperada,
            'razon', tolerancia #>> '{razones_validas,0}', 'correcta', true, 'ce_id', NULL) ORDER BY paso_id)
        FROM app.paso WHERE item_id IN ('A1', 'A2', 'A3') AND banco_digest = (SELECT digest FROM app.banco_version WHERE vigente)));
    PERFORM pg_temp.check('hoja incompleta -> 422 y rollback completo',
        jsonb_build_array(pg_temp.err('capturar_hoja', hoja || jsonb_build_object('filas', (hoja->'filas') - 0)),
            (SELECT count(*) FROM app.intento i JOIN app.practica pr USING (practica_id)
             WHERE i.origen = 'papel' AND pr.clase_id = (c->>'clase_id')::uuid)),
        '["CQ422 CAMPO_INVALIDO", 0]');
    PERFORM pg_temp.check('captura transaccional de 9 pasos con origen papel', app.capturar_hoja(hoja), '{"guardados":9,"origen":"papel"}');
    PERFORM pg_temp.check('segunda hoja de la misma asignación -> 409',
        to_jsonb(pg_temp.err('capturar_hoja', hoja || jsonb_build_object('clave', gen_random_uuid()))), '"CQ409 ACCION_NO_PERMITIDA"');
    PERFORM pg_temp.check('captura con práctica de otra clase -> 403',
        to_jsonb(pg_temp.err('capturar_hoja', hoja || jsonb_build_object('clave', gen_random_uuid(), 'clase_id', c2->'clase_id'))),
        '"CQ403 FUERA_DE_ALCANCE"');

    PERFORM pg_temp.check('token docente autoriza solo su clase',
        jsonb_build_array(app.autorizar_docente(jsonb_build_object('token', c->'token', 'clase_id', c->'clase_id'))->'clase_id' = c->'clase_id',
            pg_temp.err('autorizar_docente', jsonb_build_object('token', c->'token', 'clase_id', c2->'clase_id')),
            pg_temp.err('autorizar_docente', jsonb_build_object('token', repeat('0', 64)))),
        '[true, "CQ403 FUERA_DE_ALCANCE", "CQ401 SIN_ACCESO"]');
    PERFORM pg_temp.check('replay de crear_clase devuelve los mismos IDs y token',
        (SELECT app.crear_clase(i.cuerpo || jsonb_build_object('clave', i.clave)) FROM (
            SELECT clave, '{"grado":"8vo EGB","paralelo":"B","area":"Matemática","destreza_codigo":"M.3.1.39","minutos_refuerzo":8,"materiales":["papel"],"n_estudiantes":20,"docente_codigo":"DOC-02"}'::jsonb AS cuerpo
            FROM app.idempotencia WHERE ruta = '/clases' AND respuesta->>'clase_id' = c->>'clase_id') i), c);
END;
$$;

-- 6. Restricciones del esquema --------------------------------------------------------------------------
DO $$
DECLARE
    c jsonb := pg_temp.nueva_clase();
    c2 jsonb := pg_temp.nueva_clase();
    s2 jsonb := pg_temp.entrar(c2->>'codigo', 1);
    v_digest text := (SELECT digest FROM app.banco_version WHERE vigente);
    b jsonb := (SELECT banco FROM app.banco_version WHERE vigente);
BEGIN
    PERFORM pg_temp.check('FK: intento con alumno de otra clase -> 23503',
        to_jsonb(pg_temp.err_sql(format($q$INSERT INTO app.intento (practica_id, alias_hash, banco_digest, item_id, paso_id, forma,
            accion, respuesta, razon, correcta, origen, revision, clave) VALUES (%L, %L, %L, 'A1', 'A1-P1', 'A', 'responder', '6',
            'R-MULT', true, 'clase', 0, gen_random_uuid())$q$, c->>'practica_id', s2->>'alias_hash', v_digest))), '"23503"');
    PERFORM pg_temp.check('FK: paso de otro ítem -> 23503',
        to_jsonb(pg_temp.err_sql(format($q$INSERT INTO app.intento (practica_id, alias_hash, banco_digest, item_id, paso_id, forma,
            accion, respuesta, razon, correcta, origen, revision, clave) VALUES (%L, %L, %L, 'A2', 'A1-P1', 'A', 'responder', '6',
            'R-MULT', true, 'clase', 0, gen_random_uuid())$q$, s2->>'practica_id', s2->>'alias_hash', v_digest))), '"23503"');
    PERFORM pg_temp.check('UNIQUE: segunda forma B en la misma clase -> 23505',
        to_jsonb(pg_temp.err_sql(format($q$INSERT INTO app.practica (clase_id, banco_digest, forma, modo, codigo, estado)
            VALUES (%L, %L, 'B', 'cierre', 'ZZZZ9', 'reservada')$q$, c->>'clase_id', v_digest))), '"23505"');
    PERFORM pg_temp.check('CHECK: B abierta sin actividad aprobada -> 23514',
        to_jsonb(pg_temp.err_sql(format($q$UPDATE app.practica SET estado = 'abierta', abierta_en = now()
            WHERE clase_id = %L AND forma = 'B'$q$, c->>'clase_id'))), '"23514"');
    PERFORM pg_temp.check('CHECK: nivel de pista 4 -> 23514',
        to_jsonb(pg_temp.err_sql($q$UPDATE app.pista SET nivel = 4 WHERE pista_id = 'A1-P1-H1'$q$)), '"23514"');
    PERFORM pg_temp.check('banco: pistas no aprobadas se rechazan',
        to_jsonb(pg_temp.err_sql(format('SELECT app._validar_banco(%L::jsonb)',
            jsonb_set(b, '{pistas}', (SELECT jsonb_agg(h || '{"aprobada":false}') FROM jsonb_array_elements(b->'pistas') h))))), '"22023"');
    PERFORM pg_temp.check('banco: paso sin solución se rechaza',
        to_jsonb(pg_temp.err_sql(format('SELECT app._validar_banco(%L::jsonb)', b #- '{pasos,0,solucion}'))), '"22023"');
    PERFORM pg_temp.check('banco: orden decimal se rechaza con error controlado',
        to_jsonb(pg_temp.err_sql(format('SELECT app._validar_banco(%L::jsonb)', jsonb_set(b, '{items,0,orden}', '1.5')))), '"22023"');
    PERFORM pg_temp.check('banco: catálogo sin fuente se rechaza',
        to_jsonb(pg_temp.err_sql(format('SELECT app._validar_banco(%L::jsonb)', b #- '{catalogo,0,fuente}'))), '"22023"');
    PERFORM app.log_error('{"clave":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","workflow":"W6","tarea":"sonda","codigo":"PG_ERROR"}');
    PERFORM app.log_error('{"clave":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","workflow":"W6","tarea":"sonda","codigo":"PG_ERROR"}');
    PERFORM pg_temp.check('log_error: la reconciliación tras caída de PG no duplica',
        (SELECT to_jsonb(count(*)) FROM app.log_error WHERE clave = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), '1');
    PERFORM pg_temp.check('log_error rechaza códigos fuera del contrato (p. ej. un código de estudiante)',
        to_jsonb(pg_temp.err('log_error', '{"workflow":"W6","tarea":"sonda","codigo":"EST-024"}')), '"CQ422 CAMPO_INVALIDO"');
    PERFORM pg_temp.check('ninguna tabla operativa tiene columnas de nombre o número de lista',
        (SELECT to_jsonb(count(*)) FROM information_schema.columns
         WHERE table_schema = 'app' AND column_name ~ '^(nombre_estudiante|nombre|numero_lista|codigo_estudiante)$'
           AND table_name IN ('intento', 'sesion_alumno', 'adaptacion', 'log_llm', 'log_error', 'avance_item')), '0');
END;
$$;

\echo
SELECT n, CASE WHEN ok THEN 'OK   ' ELSE 'FALLA' END AS estado, prueba, coalesce(detalle, '') AS detalle FROM resultado ORDER BY n;
SELECT format('%s de %s verificaciones correctas', count(*) FILTER (WHERE ok), count(*)) AS resumen FROM resultado;
DO $$ BEGIN
    IF EXISTS (SELECT FROM resultado WHERE NOT ok) THEN
        RAISE EXCEPTION 'Hay verificaciones fallidas';
    END IF;
END $$;
ROLLBACK;
