-- 0008_add_report_date_pg.sql — ADAPTACAO RAILWAY (nova)
-- Registros de problema: campo "Data do registro" informado por quem registra
-- (TEXT, YYYY-MM-DD, opcional), igual ao campo já criado para sugestões (migration 0007).
-- A data automática de criação (created_at) continua existindo e é usada no
-- contador de 30 dias; a data informada é apenas exibida no cartão do registro.
ALTER TABLE reports ADD COLUMN IF NOT EXISTS report_date TEXT NOT NULL DEFAULT '';
