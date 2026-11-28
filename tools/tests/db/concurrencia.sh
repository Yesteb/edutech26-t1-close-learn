#!/bin/sh
# Dos conexiones PostgreSQL concurrentes sobre la misma revisión (PLAN_ESTEBAN B3 y "Preguntas de revisión").
# 1) Claves distintas, misma revisión: una sola transición; la otra recibe 409 REVISION_OBSOLETA.
# 2) Misma clave en paralelo (doble clic / reintento tras ACK perdido): mismo JSON y una sola fila.
# Crea una clase propia y la elimina al terminar. Usa DATABASE_URL o las variables PG* de libpq.
set -eu
q() { PGCONNECT_TIMEOUT=5 psql ${DATABASE_URL:+"$DATABASE_URL"} -XqAt -v ON_ERROR_STOP=1 "$@"; }
dir=$(mktemp -d)
clase=''
limpiar() {
    if [ -n "$clase" ]; then
        q -c "DELETE FROM app.idempotencia WHERE clave IN ('$kc','$ks','$k1','$k2','$k3');
              DELETE FROM app.clase WHERE clase_id = '$clase';" >/dev/null 2>&1 || true
    fi
    rm -rf "$dir"
}
trap limpiar EXIT

kc=$(q -c 'SELECT gen_random_uuid()'); ks=$(q -c 'SELECT gen_random_uuid()')
k1=$(q -c 'SELECT gen_random_uuid()'); k2=$(q -c 'SELECT gen_random_uuid()'); k3=$(q -c 'SELECT gen_random_uuid()')
clase=$(q -c "SELECT app.crear_clase('{\"clave\":\"$kc\",\"grado\":\"8vo EGB\",\"paralelo\":\"Z\",\"area\":\"Matemática\",\"destreza_codigo\":\"M.3.1.39\",\"minutos_refuerzo\":8,\"materiales\":[\"papel\"],\"n_estudiantes\":20,\"docente_codigo\":\"DOC-02\"}')->>'clase_id'")
codigo=$(q -c "SELECT codigo FROM app.practica WHERE clase_id = '$clase' AND forma = 'A'")
sesion=$(q -c "SELECT app.abrir_sesion('{\"clave\":\"$ks\",\"codigo\":\"$codigo\",\"numero_lista\":1,\"origen\":\"clase\"}')->>'sesion'")
actor=$(q -c "SELECT app.resolver_sesion('{\"sesion\":\"$sesion\"}')::text")

cuerpo() {  # $1 clave, $2 revisión, $3 paso
    printf '%s' "$actor" | sed "s/}\$/,\"clave\":\"$1\",\"revision\":$2,\"paso_id\":\"$3\",\"accion\":\"responder\",\"respuesta\":\"2\/5\",\"razon\":\"R-SUMA\",\"correcta\":false,\"ce_id\":\"CE-FR-01\"}/"
}
concurrente() {  # $1 archivo, $2 cuerpo, $3 retardo antes, $4 espera dentro de la transacción
    ( sleep "$3"; q -c "BEGIN" -c "SELECT app.registrar_intento('$2'::jsonb)" -c "SELECT pg_sleep($4)" -c "COMMIT" >"$dir/$1" 2>&1 || true ) &
}

concurrente uno "$(cuerpo "$k1" 0 A1-P1)" 0 1
concurrente dos "$(cuerpo "$k2" 0 A1-P1)" 0.3 0
wait
concurrente tres "$(cuerpo "$k3" 1 A1-P1)" 0 1
concurrente cuatro "$(cuerpo "$k3" 1 A1-P1)" 0.3 0
wait

fallos=0
comprobar() { if [ "$2" = "$3" ]; then echo "OK    $1"; else echo "FALLA $1 · obtenido: $2 · esperado: $3"; fallos=$((fallos + 1)); fi; }
comprobar 'primera conexión confirma la transición' "$(grep -c '"revision": 1' "$dir/uno")" 1
comprobar 'segunda conexión, otra clave, misma revisión -> 409 REVISION_OBSOLETA' "$(grep -c 'ERROR:  REVISION_OBSOLETA' "$dir/dos")" 1
comprobar 'misma clave en paralelo devuelve el mismo JSON' "$(grep -v '^$' "$dir/tres" | head -1)" "$(grep -v '^$' "$dir/cuatro" | head -1)"
alias=$(printf '%s' "$actor" | sed 's/.*"alias_hash": *"\([0-9a-f]*\)".*/\1/')
comprobar 'filas de intento: una por transición aceptada' "$(q -c "SELECT count(*) FROM app.intento WHERE alias_hash = '$alias'")" 2
comprobar 'revisión final' "$(q -c "SELECT revision FROM app.sesion_alumno WHERE alias_hash = '$alias'")" 2
[ "$fallos" -eq 0 ] || exit 1
