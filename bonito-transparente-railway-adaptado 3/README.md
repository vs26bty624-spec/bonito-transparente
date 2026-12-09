# Bonito Transparente — versão adaptada para Railway + Postgres

**Projeto Railway:** Bonito Transparente (só esse nome, sem "Compartilhado", sem hífen)
**Banco:** Postgres da Railway (já criado e online)
**Endereço final:** `app.bonitotransparente.com.br` — DNS no registro.br, **só depois de testar** no domínio provisório
**Origem:** artefato fullstack `bonito-transparente-compartilhado` (Muse/Hatch, live v10). O artefato original **não foi alterado** e nada foi publicado a partir dele.

---

## O que é esta pasta

Uma **reimplementação standalone** do Bonito Transparente Compartilhado, pronta para deploy na Railway. O código original não pode ser subido verbatim (ver `docs/ADAPTACAO.md`): ele usa SQLite, `@hatch/space-sdk` e `ctx.db`/`ctx.blobs` da Hatch, e não tem servidor nem comando de start. Aqui tudo isso foi substituído:

| Original (Hatch) | Adaptado (esta pasta) |
|---|---|
| Drizzle SQLite | Driver `pg` direto, `DATABASE_URL` |
| `@hatch/space-sdk` (cliente RPC, `MapViewer`) | `fetch` para `POST /actions` + Leaflet/OpenStreetMap |
| `ctx.db` / `ctx.blobs` | Pool Postgres + foto em BYTEA no Postgres |
| Sem servidor / sem `start` | `server.js` (Node, escuta `$PORT`), `npm start` |
| Sem Dockerfile / railway.json | `Dockerfile` (node:20-slim) + `railway.json` com healthcheck `/health` |

**Fotos — decisão documentada:** a foto é guardada no próprio Postgres como BYTEA (`photo_data` + `photo_mime`, migration `0006`), servida por `GET /api/photo/:id`, limite 5 MB. É a opção mais simples e robusta aqui: não exige conta de object storage nem credencial nova, sobrevive a redeploys e restarts (diferente de arquivo em disco efêmero), e o volume de fotos de denúncias é pequeno. Se o volume crescer, a troca para object storage S3-compatível é isolada (só a leitura/escrita dessas duas colunas muda). Ver `docs/ADAPTACAO.md`.

**Mapa:** Leaflet + OpenStreetMap, centrado em Bonito (-21.1286, -56.4922, zoom 13), pins coloridos por categoria. Se o Leaflet não carregar, a página mostra o mapa estático `public/assets/bonito-mapa.png` (ilustrativo, gerado para este pacote — não é o mapa original do artefato).

**Logo:** `public/assets/logo-bonito-transparente.jpg` é a logo enviada pelo Breno (escudo com lupa e peixes, "Bonito" cinza / "Transparente" azul), usada no cabeçalho (80px no celular / 105px em telas maiores) e no rodapé (55px / 75px), sem moldura.

## Funcionalidades preservadas

- 7 categorias coloridas: buracos e vias, iluminação, limpeza, água e esgoto, trânsito, obras, outros
- Protocolos `BON-AAAAMMDD-NNN` (registros) e `QUERO-NNN` (sugestões)
- Status (5): Registrado, Em análise, Encaminhado, Em andamento, Resolvido — linha do tempo pública "Andamento do problema" com data/hora e "Por: nome (administrador)", contador de prazo de 30 dias que para em "Resolvido"
- Link por registro `?relato=<id>` (também `#relato-<id>`), "Copiar link" e "Compartilhar"
- "Encaminhar para Ouvidoria": destino editável, WhatsApp/e-mail com mensagem pré-preenchida (protocolo, título, bairro/rua, status e link). **Manual — nada é enviado automaticamente**, sem garantia de resposta
- Painel de administradores com contas individuais (nome + senha, Ativo/Inativo, adicionar, desativar/reativar, remover com confirmação, redefinir senha de outra conta, trocar a própria senha). Desativar/remover/redefinir encerra as sessões na hora; trocar a própria senha encerra as outras sessões
- "Bonito Que Eu Quero" verde (banda, formulário completo e botão "Publicar sugestão" em verde), botão "Apoiar", protocolo QUERO
- Contato do denunciante é guardado, mas **nunca** é devolvido nas listagens públicas
- Crédito "Uma criação do www.bonitotransparente.com.br" e nota de política de imagens no rodapé; sem menções à Prefeitura

## Ações da API

`POST /actions` com `{action, args, token}` — os mesmos 18 nomes do artefato original, mais 2 de apoio:

`addReport`, `listReports`, `getReport`, `getReportHistory`, `getReportPhotoUrl`, `addSuggestion`, `listSuggestions`, `supportSuggestion`, `updateReportStatus`, `getAdminStatus`, `setupAdminPassword`, `loginAdmin`, `verifyAdminSession`, `logoutAdmin`, `changeAdminPassword`, `listAdmins`, `addAdmin`, `setAdminActive`, `removeAdmin`, `resetAdminPassword`.

Senhas: `scrypt` com salt aleatório por conta. Sessões: token aleatório, validade 7 dias, guardado em `admin_sessions`.

## Testado (09/12/2026, Postgres 16 local)

- `npm run build` (checagem de arquivos + sintaxe) — ok
- Servidor sobe, aplica as 6 migrations em ordem (0001–0006), cria as 6 tabelas; restart não reaplica nada — ok
- `node scripts/test-flows.js` — **25 ok, 0 falhou**: registro com foto (protocolo BON, status Registrado, foto servida em `/api/photo/:id`), contato não exposto, status sem login recusado, primeira conta admin, login/sessão, mudança de status com atribuição na timeline, Encaminhado com destino, `getReport` (?relato), `listAdmins` sem hash/salt, adicionar/desativar/remover admin, logout, sugestão QUERO + apoio, página servida
- Teste extra de senhas: trocar a própria senha invalida as outras sessões; redefinir a senha de outra conta permite login com a nova — ok
- Leaflet (unpkg) e tiles OpenStreetMap acessíveis (HTTP 200) — ok
- **Não testado aqui:** build Docker (não há Docker nesta VM — a Railway faz o build com o `Dockerfile` incluído) e o deploy real na Railway (depende do repositório GitHub e da `DATABASE_URL` da Railway). O banco de teste local foi limpo (0 registros, 0 sugestões) e o servidor de teste foi parado.

## Deploy na Railway — passo a passo

### 1. Criar o repositório GitHub (falta fazer)
- Crie um repositório no GitHub (ex.: `bonito-transparente`) e suba **todo o conteúdo desta pasta** — inclusive `package-lock.json`, `Dockerfile`, `railway.json`, `migrations/` e `public/`.
- **Não** suba `.env` (não existe aqui) nem `node_modules/` (o Docker instala sozinho).

### 2. Criar o serviço na Railway (projeto "Bonito Transparente", Postgres já online)
- No projeto, **+ New → GitHub Repo** e escolha o repositório.
- A Railway detecta o `Dockerfile` e faz o build; o start é `node server.js`.

### 3. Variáveis de ambiente
No serviço do site, em **Variables**:
- `DATABASE_URL` — use **Reference** → Postgres → `DATABASE_URL` (**não cole a senha manualmente**).
- `NODE_ENV=production`
- `PORT` a Railway define sozinha; o servidor escuta em `$PORT`.

### 4. Migrations
O servidor aplica as migrations sozinho ao subir (tabela `schema_migrations`, em ordem 0001–0006). Se preferir aplicar manualmente antes: `DATABASE_URL=... node scripts/migrate.js`. Confira as 6 tabelas: `reports`, `report_status_history`, `suggestions`, `admin_auth` (legada), `admins`, `admin_sessions`.

### 5. Gerar o domínio provisório e testar
- No serviço, **Settings → Domains → Generate Domain** (algo como `bonito-transparente.up.railway.app`).
- Teste **antes** de mexer no DNS:
  1. A página abre (logo, mapa centrado em Bonito, categorias).
  2. Registrar um problema de teste (com foto) e confirmar que aparece na lista com protocolo BON.
  3. Criar uma sugestão em "Bonito Que Eu Quero" e confirmar o protocolo QUERO.
  4. Abrir o link `?relato=<id>` e confirmar que abre direto no registro.
  5. Na Área do administrador, criar a primeira conta, mudar o status e confirmar a linha do tempo ("Por: nome (administrador)") e o contador de 30 dias.
  6. Testar "Encaminhar para Ouvidoria" (WhatsApp/e-mail com a mensagem pré-preenchida).
  7. Confirmar que, sem login, não dá para mudar status.
  8. Apagar os registros de teste, se for o caso.

### 6. Apontar o endereço final — só depois do teste
- **Railway:** no serviço, **Settings → Domains → Custom Domain** → `app.bonitotransparente.com.br`. Anote o destino CNAME que a Railway mostrar.
- **registro.br:** no domínio `bonitotransparente.com.br` → DNS → adicione **somente**: tipo **CNAME**, nome **app**, destino o endereço da Railway.
- **Não mexa** no `www` (continua sendo o site atual) nem nos servidores de DNS.
- Aguarde a propagação (minutos a algumas horas) e o HTTPS automático da Railway.

### 7. Checklist final
- [ ] `app.bonitotransparente.com.br` abre com HTTPS
- [ ] Registro de teste aparece para todo mundo
- [ ] Status muda só com login de administrador
- [ ] Link por registro abre direto no registro
- [ ] "Bonito Que Eu Quero" recebe sugestões
- [ ] Primeira conta de administrador criada (a senha do Muse **não** foi migrada — crie a conta no primeiro acesso)

## Rodar localmente (opcional)

```bash
npm install
DATABASE_URL=postgres://usuario:senha@localhost:5432/banco PORT=3000 npm start
# testes: BASE_URL=http://localhost:3000 node scripts/test-flows.js
```

## Arquivos

| Arquivo | O que é |
|---|---|
| `server.js` | Servidor standalone (Node + `pg`): serve `public/` e despacha `POST /actions` |
| `public/` | Cliente (HTML/CSS/JS vanilla), logo e mapa estático de fallback |
| `migrations/0001–0005_*_pg.sql` | Migrations Postgres adaptadas do pacote anterior |
| `migrations/0006_add_photo_data_pg.sql` | Nova: colunas `photo_data`/`photo_mime` (fotos em BYTEA) |
| `scripts/migrate.js` | Aplica as migrations manualmente |
| `scripts/test-flows.js` | Teste ponta a ponta (25 checagens) |
| `scripts/build-check.js` | Checagem de build (`npm run build`) |
| `Dockerfile`, `railway.json`, `.env.example`, `.dockerignore` | Configuração de deploy |
| `docs/ADAPTACAO.md` | O que mudou em relação ao original e por quê |

**Não inventado:** nenhuma senha, token ou URL real. Nenhum endereço provisório da Railway (só existe depois do deploy). Banco novo começa vazio: 0 registros, 0 sugestões.
