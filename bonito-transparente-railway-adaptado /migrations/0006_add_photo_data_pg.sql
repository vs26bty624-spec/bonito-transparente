-- 0006_add_photo_data_pg.sql — ADAPTAÇÃO RAILWAY (nova, não existe no artefato original)
-- Fotos: em vez de ctx.blobs (Hatch, sem equivalente fora), a foto é guardada
-- no próprio Postgres como BYTEA (photo_data + photo_mime), servida por
-- GET /api/photo/:id. Justificativa: fotos de denúncia são poucas e pequenas
-- (limite 5 MB), não exigem object storage externo nem credencial nova, e
-- sobrevivem a redeploys e restarts — diferente de arquivo em disco efêmero.
-- Se o volume de fotos crescer, migrar para object storage S3-compatível
-- é um passo isolado (trocar só a leitura/escrita dessas duas colunas).
-- photo_blob_key (0002) é mantida por compatibilidade, mas não é usada.

ALTER TABLE reports ADD COLUMN IF NOT EXISTS photo_data BYTEA;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS photo_mime TEXT;
