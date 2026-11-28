CREATE SCHEMA IF NOT EXISTS app;

CREATE TABLE IF NOT EXISTS app.migracion (
    version text PRIMARY KEY,
    aplicada_en timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
