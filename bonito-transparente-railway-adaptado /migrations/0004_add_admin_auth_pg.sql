-- 0004_add_admin_auth_pg.sql — ADAPTADO PARA POSTGRES
-- Original SQLite: 0004_add_admin_auth.sql criava admin_auth + admin_sessions (ainda sem admin_id).
-- admin_auth é a tabela legada da senha única; a migração 0005 migra seu conteúdo para admins.
-- NUNCA insira hash/salt reais aqui. No banco novo, a primeira conta é criada no
-- primeiro acesso (setupAdminPassword), com nome + senha definidos pelo administrador.

CREATE TABLE IF NOT EXISTS admin_auth (
  id INTEGER PRIMARY KEY,
  salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  token TEXT PRIMARY KEY,
  admin_id INTEGER,
  expires_at BIGINT NOT NULL,
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS admin_sessions_admin_idx ON admin_sessions (admin_id);
