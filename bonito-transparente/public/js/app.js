'use strict';
/* Bonito Transparente — cliente standalone (sem @hatch/space-sdk).
   Fala com o servidor por POST /actions {action, args, token} (fetch).
   Mapa: Leaflet + OpenStreetMap, centro Bonito -21.1286,-56.4922, zoom 13;
   se o Leaflet não carregar, mostra o mapa estático bonito-mapa.png. */
const CATEGORIES = [
  { id: 'buracos', label: 'Buracos e vias', color: '#e53935' },
  { id: 'iluminacao', label: 'Iluminação', color: '#fdd835' },
  { id: 'limpeza', label: 'Limpeza', color: '#43a047' },
  { id: 'agua', label: 'Água e esgoto', color: '#1e88e5' },
  { id: 'transito', label: 'Trânsito', color: '#fb8c00' },
  { id: 'obras', label: 'Obras', color: '#8e24aa' },
  { id: 'outros', label: 'Outros', color: '#78909c' },
];
const STATUSES = ['Registrado', 'Em análise', 'Encaminhado', 'Em andamento', 'Resolvido'];
const BONITO = [-21.1286, -56.4922];
const DEADLINE_DAYS = 30;
const catById = (id) => CATEGORIES.find((c) => c.id === id) || CATEGORIES[6];

let reports = [], suggestions = [], admin = null;
let map = null, markers = [];
const token = () => localStorage.getItem('bt_admin_token') || '';

async function call(action, args = {}) {
  const res = await fetch('/actions', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, args, token: token() }),
  });
  const data = await res.json();
  if (!res.ok || data.ok === false) throw new Error(data.error || 'Erro ao falar com o servidor.');
  return data;
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = (v) => { const ms = typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : v; const d = new Date(ms); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };
const fmtDateOnly = (v) => { const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
function deadlineInfo(r) {
  if (r.status === 'Resolvido') return { text: 'Resolvido.', overdue: false };
  const days = Math.floor((Date.now() - r.createdAt) / 86400000);
  return { text: `Aberto há ${days} dia(s).`, overdue: false };
}

/* ---------- mapa ---------- */
function initMap() {
  document.getElementById('legend').innerHTML = CATEGORIES.map((c) => `<span><i style="background:${c.color}"></i>${esc(c.label)}</span>`).join('');
  if (typeof L === 'undefined') {
    document.getElementById('map').hidden = true;
    document.getElementById('map-fallback').hidden = false;
    return;
  }
  map = L.map('map').setView(BONITO, 13);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
  renderMarkers();
}
function renderMarkers() {
  if (!map) return;
  markers.forEach((m) => m.remove()); markers = [];
  for (const r of reports) {
    if (r.lat == null || r.lng == null) continue;
    const c = catById(r.category);
    const m = L.circleMarker([r.lat, r.lng], { radius: 8, color: c.color, fillColor: c.color, fillOpacity: 0.9, weight: 2 })
      .addTo(map).bindPopup(`<strong>${esc(r.title)}</strong><br>${esc(r.protocol)} · ${esc(c.label)}<br>${esc(r.status)}`);
    markers.push(m);
  }
}

/* ---------- registros ---------- */
function reportCard(r) {
  const c = catById(r.category);
  const d = deadlineInfo(r);
  const history = (r.history || []).map((h) => `<div><strong>${esc(h.status)}</strong> · ${fmtDate(h.createdAt)}${h.adminName ? ` · Por: ${esc(h.adminName)} (administrador)` : ''}${h.note ? ` · ${esc(h.note)}` : ''}</div>`).join('');
  const link = `${location.origin}${location.pathname}?relato=${r.id}`;
  const loc = [r.neighborhood, r.street, r.referencePoint].filter(Boolean).join(' · ');
  const createdText = fmtDate(r.createdAt);
  const reportDay = r.reportDate ? fmtDateOnly(r.reportDate) : '';
  const dateText = (reportDay && !createdText.startsWith(reportDay))
    ? `registrado em ${reportDay} · publicado em ${createdText}`
    : createdText;
  return `<article class="card" id="relato-${r.id}" style="border-left-color:${c.color}">
    <span class="cat" style="background:${c.color}">${esc(c.label)}</span>
    <span class="status" data-status-label="${esc(r.status)}">${esc(r.status)}</span>
    <h3>${esc(r.title)}</h3>
    <p>${esc(r.description)}</p>
    <div class="info">
      <div><strong>Protocolo:</strong> ${esc(r.protocol)}</div>
      ${loc ? `<div><strong>Local:</strong> ${esc(loc)}</div>` : ''}
      ${r.authorName ? `<div><strong>Por:</strong> ${esc(r.authorName)}</div>` : ''}
      <div><strong>Registrado em:</strong> ${esc(dateText)}</div>
    </div>
    <p class="deadline ${d.overdue ? 'overdue' : ''}">⏱ ${esc(d.text)}</p>
    ${r.hasPhoto ? `<img class="photo" src="/api/photo/${r.id}" alt="Foto do registro ${esc(r.protocol)}" loading="lazy">` : ''}
    <div class="timeline"><strong>Andamento do problema</strong>${history || '<div>Registrado</div>'}</div>
    <div class="actions">
      <button data-copy="${r.id}" type="button">Copiar link</button>
      <button data-share="${r.id}" type="button">Compartilhar</button>
      <button data-whatsapp="${r.id}" type="button">WhatsApp</button>
    </div>
    ${admin ? `<div class="admin-only">
      <label>Mudar status
        <select data-status="${r.id}">${STATUSES.map((s) => `<option ${s === r.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
      </label>
      <button data-save-status="${r.id}" type="button" class="btn-primary">Salvar status</button>
      <button data-delete-report="${r.id}" type="button" class="btn-danger">Excluir registro</button>
    </div>` : ''}
  </article>`;
}
function renderReports() {
  const q = (document.getElementById('search').value || '').toLowerCase();
  const fc = document.getElementById('filter-category').value;
  const fs = document.getElementById('filter-status').value;
  const list = reports.filter((r) =>
    (!fc || r.category === fc) && (!fs || r.status === fs) &&
    (!q || [r.protocol, r.title, r.description, r.neighborhood, r.street].join(' ').toLowerCase().includes(q)));
  document.getElementById('report-list').innerHTML = list.map(reportCard).join('');
  document.getElementById('empty-reports').hidden = list.length > 0;
  const open = reports.filter((r) => r.status !== 'Resolvido').length;
  document.getElementById('stat-open').textContent = open;
  document.getElementById('stat-total').textContent = reports.length;
  document.getElementById('stat-resolved').textContent = reports.filter((r) => r.status === 'Resolvido').length;
  document.getElementById('stat-sug').textContent = suggestions.length;
  renderMarkers();
}
function renderSuggestions() {
  document.getElementById('suggestion-list').innerHTML = suggestions.map((s) => {
    const createdText = fmtDate(s.created_at);
    const sugDay = s.suggestionDate ? fmtDateOnly(s.suggestionDate) : '';
    const dateText = (sugDay && !createdText.startsWith(sugDay))
      ? `registrado em ${sugDay} · publicado em ${createdText}`
      : createdText;
    return `<article class="card" id="sugestao-${s.id}" style="border-left-color:#2e9e5b">
    <span class="cat" style="background:#2e9e5b">${esc(s.category)}</span>
    <h3>${esc(s.title)}</h3><p>${esc(s.description)}</p>
    ${s.hasPhoto ? `<img class="photo" src="/api/suggestion-photo/${s.id}" alt="Foto do local — ${esc(s.protocol)}" loading="lazy">` : ''}
    <p class="muted">${esc(s.protocol)}${s.location ? ' · ' + esc(s.location) : ''}${s.neighborhood ? ' · ' + esc(s.neighborhood) : ''}${s.author_name ? ' · por ' + esc(s.author_name) : ''} · ${esc(dateText)}</p>
    <div class="actions"><button data-support="${s.id}" type="button">👍 Apoiar (${s.supports})</button><button data-copy-suggestion="${s.id}" type="button">Copiar link</button>${admin ? `<button data-delete-suggestion="${s.id}" type="button" class="btn-danger">Excluir</button>` : ''}</div>
  </article>`; }).join('');
  document.getElementById('stat-sug').textContent = suggestions.length;
}
async function loadAll() {
  const [r, s] = await Promise.all([call('listReports'), call('listSuggestions')]);
  reports = r.reports || []; suggestions = s.suggestions || [];
  renderReports(); renderSuggestions();
  const params = new URLSearchParams(location.search);
  const relato = params.get('relato') || (location.hash.match(/relato-(\d+)/) || [])[1];
  if (relato) setTimeout(() => document.getElementById(`relato-${relato}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 300);
  const sugestao = params.get('sugestao') || (location.hash.match(/sugestao-(\d+)/) || [])[1];
  if (sugestao) setTimeout(() => document.getElementById(`sugestao-${sugestao}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 300);
}

/* ---------- formulários ---------- */
function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file);
  });
}
document.getElementById('report-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const photoFile = document.getElementById('f-photo').files[0];
  const payload = Object.fromEntries(fd.entries());
  if (photoFile) payload.photo = await fileToDataUrl(photoFile);
  try {
    const { report } = await call('addReport', payload);
    const box = document.getElementById('report-success');
    box.hidden = false;
    box.innerHTML = `✅ Problema registrado! Protocolo <strong>${esc(report.protocol)}</strong>. <button type="button" id="copy-new-link">Copiar link do registro</button>`;
    document.getElementById('copy-new-link').onclick = () => navigator.clipboard.writeText(`${location.origin}${location.pathname}?relato=${report.id}`);
    e.target.reset();
    await loadAll();
  } catch (err) { alert(err.message); }
});
document.getElementById('suggestion-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(e.target).entries());
  const photoFile = document.getElementById('f-suggestion-photo').files[0];
  if (photoFile) payload.photo = await fileToDataUrl(photoFile);
  try {
    const { suggestion } = await call('addSuggestion', payload);
    const box = document.getElementById('suggestion-success');
    box.hidden = false;
    box.innerHTML = `✅ Sugestão publicada! Protocolo <strong>${esc(suggestion.protocol)}</strong>.`;
    e.target.reset(); await loadAll();
  } catch (err) { alert(err.message); }
});
document.getElementById('idea-chips').addEventListener('click', (e) => {
  if (e.target.tagName !== 'BUTTON') return;
  const input = document.querySelector('#suggestion-form [name="title"]');
  input.value = e.target.textContent.trim(); input.focus();
});
document.getElementById('use-location').addEventListener('click', () => {
  navigator.geolocation?.getCurrentPosition(
    (p) => { document.getElementById('f-lat').value = p.coords.latitude; document.getElementById('f-lng').value = p.coords.longitude; document.getElementById('loc-status').textContent = 'Localização registrada no mapa.'; },
    () => { document.getElementById('loc-status').textContent = 'Não foi possível obter a localização.'; },
  );
});
['search', 'filter-category', 'filter-status'].forEach((id) => document.getElementById(id).addEventListener('input', renderReports));

/* ---------- ações nos cartões (delegação) ---------- */
document.addEventListener('click', async (e) => {
  const copy = e.target.closest('[data-copy]');
  if (copy) { await navigator.clipboard.writeText(`${location.origin}${location.pathname}?relato=${copy.dataset.copy}`); copy.textContent = 'Link copiado!'; return; }
  const share = e.target.closest('[data-share]');
  if (share) {
    const url = `${location.origin}${location.pathname}?relato=${share.dataset.share}`;
    if (navigator.share) await navigator.share({ title: 'Bonito Transparente', url }).catch(() => {});
    else { await navigator.clipboard.writeText(url); share.textContent = 'Link copiado!'; }
    return;
  }
  const wa = e.target.closest('[data-whatsapp]');
  if (wa) {
    const id = wa.dataset.whatsapp; const r = reports.find((x) => String(x.id) === id);
    const msg = `Olá! Encaminho o registro ${r.protocol} — ${r.title} (${r.neighborhood || ''} ${r.street || ''}, Bonito/MS), status: ${r.status}. Link: ${location.origin}${location.pathname}?relato=${r.id} — Encaminhado para conhecimento e resolução, via Bonito Transparente.`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
    return;
  }
  const copySug = e.target.closest('[data-copy-suggestion]');
  if (copySug) { await navigator.clipboard.writeText(`${location.origin}${location.pathname}?sugestao=${copySug.dataset.copySuggestion}`); copySug.textContent = 'Link copiado!'; return; }
  const delR = e.target.closest('[data-delete-report]');
  if (delR) { if (confirm('Excluir este registro? Não dá para desfazer.')) { try { await call('deleteReport', { id: Number(delR.dataset.deleteReport) }); await loadAll(); } catch (err) { alert(err.message); } } return; }
  const delS = e.target.closest('[data-delete-suggestion]');
  if (delS) { if (confirm('Excluir esta sugestão? Não dá para desfazer.')) { try { await call('deleteSuggestion', { id: Number(delS.dataset.deleteSuggestion) }); await loadAll(); } catch (err) { alert(err.message); } } return; }
  const sup = e.target.closest('[data-support]');
  if (sup) { try { await call('supportSuggestion', { id: Number(sup.dataset.support) }); await loadAll(); } catch (err) { alert(err.message); } return; }
  const save = e.target.closest('[data-save-status]');
  if (save) {
    const id = Number(save.dataset.saveStatus);
    const status = document.querySelector(`[data-status="${id}"]`).value;
    try { await call('updateReportStatus', { id, status }); await loadAll(); } catch (err) { alert(err.message); }
  }
});

/* ---------- admin ---------- */
document.getElementById('admin-open').addEventListener('click', async () => {
  document.getElementById('admin').hidden = false;
  document.getElementById('admin').scrollIntoView({ behavior: 'smooth' });
  await refreshAdmin();
});
async function refreshAdmin() {
  const st = await call('getAdminStatus');
  document.getElementById('admin-mode-hint').textContent = st.needsSetup
    ? 'Ainda não há administrador: crie a primeira conta (nome + senha).'
    : 'Faça login com seu nome e senha de administrador.';
  document.getElementById('admin-submit').textContent = st.needsSetup ? 'Criar primeira conta' : 'Entrar';
  if (token()) {
    const v = await call('verifyAdminSession', { token: token() });
    if (v.valid) { admin = v.admin; showAdminPanel(); return; }
    localStorage.removeItem('bt_admin_token'); admin = null;
  }
  document.getElementById('admin-login').hidden = false;
  document.getElementById('admin-panel').hidden = true;
  renderReports();
}
function showAdminPanel() {
  document.getElementById('admin-login').hidden = true;
  document.getElementById('admin-panel').hidden = false;
  document.getElementById('admin-name').textContent = admin.name;
  loadAdmins(); renderReports();
}
async function loadAdmins() {
  try {
    const { admins } = await call('listAdmins');
    document.getElementById('admin-list').innerHTML = admins.map((a) => `<li>
      <strong>${esc(a.name)}</strong> · criado em ${fmtDate(a.createdAt)} · ${a.active ? 'Ativo' : 'Inativo'}
      <button type="button" data-toggle-admin="${a.id}" data-active="${a.active}">${a.active ? 'Desativar' : 'Reativar'}</button>
      <button type="button" data-reset-admin="${a.id}">Redefinir senha</button>
      <button type="button" data-remove-admin="${a.id}">Remover</button>
    </li>`).join('');
  } catch (err) { alert(err.message); }
}
document.getElementById('admin-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const { name, password } = Object.fromEntries(new FormData(e.target).entries());
  try {
    const st = await call('getAdminStatus');
    const res = st.needsSetup ? await call('setupAdminPassword', { name, password }) : await call('loginAdmin', { name, password });
    localStorage.setItem('bt_admin_token', res.token); admin = res.admin; showAdminPanel();
  } catch (err) { alert(err.message); }
});
document.getElementById('admin-logout').addEventListener('click', async () => {
  await call('logoutAdmin', { token: token() }).catch(() => {});
  localStorage.removeItem('bt_admin_token'); admin = null; await refreshAdmin();
});
document.getElementById('add-admin-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const { name, password } = Object.fromEntries(new FormData(e.target).entries());
  try { await call('addAdmin', { name, password }); e.target.reset(); loadAdmins(); } catch (err) { alert(err.message); }
});
document.getElementById('change-password-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const { currentPassword, newPassword } = Object.fromEntries(new FormData(e.target).entries());
  try { await call('changeAdminPassword', { currentPassword, newPassword }); alert('Senha trocada. Faça login novamente.'); localStorage.removeItem('bt_admin_token'); admin = null; await refreshAdmin(); } catch (err) { alert(err.message); }
});
document.getElementById('admin-list').addEventListener('click', async (e) => {
  const t = e.target.closest('[data-toggle-admin]');
  if (t) { try { await call('setAdminActive', { id: Number(t.dataset.toggleAdmin), active: t.dataset.active !== '1' && t.dataset.active !== 'true' ? true : false }); loadAdmins(); } catch (err) { alert(err.message); } return; }
  const r = e.target.closest('[data-reset-admin]');
  if (r) { const pw = prompt('Nova senha para este administrador (mín. 6 caracteres):'); if (pw) { try { await call('resetAdminPassword', { id: Number(r.dataset.resetAdmin), password: pw }); alert('Senha redefinida. As sessões dessa conta foram encerradas.'); } catch (err) { alert(err.message); } } return; }
  const d = e.target.closest('[data-remove-admin]');
  if (d && confirm('Remover este administrador? As sessões dele serão encerradas na hora.')) { try { await call('removeAdmin', { id: Number(d.dataset.removeAdmin) }); loadAdmins(); } catch (err) { alert(err.message); } }
});

/* ---------- init ---------- */
document.getElementById('f-category').innerHTML = CATEGORIES.map((c) => `<option value="${c.id}">${esc(c.label)}</option>`).join('');
document.getElementById('filter-category').innerHTML = '<option value="">Todas as categorias</option>' + CATEGORIES.map((c) => `<option value="${c.id}">${esc(c.label)}</option>`).join('');
document.getElementById('filter-status').innerHTML = '<option value="">Todos os status</option>' + STATUSES.map((s) => `<option>${s}</option>`).join('');
initMap();
loadAll().catch((err) => { document.getElementById('report-list').innerHTML = `<p>Não foi possível carregar os registros: ${esc(err.message)}</p>`; });
