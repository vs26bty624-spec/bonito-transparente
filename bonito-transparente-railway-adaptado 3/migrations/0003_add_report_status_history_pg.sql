-- 0003_add_report_status_history_pg.sql — ADAPTADO PARA POSTGRES
-- Original SQLite: 0003_add_report_status_history.sql criava report_status_history
-- e fazia backfill de um evento "Registrado" por registro existente.
-- No banco novo da Railway (0 registros) o backfill não insere nada; em banco com
-- registros, ele cria o evento inicial a partir do created_at real de cada registro.

CREATE TABLE IF NOT EXISTS report_status_history (
  id SERIAL PRIMARY KEY,
  report_id INTEGER NOT NULL REFERENCES reports (id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('Registrado','Em análise','Encaminhado','Em andamento','Resolvido')),
  note TEXT NOT NULL DEFAULT '',
  admin_name TEXT NOT NULL DEFAULT '',
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS report_status_history_report_idx ON report_status_history (report_id, created_at);

-- Backfill: um evento "Registrado" por registro existente que ainda não tenha histórico.
INSERT INTO report_status_history (report_id, status, note, admin_name, created_at)
SELECT id, 'Registrado', '', '', created_at FROM reports r
WHERE NOT EXISTS (
  SELECT 1 FROM report_status_history h WHERE h.report_id = r.id
);
