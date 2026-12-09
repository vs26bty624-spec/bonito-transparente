# O que mudou em relação ao artefato original — e por quê

Origem: artefato fullstack `bonito-transparente-compartilhado` (Muse/Hatch, live v10, build `1593560b-ffbc-4510-ba9b-abb0f35819c6`, inspeção `58566452-6c0f-46cc-af99-6b7b64a2e1c3`). O artefato original **não foi alterado**; esta é uma cópia separada, reimplementada. O código-fonte original **não** foi copiado: artefatos fullstack do Muse não têm exportação de código (só o inventário, o schema e as ações documentados no pacote anterior foram usados como especificação — `../pacote-railway-bonito-transparente/docs/INVENTARIO.md`).

## Bloqueadores confirmados no original e a solução adotada

1. **Banco SQLite → Postgres.**
   Original: `drizzle-orm/sqlite-core`, migrations com `AUTOINCREMENT`/crases, sem `DATABASE_URL`.
   Adaptado: driver `pg` direto (sem ORM — menos uma camada para portar e depurar), `DATABASE_URL` da Railway via Reference. Migrations 0001–0005 reutilizadas do pacote anterior (tradução Postgres já verificada); 0006 é nova (fotos).

2. **`@hatch/space-sdk` como `file:/opt/hatch/...` → removido.**
   Original: cliente RPC via `@hatch/space-sdk/client`, `buildClient()`, `MapViewer`.
   Adaptado: `fetch` direto para `POST /actions {action, args, token}`; mapa com Leaflet 1.9.4 + OpenStreetMap (CDN, HTTP 200 verificado em 09/12/2026). Se o Leaflet falhar, fallback para `public/assets/bonito-mapa.png` (imagem ilustrativa gerada para este pacote; o mapa original do artefato não é exportável).

3. **Sem servidor standalone / sem `start` → `server.js`.**
   Original: só `build`/`build:server`/`build:client`; ações via `defineAction`/`Ctx` (`ctx.db`, `ctx.blobs`).
   Adaptado: servidor Node puro (`http` + `pg`, única dependência externa), serve `public/` e despacha `POST /actions` com os mesmos 18 nomes de ação, mais `getReport` e `getReportHistory` (o link `?relato=<id>` e a linha do tempo precisam deles; `listReports` já inclui o histórico). Escuta `$PORT` (Railway) e responde `/health` (healthcheck da Railway).

4. **Fotos via `ctx.blobs` → BYTEA no Postgres.**
   Decisão: `photo_data BYTEA` + `photo_mime TEXT`, servida por `GET /api/photo/:id`, limite 5 MB. Motivos: sem conta/credencial de object storage, sobrevive a redeploys (disco da Railway é efêmero), volume esperado é baixo. Alternativa futura (object storage S3-compatível) exigiria só trocar a leitura/escrita dessas colunas. `photo_blob_key` (0002) foi mantida por compatibilidade, sem uso.

5. **Auth admin reimplementada com as mesmas regras.**
   Original: `scrypt`? — o original guarda `salt`/`password_hash` por conta e sessões com `token`/`expires_at` (7 dias). Adaptado: `crypto.scryptSync` + salt aleatório, token aleatório de 32 bytes, validade 7 dias. Regras preservadas: só admin muda status/registra encaminhamento; desativar/remover/redefinir senha encerra as sessões na hora; trocar a própria senha encerra as outras sessões; cada mudança de status registra "Por: nome (administrador)". **A senha do Muse não foi migrada** (hash/salt nunca saem do banco atual): no banco novo, a primeira conta é criada no primeiro acesso (`setupAdminPassword`).

## O que foi reescrito do zero (cliente)

O cliente original (React 19 + TanStack Query + Tailwind, ~70 KB em `App.tsx`/`AdminPanel.tsx`) não é exportável, então a interface foi reescrita em HTML/CSS/JS vanilla, seguindo o comportamento documentado: mesmas seções, textos, categorias/cores, status, protocolos, contador de 30 dias, link por registro, Ouvidoria manual, painel de administradores e identidade (logo enviada pelo Breno, azul `#37b5fe`, cinza `#565656`, fundo branco, "Bonito Que Eu Quero" verde, logo 50%: cabeçalho 80px celular / 105px desktop, rodapé 55px / 75px, sem moldura). Diferenças visuais pontuais em relação ao original são possíveis — o comportamento e os dados são os mesmos.

## O que NÃO foi preservado / limitações conhecidas

- O mapa interativo original (MapViewer da Hatch) foi substituído por Leaflet/OSM; os tiles dependem de acesso à internet (o fallback estático cobre a falha).
- `created_at` volta do Postgres como string (BIGINT do `pg`); o cliente usa `new Date(ms)`, que aceita string numérica — comportamento verificado nos testes.
- Não há ORM nem `drizzle-kit`: as migrations são SQL puro, aplicadas pelo servidor na ordem e registradas em `schema_migrations`.
- Build Docker não foi executado nesta VM (sem Docker instalado); o `Dockerfile` é padrão (`node:20-slim`, `npm install`, `npm run build`, `node server.js`) e a Railway o executa no deploy.
