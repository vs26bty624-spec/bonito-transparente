'use strict';
/* Teste ponta a ponta dos fluxos principais contra um servidor já rodando.
   Uso: BASE_URL=http://localhost:3000 node scripts/test-flows.js
   Não usa dados reais: cria 1 registro, 1 sugestão e 1 conta admin de teste,
   e apaga o registro/sugestão de teste ao final. */
const BASE = process.env.BASE_URL || 'http://localhost:3000';
let passed = 0, failed = 0;
function check(name, ok, extra = '') {
  if (ok) { passed++; console.log('  ok  ', name); }
  else { failed++; console.log('  FALHOU', name, extra); }
}
async function call(action, args = {}, token) {
  const res = await fetch(`${BASE}/actions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, args, token }),
  });
  const data = await res.json();
  if (!res.ok || data.ok === false) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}
(async () => {
  console.log('Testando', BASE);
  const health = await (await fetch(`${BASE}/health`)).json();
  check('GET /health responde ok', health.ok === true);

  const st = await call('getAdminStatus');
  check('getAdminStatus responde', typeof st.hasAdmin === 'boolean');

  // 1. Registro público (com foto pequena embutida)
  const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const { report } = await call('addReport', {
    category: 'buracos', title: 'Buraco de teste (apagar)', description: 'Registro de teste automatizado.',
    neighborhood: 'Centro', street: 'Rua de Teste, 1', urgency: 'Alta',
    authorName: 'Teste', contact: 'teste@exemplo.com', photo: tinyPng, lat: -21.1286, lng: -56.4922,
    reportDate: '2026-12-09',
  });
  check('addReport cria protocolo BON', /^BON-\d{8}-\d{3}$/.test(report.protocol), report.protocol);
  check('addReport guarda a data do registro', report.reportDate === '2026-12-09', report.reportDate);
  check('addReport cria status Registrado', report.status === 'Registrado');
  check('addReport marca hasPhoto', report.hasPhoto === true);
  // Regressão 2026-12-09: sem "Usar minha localização", o formulário envia
  // lat/lng como "" e o INSERT quebrava no Postgres (DOUBLE PRECISION).
  const { report: reportNoLoc } = await call('addReport', {
    category: 'limpeza', title: 'Teste sem localização', description: 'Sem lat/lng',
    neighborhood: 'Centro', street: 'Rua de Teste, 2', urgency: 'Baixa',
    authorName: 'Teste', lat: '', lng: '',
  });
  check('addReport sem localização aceita lat/lng vazios', /^BON-\d{8}-\d{3}$/.test(reportNoLoc.protocol), reportNoLoc.protocol);
  const photoRes = await fetch(`${BASE}/api/photo/${report.id}`);
  check('GET /api/photo/:id serve a foto', photoRes.ok && (photoRes.headers.get('content-type') || '').startsWith('image/'));

  const list1 = await call('listReports');
  const found = list1.reports.find((r) => r.id === report.id);
  check('listReports traz o registro', !!found);
  check('listReports NÃO expõe contact', found && !('contact' in found) && JSON.stringify(found).indexOf('teste@exemplo.com') === -1);
  check('listReports inclui histórico Registrado', found && found.history && found.history[0] && found.history[0].status === 'Registrado');

  // 2. Sem login, mudar status deve falhar
  let blocked = false;
  try { await call('updateReportStatus', { id: report.id, status: 'Em análise' }); } catch (e) { blocked = /administrador/i.test(e.message); }
  check('updateReportStatus sem login é recusado', blocked);

  // 3. Admin: primeira conta (só se o banco estiver vazio) ou login
  let token;
  if (st.needsSetup) {
    const setup = await call('setupAdminPassword', { name: 'Administrador Teste', password: 'senha-teste-123' });
    token = setup.token;
    check('setupAdminPassword cria a primeira conta', !!token);
  } else {
    console.log('  (banco já tinha administrador; pulando setup — rode contra um banco vazio para testar o primeiro acesso)');
  }

  if (token) {
    const v = await call('verifyAdminSession', { token });
    check('verifyAdminSession valida o token', v.valid === true);
    const upd = await call('updateReportStatus', { id: report.id, status: 'Em análise', note: 'Encaminhado para Ouvidoria' }, token);
    check('updateReportStatus com login muda o status', upd.report.status === 'Em análise');
    check('timeline registra quem mudou', upd.report.history.some((h) => h.status === 'Em análise' && h.adminName === 'Administrador Teste'));
    const upd2 = await call('updateReportStatus', { id: report.id, status: 'Encaminhado', note: 'Ouvidoria' }, token);
    check('status Encaminhado com destino registrado', upd2.report.history.some((h) => h.status === 'Encaminhado' && h.note === 'Ouvidoria'));
    const { report: got } = await call('getReport', { id: report.id });
    check('getReport (?relato=<id>) devolve o registro', got.protocol === report.protocol);
    const { admins } = await call('listAdmins', {}, token);
    check('listAdmins lista sem expor hash/salt', admins.length >= 1 && !('password_hash' in admins[0]) && !('salt' in admins[0]));
    const added = await call('addAdmin', { name: 'Segundo Admin', password: 'senha-teste-456' }, token);
    check('addAdmin cria conta individual', !!added.admin.id);
    const toggled = await call('setAdminActive', { id: added.admin.id, active: false }, token);
    check('setAdminActive desativa conta', toggled.ok === true);
    await call('removeAdmin', { id: added.admin.id }, token);
    check('removeAdmin remove conta', (await call('listAdmins', {}, token)).admins.every((a) => a.name !== 'Segundo Admin'));
    await call('logoutAdmin', { token });
    const v2 = await call('verifyAdminSession', { token });
    check('logoutAdmin invalida a sessão', v2.valid === false);
    // Excluir (só administrador): sem login é recusado, com login apaga.
    let delBlocked = false;
    try { await call('deleteReport', { id: reportNoLoc.id }); } catch (e) { delBlocked = /administrador/i.test(e.message); }
    check('deleteReport sem login é recusado', delBlocked);
    await call('loginAdmin', { name: 'Administrador Teste', password: 'senha-teste-123' }).then((l) => { token = l.token; });
    await call('deleteReport', { id: reportNoLoc.id }, token);
    check('deleteReport com login apaga o registro', (await call('listReports')).reports.every((r) => r.id !== reportNoLoc.id));
    await call('logoutAdmin', { token });
  }

  // 4. Sugestão Bonito Que Eu Quero (com data do registro e foto do local)
  const { suggestion } = await call('addSuggestion', {
    category: 'lazer', title: 'Sugestão de teste (apagar)', description: 'Sugestão de teste automatizado.',
    neighborhood: 'Centro', location: 'Praça de Teste', authorName: 'Teste',
    suggestionDate: '2026-12-09', photo: tinyPng,
  });
  check('addSuggestion cria protocolo QUERO', /^QUERO-\d{8}-\d{3}$/.test(suggestion.protocol), suggestion.protocol);
  check('addSuggestion guarda a data do registro', suggestion.suggestionDate === '2026-12-09', suggestion.suggestionDate);
  check('addSuggestion marca hasPhoto', suggestion.hasPhoto === true);
  const sugPhotoRes = await fetch(`${BASE}/api/suggestion-photo/${suggestion.id}`);
  check('GET /api/suggestion-photo/:id serve a foto', sugPhotoRes.ok && (sugPhotoRes.headers.get('content-type') || '').startsWith('image/'));
  const sup = await call('supportSuggestion', { id: suggestion.id });
  check('supportSuggestion soma 1 apoio', sup.suggestion.supports === 1);
  // Excluir sugestão só com login de administrador.
  let delSugBlocked = false;
  try { await call('deleteSuggestion', { id: suggestion.id }); } catch (e) { delSugBlocked = /administrador/i.test(e.message); }
  check('deleteSuggestion sem login é recusada', delSugBlocked);

  // 5. Página principal carrega
  const page = await fetch(`${BASE}/`);
  const html = await page.text();
  check('GET / serve a página', page.ok && html.includes('Bonito Transparente') && html.includes('Bonito Que Eu Quero'));
  check('página usa logo transparente PNG', html.includes('logo-bonito-transparente.png'));
  check('página tem campo de data e foto na sugestão', html.includes('name="suggestionDate"') && html.includes('f-suggestion-photo'));

  console.log(`\nResultado: ${passed} ok, ${failed} falhou(ram).`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('ERRO no teste:', e.message); process.exit(1); });
