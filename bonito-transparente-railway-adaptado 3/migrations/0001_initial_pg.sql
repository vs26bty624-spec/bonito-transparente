-- 0001_initial_pg.sql — ADAPTADO PARA POSTGRES
-- Original SQLite: 0001_initial.sql criava a tabela placeholder entries(id, text, created_at).
-- Esta versão Postgres reproduz essa etapa para manter a ordem/histórico das migrations.
-- No banco novo da Railway (vazio), pode ser aplicada tal como está.
-- NÃO é exportação verbatim: sintaxe SQLite (AUTOINCREMENT, crases) foi traduzida para Postgres.

CREATE TABLE IF NOT EXISTS entries (
  id SERIAL PRIMARY KEY,
  text TEXT NOT NULL,
  created_at BIGINT NOT NULL
);
