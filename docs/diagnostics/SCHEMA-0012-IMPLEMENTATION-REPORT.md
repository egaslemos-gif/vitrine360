# SCHEMA-0012 — Relatório de Implementação Local (Etapa 1)

**Data:** 2026-10-19
**Âmbito autorizado:** apenas implementação local da Etapa 1 (migração versionada `0012` para `devices.effective_playback_key`). **Etapa 2 (atomicidade da playlist) permanece BLOQUEADA.**
**Base:** `docs/diagnostics/SCHEMA-0012-ATOMICITY-REVIEW.md`
**Resultado dos testes:** **17/17 PASS** — `SCHEMA-0012-IMPLEMENTATION: PASS`

---

## 1. Ficheiros alterados

| Ficheiro | Estado | Conteúdo |
|---|---|---|
| `drizzle/0012_devices_effective_playback_key.sql` | **novo** (untracked) | `ALTER TABLE \`devices\` ADD \`effective_playback_key\` text;` — TEXT, nullable, sem default, sem índice, exactamente como definido em `src/db/schema.ts:174`. Comentários documentam o drift e apontam para o mecanismo de reconciliação. Aditiva; não reescreve migrações históricas. |
| `drizzle/meta/_journal.json` | **modificado** (único ficheiro rastreado alterado nesta etapa; o diff acumulado inclui também as entradas WIP 0010/0011 pré-existentes) | Acrescentada a entrada `{ "idx": 7, "version": "6", "when": 1790200000012, "tag": "0012_devices_effective_playback_key", "breakpoints": true }` **após** o idx 6 (`0011`), respeitando a convenção existente (`version: "6"`, `breakpoints: true`) e a ordenação dos artefactos WIP `0010` (when 1790000000010) / `0011` (when 1790100000011). Sequência final de `when` estritamente crescente: `…000009 < …000010 < …000011 < 1790200000012`. |
| `scripts/migrate-0012-reconcile.ts` | **novo** (untracked) | Mecanismo explícito e seguro de reconciliação (ver §3). |
| `scripts/test-schema-0012-implementation.ts` | **novo** (untracked) | Bateria master + 4 fases-filhas, cada uma numa SQLite temporária isolada (`%TEMP%\v360-s12i-*`, removidas no fim). |

**Não alterados (conforme guardrails):** `addPlaylistItem`, `bumpPlaylistVersion`, lógica de transacções, `src/db/client.ts`, migrações `0000`–`0011`, nenhum ficheiro de produção.

## 2. A migração

```sql
ALTER TABLE `devices` ADD `effective_playback_key` text;
```

A coluna já existia no schema (`src/db/schema.ts:174`, `text("effective_playback_key")`) e é escrita por `bumpPlaylistVersion`, `devices.ts`, `device-groups.ts`, `schedules.ts` e `manifest.ts`, mas nunca tinha migração versionada — os ambientes convergiram via `db:push` + `ensureSchema()`. A `0012` fecha esse drift de forma aditiva.

## 3. Mecanismo de reconciliação (`scripts/migrate-0012-reconcile.ts`)

Motivação: em ambientes onde `ensureSchema()` já adicionou a coluna, uma migração repetida falharia com `duplicate column`; simplesmente "verificar se a coluna existe e marcar" arriscaria marcar como concluída uma migração cuja estrutura não foi verificada. O reconciliador implementa, em SQLite local (`file:` apenas; recusa URLs remotas sem `--allow-remote`):

1. **Verificação de pré-requisitos:** antes de marcar qualquer coisa, verifica sentinelas de **todas** as migrações journaladas (0000: `activity_logs`, `contents`, `devices`, `playlists`, `playlist_items`, `users`; 0001: `tenants`; 0002: `schedule_targets`; 0008–0011: respectivas tabelas). Isto porque o runner drizzle aplica apenas migrações com `when >` último `created_at` — marcar 0012 faz o runner tratar as anteriores como aplicadas.
2. **Coluna ausente:** aplica o SQL do ficheiro `0012` e re-verifica a definição.
3. **Coluna presente:** verifica a definição exacta via `PRAGMA table_info(devices)` — tipo `TEXT`, `notnull = 0`, sem default, `pk = 0` — e ausência de índice sobre a coluna. Só marca se tudo corresponder.
4. **Definição inesperada:** **falha explícita** (exit 1) com diagnóstico campo-a-campo; **nada é marcado** e a coluna não é tocada.
5. **Já marcada** (`created_at ≥ when(0012)`): re-verifica a coluna e sai 0 (idempotente).
6. **Marcação fiel ao runner:** `hash = sha256(conteúdo utf8 do .sql)`, `created_at = when`, na tabela `__drizzle_migrations` — pelo que um `migrate()` posterior é no-op limpo.

## 4. Comportamento por cenário (testes executados)

Executor: `node --import tsx scripts/test-schema-0012-implementation.ts` (master spawna 4 fases-filhas, cada uma com `DATABASE_URL=file:` temporário, `DATABASE_AUTH_TOKEN=""`, sem tocar em `.env.local`).

### FRESH — base SQLite nova
- Runner **real** `migrate()` de `drizzle-orm/libsql/migrator` sobre a pasta `drizzle/` aplica toda a sequência journalada, incluindo `0012`.
- Coluna criada com definição exacta: `{type:"TEXT", notnull:0, dflt_value:null, pk:0}`.
- `__drizzle_migrations` com 8 marcas; última = `1790200000012`.
- `migrate()` repetido é **no-op** (sem `duplicate column`, sem marcas extra).
- **Regressão `ensureSchema()`** sobre a BD migrada: corre sem erro (tolerante a coluna já existente).

### LEGACY — base existente anterior à coluna (0000–0011 + seed)
- `reconcile` exit 0: aplica a coluna, verifica, marca as 8 entradas.
- **Dados preservados:** seed intacto (1 tenant, 1 user, 1 playlist, 1 content, 1 item, 1 device).
- `migrate()` posterior: no-op. 2.ª execução do reconcile: "já marcada", exit 0.

### ENSURE — base com a coluna já criada por `ensureSchema()`
- `ensureSchema()` real cria a coluna primeiro; `reconcile` exit 0 sem `duplicate column`, detecta a coluna, verifica a definição e marca.
- **Dados preservados** (device `d1`, `manifest_version=5`); `migrate()` posterior no-op; `ensureSchema()` continua funcional após reconcile (regressão).

### WRONGDEF — coluna com definição inesperada
- BD criada com `effective_playback_key INTEGER NOT NULL DEFAULT '0'`.
- `reconcile` **falha explicitamente**: `tipo=INTEGER (esperado TEXT); notnull=1; default='0'` com o `PRAGMA` observado no diagnóstico.
- **Sem marcação falsa:** `__drizzle_migrations` fica a zero; coluna permanece `INTEGER`; 2.ª execução continua a falhar (sem marcas parciais).

### Resumo

```
PASS  FRESH: migrate() aplica sequência journalada incl. 0012 — TEXT/nullable/sem default
PASS  FRESH: __drizzle_migrations com 8 marcas; última = when(0012)
PASS  FRESH: migrate() repetido é no-op
PASS  FRESH: [bloqueio documentado] memberships ausente em BD migrate-only (ver §5)
PASS  FRESH: ensureSchema() sobre BD migrada (regressão)
PASS  LEGACY: reconcile exit 0 em BD anterior à coluna
PASS  LEGACY: dados preservados (seed completo)
PASS  LEGACY: coluna aplicada/verificada; 8 marcas
PASS  LEGACY: migrate() após reconcile é no-op
PASS  LEGACY: reconcile 2ª vez → já marcada, exit 0
PASS  ENSURE: reconcile exit 0 sobre coluna criada por ensureSchema()
PASS  ENSURE: dados preservados + 8 marcas
PASS  ENSURE: migrate() após reconcile é no-op
PASS  ENSURE: ensureSchema() funcional após reconcile (regressão)
PASS  WRONGDEF: reconcile FALHA explicitamente com diagnóstico
PASS  WRONGDEF: nada marcado; coluna intocada
PASS  WRONGDEF: 2ª execução continua a falhar
SCHEMA-0012-IMPLEMENTATION: PASS
```

## 5. Limitações e bloqueios conhecidos

1. **Bloqueio do journal histórico (mantido, não corrigido):** o journal salta `0003`–`0007` (ficheiros rastreados mas não journalados) e só existem snapshots para `0000`–`0002`. Consequência, verificada no teste FRESH: uma BD **migrate-only não fica utilizável** — p. ex. `memberships` (criada em `0005`) fica ausente. Conforme instruído, o histórico **não foi corrigido silenciosamente**; o bloqueio fica documentado e a `0012` foi adicionalmente testada de forma isolada via reconciliador (LEGACY/ENSURE). O caminho real de provisionamento continua a ser `db:push` + `ensureSchema()`, com o reconciliador a alinhar as marcas.
2. **Snapshot `meta/0012_snapshot.json` não gerado:** a cadeia de snapshots só cobre `0000`–`0002`; gerar um snapshot isolado de `0012` criaria uma cadeia inconsistente. A `0012` foi journalada na mesma convenção das WIP `0010`/`0011`, que também não têm snapshots. Regenerar snapshots é trabalho para uma etapa futura autorizada.
3. **Hash sensível a line-endings:** o hash da marca é sha256 do ficheiro tal como lido em disco; checkouts com CRLF/LF diferentes produzem hashes diferentes (o runner drizzle usa o hash apenas informativamente — a ordem é por `created_at`).
4. **Turso remota não testada:** por guardrail, nada foi aplicado fora de SQLite `file:` local; o reconciliador recusa URLs remotas sem `--allow-remote` explícito.
5. **`ensureSchema()` mantém o seu backstop da coluna** (idempotente) — não foi alterado nesta etapa; a coexistência é segura em qualquer ordem (provas FRESH e ENSURE).

## 6. Estado Git final e preservação do WIP

- **HEAD:** `9d4ee96 fix(oauth): enforce authorized origins and safe callbacks` — inalterado.
- **Branch:** `main...origin/main [ahead 1]` — inalterado. **Sem commit, push, staging ou deployment.**
- **Staged:** 0 ficheiros.
- **Único ficheiro rastreado modificado nesta etapa:** `drizzle/meta/_journal.json` (diff acumulado no worktree: +21 linhas = entradas WIP 0010/0011 pré-existentes + nova 0012).
- **Novos untracked desta etapa:** `drizzle/0012_devices_effective_playback_key.sql`, `scripts/migrate-0012-reconcile.ts`, `scripts/test-schema-0012-implementation.ts`, este relatório.
- **WIP integralmente preservado:** todas as modificações e untracked pré-existentes (Drive multi-tenant, PLAYER-PRO, proof-of-play, OAuth, `.env.example`, `.gitignore`, artefactos `.next`) permanecem como estavam.
- **Cleanup:** nenhum directório temporário `v360-s12i-*` residual em `%TEMP%`; nenhuma BD de teste fora dos temporários; `.env.local` (serviços remotos) nunca carregado — todos os testes correram com overrides `file:` locais.
- **Disco:** nenhuma escrita em `scratch/` nem noutros artefactos preservados.

## 7. Paragem

Implementação local concluída e verificada. **Parado aqui.** A Etapa 2 (atomicidade de `addPlaylistItem`/`bumpPlaylistVersion`) continua **bloqueada** até nova autorização explícita.
