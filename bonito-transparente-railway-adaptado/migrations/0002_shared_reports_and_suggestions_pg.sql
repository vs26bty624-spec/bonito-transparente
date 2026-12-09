-- 0002_shared_reports_and_suggestions_pg.sql — ADAPTADO PARA POSTGRES
-- Original SQLite: 0002_shared_reports_and_suggestions.sql removia entries e criava reports + suggestions.
-- Colunas conforme schema documentado em server/src/schema.ts (inspeção 58566452-6c0f-46cc-af99-6b7b64a2e1c3).
-- created_at é timestamp em milissegundos (BIGINT), como no original.
-- contact é guardado e NUNCA devolvido pelas ações de listagem (regra de privacidade — preservar).

DROP TABLE IF EXISTS entries;

CREATE TABLE IF NOT EXISTS reports (
  id SERIAL PRIMARY KEY,
  protocol TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('buracos','iluminacao','limpeza','agua','transito','obras','outros')),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  neighborhood TEXT NOT NULL DEFAULT '',
  street TEXT NOT NULL DEFAULT '',
  reference_point TEXT NOT NULL DEFAULT '',
  seen_date TEXT NOT NULL DEFAULT '',
  urgency TEXT NOT NULL DEFAULT 'Média' CHECK (urgency IN ('Baixa','Média','Alta')),
  status TEXT NOT NULL DEFAULT 'Registrado' CHECK (status IN ('Registrado','Em análise','Encaminhado','Em andamento','Resolvido')),
  author_name TEXT NOT NULL DEFAULT '',
  contact TEXT NOT NULL DEFAULT '',
  photo_blob_key TEXT,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS reports_protocol_idx ON reports (protocol);
CREATE INDEX IF NOT EXISTS reports_created_at_idx ON reports (created_at DESC);

CREATE TABLE IF NOT EXISTS suggestions (
  id SERIAL PRIMARY KEY,
  protocol TEXT NOT NULL,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  neighborhood TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  author_name TEXT NOT NULL DEFAULT '',
  supports INTEGER NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS suggestions_created_at_idx ON suggestions (created_at DESC);
