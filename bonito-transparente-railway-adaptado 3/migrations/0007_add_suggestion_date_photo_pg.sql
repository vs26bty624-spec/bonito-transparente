-- 0007_add_suggestion_date_photo_pg.sql — ADAPTACAO RAILWAY (nova)
-- Sugestões: campo "Data do registro" informado por quem sugere (TEXT, YYYY-MM-DD, opcional)
-- e foto do local, guardada no Postgres como BYTEA (photo_data + photo_mime, até 5 MB),
-- igual às fotos dos registros (migration 0006). Servida por GET /api/suggestion-photo/:id.
ALTER TABLE suggestions ADD COLUMN IF NOT EXISTS suggestion_date TEXT NOT NULL DEFAULT '';
ALTER TABLE suggestions ADD COLUMN IF NOT EXISTS photo_data BYTEA;
ALTER TABLE suggestions ADD COLUMN IF NOT EXISTS photo_mime TEXT;
