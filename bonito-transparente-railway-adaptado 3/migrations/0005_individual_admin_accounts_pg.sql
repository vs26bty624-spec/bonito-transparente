-- 0005_individual_admin_accounts_pg.sql — ADAPTADO PARA POSTGRES
-- Original SQLite: 0005_individual_admin_accounts.sql criava admins, adicionava
-- admin_sessions.admin_id e report_status_history.admin_name, migrava o salt/hash
-- de admin_auth para uma conta chamada "Administrador" e vinculava sessões
-- pré-existentes a ela.
-- No banco novo da Railway (vazio, sem linha em admin_auth) esta migration só cria
-- a tabela admins e as colunas; a migração de conta só acontece se houver uma linha
-- em admin_auth — o que NÃO deve ser copiado do banco atual (hash/salt não saem de lá).
-- A primeira conta no banco novo é criada no primeiro acesso, pelo administrador.

CREATE TABLE IF NOT EXISTS admins (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

ALTER TABLE admin_sessions ADD COLUMN IF NOT EXISTS admin_id INTEGER REFERENCES admins (id) ON DELETE CASCADE;
ALTER TABLE report_status_history ADD COLUMN IF NOT EXISTS admin_name TEXT NOT NULL DEFAULT '';

-- Migra a conta legada, SOMENTE se existir uma linha em admin_auth (banco com histórico).
-- Em banco novo, este bloco não insere nada.
INSERT INTO admins (name, salt, password_hash, active, created_at, updated_at)
SELECT 'Administrador', salt, password_hash, 1,
       EXTRACT(EPOCH FROM NOW())::BIGINT * 1000,
       EXTRACT(EPOCH FROM NOW())::BIGINT * 1000
FROM admin_auth
WHERE id = 1
  AND NOT EXISTS (SELECT 1 FROM admins WHERE name = 'Administrador');

-- Vincula sessões pré-existentes (sem admin_id) à conta migrada, se houver.
UPDATE admin_sessions s
SET admin_id = (SELECT id FROM admins WHERE name = 'Administrador' LIMIT 1)
WHERE s.admin_id IS NULL
  AND EXISTS (SELECT 1 FROM admins WHERE name = 'Administrador');
