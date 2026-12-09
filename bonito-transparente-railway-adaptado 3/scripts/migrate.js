'use strict';
// Roda as migrations em ordem (mesma lógica do server.js, para uso manual).
// Uso: DATABASE_URL=postgres://... node scripts/migrate.js
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

(async () => {
  if (!process.env.DATABASE_URL) { console.error('DATABASE_URL não definida.'); process.exit(1); }
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await pool.query('CREATE TABLE IF NOT EXISTS schema_migrations (filename TEXT PRIMARY KEY, applied_at BIGINT NOT NULL)');
  const dir = path.join(__dirname, '..', 'migrations');
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    const done = await pool.query('SELECT 1 FROM schema_migrations WHERE filename = $1', [file]);
    if (done.rowCount) { console.log('já aplicada:', file); continue; }
    await pool.query(fs.readFileSync(path.join(dir, file), 'utf8'));
    await pool.query('INSERT INTO schema_migrations (filename, applied_at) VALUES ($1, $2)', [file, Date.now()]);
    console.log('aplicada:', file);
  }
  const tables = await pool.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename");
  console.log('tabelas:', tables.rows.map((r) => r.tablename).join(', '));
  await pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
