'use strict';
/**
 * Bonito Transparente — servidor standalone (Node + Postgres) para Railway.
 *
 * Adaptado a partir do artefato fullstack `bonito-transparente-compartilhado`
 * (Muse/Hatch, live v10). O artefato original não roda fora da Hatch:
 *  - Drizzle SQLite -> aqui: driver `pg` direto, DATABASE_URL (Reference Railway)
 *  - @hatch/space-sdk + ctx.db/ctx.blobs -> aqui: pool Postgres + foto em BYTEA
 *  - sem servidor standalone -> aqui: este arquivo serve public/ e despacha
 *    POST /actions {action, args} com os mesmos 18 nomes de ação do original
 *    (+ getReport e getReportHistory, usados pelo link ?relato=<id> e pela
 *    linha do tempo; listReports já inclui o histórico de cada registro).
 *
 * Fotos: BYTEA no Postgres (ver migrations/0006). Limite 5 MB.
 * Auth admin: scrypt (salt aleatório por conta) + token de sessão 7 dias.
 * Contato do denunciante é guardado e NUNCA devolvido em listagem pública.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Pool } = require('pg');

const PORT = parseInt(process.env.PORT || '3000', 10);
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error('ERRO: DATABASE_URL não definida. Na Railway use Variables > Reference ao Postgres.');
  process.exit(1);
}
const DEADLINE_DAYS = 30;
const SESSION_DAYS = 7;
const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
const PUBLIC_DIR = path.join(__dirname, 'public');
const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

const pool = new Pool({ connectionString: DATABASE_URL, max: 10 });

const CATEGORIES = ['buracos', 'iluminacao', 'limpeza', 'agua', 'transito', 'obras', 'outros'];
const STATUSES = ['Registrado', 'Em análise', 'Encaminhado', 'Em andamento', 'Resolvido'];
const URGENCIES = ['Baixa', 'Média', 'Alta'];

// ---------- migrations ----------
async function runMigrations() {
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (filename TEXT PRIMARY KEY, applied_at BIGINT NOT NULL)`);
  const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    const done = await pool.query('SELECT 1 FROM schema_migrations WHERE filename = $1', [file]);
    if (done.rowCount) continue;
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    await pool.query(sql);
    await pool.query('INSERT INTO schema_migrations (filename, applied_at) VALUES ($1, $2)', [file, Date.now()]);
    console.log('migration aplicada:', file);
  }
}

// ---------- helpers ----------
const nowMs = () => Date.now();
function protocolFor(prefix, dateMs, id) {
  const d = new Date(dateMs);
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `${prefix}-${ymd}-${String(id).padStart(3, '0')}`;
}
function hashPassword(password, saltHex) {
  const salt = saltHex ? Buffer.from(saltHex, 'hex') : crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return { salt: salt.toString('hex'), hash: hash.toString('hex') };
}
function verifyPassword(password, saltHex, hashHex) {
  const { hash } = hashPassword(password, saltHex);
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(hashHex, 'hex'));
}
function newToken() { return crypto.randomBytes(32).toString('hex'); }

async function adminFromToken(token) {
  if (!token) return null;
  const r = await pool.query(
    `SELECT a.id, a.name FROM admin_sessions s
     JOIN admins a ON a.id = s.admin_id
     WHERE s.token = $1 AND s.expires_at > $2 AND a.active = 1`,
    [token, nowMs()],
  );
  return r.rows[0] || null;
}
function requireAdmin(admin) {
  if (!admin) { const e = new Error('É preciso estar logado como administrador.'); e.status = 401; throw e; }
}
function bad(msg, status = 400) { const e = new Error(msg); e.status = status; throw e; }
function publicReport(row) {
  // NUNCA devolver contact.
  return {
    id: row.id, protocol: row.protocol, category: row.category, title: row.title,
    description: row.description, neighborhood: row.neighborhood, street: row.street,
    referencePoint: row.reference_point, seenDate: row.seen_date, urgency: row.urgency,
    status: row.status, authorName: row.author_name, reportDate: row.report_date || '',
    hasPhoto: !!row.photo_data || !!row.photo_blob_key,
    lat: row.lat, lng: row.lng, createdAt: row.created_at,
  };
}
async function historyFor(reportId) {
  const r = await pool.query(
    'SELECT id, status, note, admin_name AS "adminName", created_at AS "createdAt" FROM report_status_history WHERE report_id = $1 ORDER BY created_at ASC, id ASC',
    [reportId],
  );
  return r.rows;
}
function parsePhoto(photo) {
  // Aceita data URL (data:image/jpeg;base64,...) ou {data, mime}.
  if (!photo) return null;
  let mime = 'image/jpeg'; let b64 = null;
  if (typeof photo === 'string' && photo.startsWith('data:')) {
    const m = photo.match(/^data:([^;]+);base64,(.+)$/s);
    if (!m) bad('Foto inválida.');
    mime = m[1]; b64 = m[2];
  } else if (photo && typeof photo === 'object' && photo.data) {
    mime = photo.mime || 'image/jpeg'; b64 = String(photo.data).replace(/^data:[^,]+,/, '');
  } else return null;
  if (!mime.startsWith('image/')) bad('A foto precisa ser uma imagem.');
  const buf = Buffer.from(b64, 'base64');
  if (buf.length > PHOTO_MAX_BYTES) bad('A foto deve ter no máximo 5 MB.');
  return { data: buf, mime };
}
const pick = (args, ...names) => { for (const n of names) if (args[n] !== undefined && args[n] !== null) return args[n]; return undefined; };

// ---------- ações (mesmos 18 nomes do artefato original) ----------
function publicSuggestion(row) {
  return {
    id: row.id, protocol: row.protocol, category: row.category, title: row.title,
    description: row.description, neighborhood: row.neighborhood, location: row.location,
    author_name: row.author_name, supports: row.supports,
    suggestionDate: row.suggestion_date || '', hasPhoto: !!row.photo_data,
    created_at: row.created_at,
  };
}

const actions = {
  async addReport(args) {
    const category = pick(args, 'category');
    const title = String(pick(args, 'title') || '').trim();
    const description = String(pick(args, 'description') || '').trim();
    if (!CATEGORIES.includes(category)) bad('Categoria inválida.');
    if (!title || !description) bad('Informe o título e a descrição do problema.');
    const photo = parsePhoto(pick(args, 'photo', 'photoData'));
    // lat/lng chegam como "" (string vazia) do formulário quando a pessoa
    // não usou "Usar minha localização" — "" quebra o INSERT no Postgres
    // (coluna DOUBLE PRECISION). Converte vazio/inválido para null.
    const numOrNull = (v) => (v === '' || v === undefined || v === null || Number.isNaN(Number(v)) ? null : Number(v));
    const lat = numOrNull(pick(args, 'lat'));
    const lng = numOrNull(pick(args, 'lng'));
    const reportDate = String(pick(args, 'reportDate', 'report_date', 'date') || '').trim();
    if (reportDate && !/^\d{4}-\d{2}-\d{2}$/.test(reportDate)) bad('Data do registro inválida.');
    const createdAt = nowMs();
    const ins = await pool.query(
      `INSERT INTO reports (protocol, category, title, description, neighborhood, street,
        reference_point, seen_date, urgency, status, author_name, contact,
        photo_data, photo_mime, lat, lng, created_at, report_date)
       VALUES ('', $1,$2,$3,$4,$5,$6,$7,$8,'Registrado',$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *`,
      [category, title, description,
        String(pick(args, 'neighborhood', 'bairro') || ''), String(pick(args, 'street', 'rua') || ''),
        String(pick(args, 'referencePoint', 'reference_point') || ''), String(pick(args, 'seenDate', 'seen_date') || ''),
        URGENCIES.includes(pick(args, 'urgency')) ? pick(args, 'urgency') : 'Média',
        String(pick(args, 'authorName', 'author_name') || ''), String(pick(args, 'contact') || ''),
        photo ? photo.data : null, photo ? photo.mime : null,
        lat, lng, createdAt, reportDate],
    );
    const row = ins.rows[0];
    const protocol = protocolFor('BON', createdAt, row.id);
    await pool.query('UPDATE reports SET protocol = $1 WHERE id = $2', [protocol, row.id]);
    await pool.query(
      'INSERT INTO report_status_history (report_id, status, note, admin_name, created_at) VALUES ($1, $2, $3, $4, $5)',
      [row.id, 'Registrado', '', '', createdAt],
    );
    return { report: { ...publicReport({ ...row, protocol }), history: await historyFor(row.id) } };
  },

  async listReports() {
    const r = await pool.query(
      'SELECT * FROM reports ORDER BY created_at DESC, id DESC',
    );
    const out = [];
    for (const row of r.rows) out.push({ ...publicReport(row), history: await historyFor(row.id) });
    return { reports: out };
  },

  async getReport(args) {
    const id = parseInt(pick(args, 'id', 'reportId'), 10);
    if (!id) bad('Informe o id do registro.');
    const r = await pool.query('SELECT * FROM reports WHERE id = $1', [id]);
    if (!r.rowCount) bad('Registro não encontrado.', 404);
    return { report: { ...publicReport(r.rows[0]), history: await historyFor(id) } };
  },

  async getReportHistory(args) {
    const id = parseInt(pick(args, 'id', 'reportId'), 10);
    if (!id) bad('Informe o id do registro.');
    return { history: await historyFor(id) };
  },

  async getReportPhotoUrl(args) {
    const id = parseInt(pick(args, 'id', 'reportId'), 10);
    if (!id) bad('Informe o id do registro.');
    const r = await pool.query('SELECT id, photo_data FROM reports WHERE id = $1', [id]);
    if (!r.rowCount || !r.rows[0].photo_data) return { url: null };
    return { url: `/api/photo/${id}` };
  },

  async addSuggestion(args) {
    const title = String(pick(args, 'title') || '').trim();
    const description = String(pick(args, 'description') || '').trim();
    if (!title || !description) bad('Informe o título e a descrição da sugestão.');
    const suggestionDate = String(pick(args, 'suggestionDate', 'suggestion_date', 'date') || '').trim();
    if (suggestionDate && !/^\d{4}-\d{2}-\d{2}$/.test(suggestionDate)) bad('Data do registro inválida.');
    const photo = parsePhoto(pick(args, 'photo', 'photoData'));
    const createdAt = nowMs();
    const ins = await pool.query(
      `INSERT INTO suggestions (protocol, category, title, description, neighborhood, location, author_name, supports, created_at, suggestion_date, photo_data, photo_mime)
       VALUES ('', $1,$2,$3,$4,$5,$6,0,$7,$8,$9,$10) RETURNING *`,
      [String(pick(args, 'category') || 'outros'), title, description,
        String(pick(args, 'neighborhood', 'bairro') || ''), String(pick(args, 'location', 'local') || ''),
        String(pick(args, 'authorName', 'author_name') || ''), createdAt, suggestionDate,
        photo ? photo.data : null, photo ? photo.mime : null],
    );
    const row = ins.rows[0];
    const protocol = protocolFor('QUERO', createdAt, row.id);
    await pool.query('UPDATE suggestions SET protocol = $1 WHERE id = $2', [protocol, row.id]);
    return { suggestion: { ...publicSuggestion({ ...row, protocol }), protocol } };
  },

  async listSuggestions() {
    const r = await pool.query('SELECT * FROM suggestions ORDER BY created_at DESC, id DESC');
    return { suggestions: r.rows.map(publicSuggestion) };
  },

  async supportSuggestion(args) {
    const id = parseInt(pick(args, 'id', 'suggestionId'), 10);
    if (!id) bad('Informe o id da sugestão.');
    const r = await pool.query('UPDATE suggestions SET supports = supports + 1 WHERE id = $1 RETURNING *', [id]);
    if (!r.rowCount) bad('Sugestão não encontrada.', 404);
    return { suggestion: publicSuggestion(r.rows[0]) };
  },

  async updateReportStatus(args, admin) {
    requireAdmin(admin);
    const id = parseInt(pick(args, 'id', 'reportId'), 10);
    const status = pick(args, 'status');
    if (!id) bad('Informe o id do registro.');
    if (!STATUSES.includes(status)) bad('Status inválido.');
    const note = String(pick(args, 'note', 'destination', 'forwardedTo') || '');
    const cur = await pool.query('SELECT * FROM reports WHERE id = $1', [id]);
    if (!cur.rowCount) bad('Registro não encontrado.', 404);
    const createdAt = nowMs();
    await pool.query('UPDATE reports SET status = $1 WHERE id = $2', [status, id]);
    await pool.query(
      'INSERT INTO report_status_history (report_id, status, note, admin_name, created_at) VALUES ($1,$2,$3,$4,$5)',
      [id, status, note, admin.name, createdAt],
    );
    const r = await pool.query('SELECT * FROM reports WHERE id = $1', [id]);
    return { report: { ...publicReport(r.rows[0]), history: await historyFor(id) } };
  },

  async deleteReport(args, admin) {
    requireAdmin(admin);
    const id = parseInt(pick(args, 'id', 'reportId'), 10);
    if (!id) bad('Informe o id do registro.');
    await pool.query('DELETE FROM report_status_history WHERE report_id = $1', [id]);
    const r = await pool.query('DELETE FROM reports WHERE id = $1', [id]);
    if (!r.rowCount) bad('Registro não encontrado.', 404);
    return { deleted: true };
  },

  async deleteSuggestion(args, admin) {
    requireAdmin(admin);
    const id = parseInt(pick(args, 'id', 'suggestionId'), 10);
    if (!id) bad('Informe o id da sugestão.');
    const r = await pool.query('DELETE FROM suggestions WHERE id = $1', [id]);
    if (!r.rowCount) bad('Sugestão não encontrada.', 404);
    return { deleted: true };
  },

  async getAdminStatus() {
    const r = await pool.query('SELECT COUNT(*)::int AS n FROM admins');
    return { hasAdmin: r.rows[0].n > 0, needsSetup: r.rows[0].n === 0 };
  },

  async setupAdminPassword(args) {
    const existing = await pool.query('SELECT COUNT(*)::int AS n FROM admins');
    if (existing.rows[0].n > 0) bad('Já existe uma conta de administrador. Use o login.', 409);
    const name = String(pick(args, 'name') || 'Administrador').trim() || 'Administrador';
    const password = String(pick(args, 'password') || '');
    if (password.length < 6) bad('A senha precisa ter no mínimo 6 caracteres.');
    const { salt, hash } = hashPassword(password);
    const createdAt = nowMs();
    const ins = await pool.query(
      'INSERT INTO admins (name, salt, password_hash, active, created_at, updated_at) VALUES ($1,$2,$3,1,$4,$4) RETURNING id, name',
      [name, salt, hash, createdAt],
    );
    const token = newToken();
    await pool.query(
      'INSERT INTO admin_sessions (token, admin_id, expires_at, created_at) VALUES ($1,$2,$3,$4)',
      [token, ins.rows[0].id, createdAt + SESSION_DAYS * 86400000, createdAt],
    );
    return { token, admin: { id: ins.rows[0].id, name: ins.rows[0].name } };
  },

  async loginAdmin(args) {
    const name = String(pick(args, 'name') || '').trim();
    const password = String(pick(args, 'password') || '');
    const r = await pool.query('SELECT * FROM admins WHERE name = $1', [name]);
    if (!r.rowCount || !r.rows[0].active) bad('Nome ou senha inválidos.', 401);
    if (!verifyPassword(password, r.rows[0].salt, r.rows[0].password_hash)) bad('Nome ou senha inválidos.', 401);
    const token = newToken(); const createdAt = nowMs();
    await pool.query(
      'INSERT INTO admin_sessions (token, admin_id, expires_at, created_at) VALUES ($1,$2,$3,$4)',
      [token, r.rows[0].id, createdAt + SESSION_DAYS * 86400000, createdAt],
    );
    return { token, admin: { id: r.rows[0].id, name: r.rows[0].name } };
  },

  async verifyAdminSession(args) {
    const admin = await adminFromToken(pick(args, 'token'));
    return { valid: !!admin, admin: admin ? { id: admin.id, name: admin.name } : null };
  },

  async logoutAdmin(args) {
    await pool.query('DELETE FROM admin_sessions WHERE token = $1', [pick(args, 'token') || '']);
    return { ok: true };
  },

  async changeAdminPassword(args, admin) {
    requireAdmin(admin);
    const current = String(pick(args, 'currentPassword', 'current') || '');
    const next = String(pick(args, 'newPassword', 'password') || '');
    if (next.length < 6) bad('A nova senha precisa ter no mínimo 6 caracteres.');
    const r = await pool.query('SELECT * FROM admins WHERE id = $1', [admin.id]);
    if (!verifyPassword(current, r.rows[0].salt, r.rows[0].password_hash)) bad('Senha atual incorreta.', 401);
    const { salt, hash } = hashPassword(next);
    await pool.query('UPDATE admins SET salt = $1, password_hash = $2, updated_at = $3 WHERE id = $4', [salt, hash, nowMs(), admin.id]);
    await pool.query('DELETE FROM admin_sessions WHERE admin_id = $1', [admin.id]);
    return { ok: true };
  },

  async listAdmins(_args, admin) {
    requireAdmin(admin);
    const r = await pool.query('SELECT id, name, active, created_at AS "createdAt" FROM admins ORDER BY created_at ASC, id ASC');
    return { admins: r.rows };
  },

  async addAdmin(args, admin) {
    requireAdmin(admin);
    const name = String(pick(args, 'name') || '').trim();
    const password = String(pick(args, 'password') || '');
    if (!name) bad('Informe o nome do administrador.');
    if (password.length < 6) bad('A senha precisa ter no mínimo 6 caracteres.');
    const { salt, hash } = hashPassword(password);
    const createdAt = nowMs();
    const ins = await pool.query(
      'INSERT INTO admins (name, salt, password_hash, active, created_at, updated_at) VALUES ($1,$2,$3,1,$4,$4) RETURNING id, name, active, created_at AS "createdAt"',
      [name, salt, hash, createdAt],
    );
    return { admin: ins.rows[0] };
  },

  async setAdminActive(args, admin) {
    requireAdmin(admin);
    const id = parseInt(pick(args, 'id', 'adminId'), 10);
    const active = pick(args, 'active');
    if (!id) bad('Informe o id do administrador.');
    if (id === admin.id && active === false) bad('Você não pode desativar a sua própria conta.');
    await pool.query('UPDATE admins SET active = $1, updated_at = $2 WHERE id = $3', [active ? 1 : 0, nowMs(), id]);
    if (!active) await pool.query('DELETE FROM admin_sessions WHERE admin_id = $1', [id]);
    return { ok: true };
  },

  async removeAdmin(args, admin) {
    requireAdmin(admin);
    const id = parseInt(pick(args, 'id', 'adminId'), 10);
    if (!id) bad('Informe o id do administrador.');
    if (id === admin.id) bad('Você não pode remover a sua própria conta.');
    await pool.query('DELETE FROM admin_sessions WHERE admin_id = $1', [id]);
    await pool.query('DELETE FROM admins WHERE id = $1', [id]);
    return { ok: true };
  },

  async resetAdminPassword(args, admin) {
    requireAdmin(admin);
    const id = parseInt(pick(args, 'id', 'adminId'), 10);
    const password = String(pick(args, 'password', 'newPassword') || '');
    if (!id) bad('Informe o id do administrador.');
    if (password.length < 6) bad('A nova senha precisa ter no mínimo 6 caracteres.');
    const { salt, hash } = hashPassword(password);
    await pool.query('UPDATE admins SET salt = $1, password_hash = $2, updated_at = $3 WHERE id = $4', [salt, hash, nowMs(), id]);
    await pool.query('DELETE FROM admin_sessions WHERE admin_id = $1', [id]);
    return { ok: true };
  },
};

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json' };
function sendJson(res, code, obj) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); }
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 8 * 1024 * 1024) { reject(bad('Corpo muito grande.', 413)); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/health') return sendJson(res, 200, { ok: true, service: 'bonito-transparente', deadlineDays: DEADLINE_DAYS });
    if (req.method === 'GET' && url.pathname.startsWith('/api/photo/')) {
      const id = parseInt(url.pathname.split('/').pop(), 10);
      const r = await pool.query('SELECT photo_data, photo_mime FROM reports WHERE id = $1', [id]);
      if (!r.rowCount || !r.rows[0].photo_data) { res.writeHead(404); return res.end('Sem foto'); }
      res.writeHead(200, { 'Content-Type': r.rows[0].photo_mime || 'image/jpeg', 'Cache-Control': 'public, max-age=86400' });
      return res.end(r.rows[0].photo_data);
    }
    if (req.method === 'GET' && url.pathname.startsWith('/api/suggestion-photo/')) {
      const id = parseInt(url.pathname.split('/').pop(), 10);
      const r = await pool.query('SELECT photo_data, photo_mime FROM suggestions WHERE id = $1', [id]);
      if (!r.rowCount || !r.rows[0].photo_data) { res.writeHead(404); return res.end('Sem foto'); }
      res.writeHead(200, { 'Content-Type': r.rows[0].photo_mime || 'image/jpeg', 'Cache-Control': 'public, max-age=86400' });
      return res.end(r.rows[0].photo_data);
    }
    if (req.method === 'POST' && url.pathname === '/actions') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const { action, args = {}, token } = body;
      if (!actions[action]) return sendJson(res, 404, { error: `Ação desconhecida: ${action}` });
      const sessionToken = token || args.token || (req.headers.authorization || '').replace(/^Bearer /i, '');
      const admin = await adminFromToken(sessionToken);
      const result = await actions[action](args, admin);
      return sendJson(res, 200, { ok: true, ...result });
    }
    if (req.method === 'GET') {
      let filePath = path.join(PUBLIC_DIR, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname));
      if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('Forbidden'); }
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) filePath = path.join(PUBLIC_DIR, 'index.html');
      res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
      return fs.createReadStream(filePath).pipe(res);
    }
    res.writeHead(405); return res.end('Method not allowed');
  } catch (e) {
    console.error(e);
    return sendJson(res, e.status || 500, { ok: false, error: e.message || 'Erro interno.' });
  }
});

(async () => {
  await runMigrations();
  server.listen(PORT, '0.0.0.0', () => console.log(`Bonito Transparente no ar na porta ${PORT}`));
})().catch((e) => { console.error('Falha ao iniciar:', e); process.exit(1); });
