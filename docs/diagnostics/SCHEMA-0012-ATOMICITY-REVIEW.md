# SCHEMA-0012 & ATOMICIDADE DA PLAYLIST — Revisão Técnica Validada

**Data:** 2026-10-19 · **Âmbito:** proposta validada para `devices.effective_playback_key` (migração 0012) e atomicidade de `addPlaylistItem` · **Sem edição de código, sem aplicação de migrações, sem staging/commit**

Legenda: **[FACTO]** confirmado por inspecção/teste · **[HIPÓTESE]** inferência não verificada · **[PROPOSTA]** recomendação a aprovar.

---

## 1. Estado Git

| | Início | Fim |
|---|---|---|
| Branch | `main` (ahead 1 de origin/main) | idem |
| HEAD | `9d4ee96 fix(oauth): enforce authorized origins and safe callbacks` | idem |
| Staged | 0 ficheiros | 0 ficheiros |
| Alterações locais / untracked | preservadas integralmente (inclui WIP Drive-MT, PLAYER-PRO, `0010`/`0011` e artefactos de laboratório) | idem |

Único artefacto novo desta fase: `scripts/test-schema-0012-atomicity-review.ts` (untracked, laboratório) e este relatório.

---

## 2. Migrações e journal

### 2.1 Estado exacto de `0003`–`0007` — [FACTO]

| Item | Estado |
|---|---|
| Ficheiros `0003`–`0007`.sql | Existem no disco e **rastreados em HEAD** |
| Journal em HEAD (`_journal.json`) | Entradas idx 0–4 = `0000, 0001, 0002, 0008, 0009` — **`0003`–`0007` ausentes** (salto numerado, não ficheiros em falta) |
| Journal em worktree (modificado, não commitado) | Acrescenta idx 5 = `0010`, idx 6 = `0011` |
| Snapshots (`drizzle/meta/`) | **Só `0000`–`0002`** — não existem snapshots para `0008`–`0011`, apesar de journalados |
| Conteúdo não-journalado | `0003` `devices.pairing_client_id`+índice · `0004` `playlist_items.fit_mode` · `0005` `memberships`+`user_identities` · `0006` `platform_assignments` · `0007` família entitlements |

**Convenção documentada pelo próprio projecto** [FACTO]: os comentários de `0007` e `0008` registam *"journal ends at 0002 while 0003–0006/0007 SQL files exist (ensureSchema is the runtime path)… continues numbering… Do not rewrite historical migrations"*. A convenção é: **não reescrever histórico; novas migrações continuam a numeração e SÃO journaladas**.

### 2.2 `0012` é o próximo identificador seguro — [FACTO]

- Disco: `0000`–`0011`; journal worktree termina em idx 6 (`0011`, `when: 1790100000011`).
- `0012` com entrada journal idx 7 e `when > 1790100000011` é coerente com a convenção (precedente directo: `0007` não-journalado → `0008` journalado).
- ⚠️ Dependência de ordenação: `0010`/`0011` estão **untracked** e o próprio `0011` se declara *"PROPOSED ONLY"*. Se `0012` for commitado **antes** de `0010`/`0011`, o journal commitado ficaria `…0009, 0012` — funcional para `migrate`, mas com lacuna numérica visível. Recomendação de sequência: `0010`/`0011` primeiro, ou aceitar a lacuna conscientemente.
- ⚠️ Risco `drizzle-kit generate` [FACTO]: como o último snapshot é `0002`, um `generate` futuro difaria a partir do estado 0002 e tentaria recriar objectos de `0003`–`0011` numa única migração gigante. Mitigação: gerar snapshot de baseline (fora desta fase) antes de qualquer `generate`.

### 2.3 Definição exacta da coluna — [FACTO]

`src/db/schema.ts:174`: `effectivePlaybackKey: text("effective_playback_key")` — comentário: fingerprint do playback efectivo publicado via Sync.

| Propriedade | Valor | Verificação |
|---|---|---|
| Tipo | `TEXT` | PRAGMA (PA): `type=TEXT` |
| Nulabilidade | nullable | PRAGMA: `notnull=0` |
| Default | nenhum | PRAGMA: `dflt_value=null` |
| Índice | nenhum | `index_list`/`index_info`: sem ocorrência |
| Escritores | `bumpPlaylistVersion` (playlists.ts:375), `devices.ts` ×2, `device-groups.ts`, `schedules.ts`, `manifest.ts` (sync) | grep |
| Leitores | `manifest.ts` (compare `storedKey !== key` → re-publica) | grep |

### 2.4 Definição proposta para `0012` — [PROPOSTA]

```sql
-- drizzle/0012_devices_effective_playback_key.sql
ALTER TABLE devices ADD COLUMN effective_playback_key text;
```

+ entrada journal: `{ "idx": 7, "version": "6", "when": <ts > 1790100000011>, "tag": "0012_devices_effective_playback_key", "breakpoints": true }`.

- Segurança em **BD nova**: verificado (PA) — aplica, definição exacta, `bumpPlaylistVersion` funciona sem `ensureSchema`.
- Segurança em **BD existente sem a coluna**: verificado (PB1) — dados preservados (contagens idênticas; linhas antigas com `NULL` na coluna nova).
- **BD existente COM a coluna** (provisionada via `ensureSchema` — ex.: Staging/Production): **a migração FALHA** com `SQLITE_ERROR: duplicate column name` (PB2, verificado). SQLite não suporta `ADD COLUMN IF NOT EXISTS`. Opções:
  - **(a) [PROPOSTA recomendada]** manter o SQL puro (consistente com `0003`/`0004`) e, nos ambientes que já têm a coluna, **marcar 0012 como aplicada** inserindo o hash na tabela `__drizzle_migrations` (passo operacional documentado, uma vez por ambiente);
  - (b) SQL condicional via verificação prévia — não expressável em SQLite puro dentro do formato drizzle.
- `ensureSchema()` torna a aplicação efectiva independente: mesmo que a marcação atrase, o runtime converge (ver 2.5).

### 2.5 `ensureSchema()` como backstop — [FACTO] + análise

`ensureSchema()` (`src/db/client.ts:35`, lazy, memoizada, chamada por ≥29 pontos de serviço — auth, members, playlists:130, pop, tenant-storage…) cobre **todo** o conteúdo de `0004`–`0011` **mais** a coluna proposta em 0012, tudo idempotente (`IF NOT EXISTS` / tolerância a "duplicate column"; PB2: 2ª execução sem erro).

**Pode permanecer como backstop sem criar divergência?** Sim, com duas ressalvas:
1. **[FACTO] Lacuna estrutural**: `ensureSchema` **não** cobre `0003` (`pairing_client_id` + índice, presentes em `schema.ts:154,193`). Uma BD provisionada só por journal-migrate + ensureSchema ficaria sem essa coluna/índice. Hoje nenhum ambiente depende disso porque foram provisionados por `db:push` (que usa `schema.ts` completo). Documentar como dívida separada de 0012.
2. **Divergência de caminho** [FACTO]: não existe script `db:migrate` em `package.json` — `drizzle-kit migrate` **não é hoje um mecanismo operacional**; o caminho real é `db:push` + `ensureSchema`. Adoptar 0012 como migração versionada implica decidir se `migrate` passa a ser caminho oficial para ambientes novos, ou se 0012 é primariamente um artefacto de versionamento/documentação cuja aplicação efectiva continua a ser `ensureSchema`.

### 2.6 Bloqueio journal-only (demonstrado, P0) — [FACTO]

BD migrada **apenas** pelo journal (0000–0002, 0008–0011) carece de: `pairing_client_id`, `effective_playback_key`, `fit_mode`, `memberships`, `user_identities`, `platform_assignments`, `entitlement_definitions`, `tenant_plans`. Ou seja: **`drizzle-kit migrate` sozinho não provisiona uma BD utilizável** (sem `memberships`, o login falha). Conforme instruído, o bloqueio fica documentado — sem contorno nem alteração de ficheiros históricos.

---

## 3. Atomicidade de `addPlaylistItem`

### 3.1 Estrutura actual — [FACTO]

`addPlaylistItem` (playlists.ts:151–213): SELECT playlist → SELECT content → SELECT `max(position)` → **INSERT `playlist_items`** → **`bumpPlaylistVersion`** (UPDATE playlists.version+1; para cada device ligado UPDATE `manifest_version+1, effectivePlaybackKey=null`; WIP PLAYER-PRO: `enqueueDeviceCommand` FORCE_SYNC, try/catch tolerante) → `logActivity`. Tudo no singleton `db` partilhado, **sem transacção**. O mesmo padrão repete-se em `updatePlaylistDetails`, `reorderPlaylistItems`, `removePlaylistItem`, `updatePlaylistItem`.

### 3.2 Cenário de falha — confirmado (PC1) [FACTO]

BD sem a coluna → INSERT persiste → bump falha no SELECT de `devices` → excepção sobe → **linha órfã em `playlist_items`** e **auditoria não registada** (estado BD ≠ auditoria). A UI (fix B) mostraria erro mas o item apareceria após reload.

### 3.3 A infra-estrutura de transacção existe — [FACTO]

`db/client.ts:343-383`: `db.transaction()` drizzle/libsql (BEGIN IMMEDIATE), tipo `AllocationTx`, e padrão já em produção (`withTenantAllocationLock` para quota+alocação de media). **Mas** as funções de playlist não aceitam handle `tx`.

### 3.4 Wrap externo NÃO é solução — provado (PC2) [FACTO]

`db.transaction(() => addPlaylistItem(...))`:
- **PC2a** (BD sem coluna): INSERT interno falha `SQLITE_BUSY: database is locked` → rollback; sem órfão, mas operação **sempre impossível**.
- **PC2b** (BD completa 0000–0012): falha **igualmente** com `SQLITE_BUSY` → a causa é a **ligação**, não o schema: a transacção interactiva retém o write-lock na sua conexão; as queries internas usam a conexão principal do singleton e bloqueiam.
- **[HIPÓTESE]** Em Turso remota (libsql HTTP) o wrap externo falharia "aberto": writes internos fora do stream interactivo → auto-commit → órfão persistiria. Não verificado (guardrails proíbem remoto); a conclusão prática é idêntica: **é obrigatório passar o handle `tx` para dentro**.

### 3.5 Desenho recomendado — [PROPOSTA] (não implementado)

Alteração mínima, espelhando o padrão `AllocationTx` existente:

1. `bumpPlaylistVersion(playlistId, tenantId?, tx?)` — aceitar handle opcional (default `db`); usar `tx ?? db` em todos os statements.
2. `addPlaylistItem`: embrulhar **SELECT max(position) → INSERT → bump** num único `db.transaction(async tx => …)`; o `max(position)` **dentro** da transacção elimina também a race de posições duplicadas em adds concorrentes (BEGIN IMMEDIATE serializa escritores).
3. Manter **fora** da transacção: `logActivity` (auditoria de facto consumado; falha de auditoria não deve anular a mutação — comportamento actual) e a fase de leitura playlist/content (pode ir dentro sem custo; decisão estética).
4. `enqueueDeviceCommand` (WIP PLAYER-PRO): insert na mesma BD, tolerado a falhas por design — manter try/catch interno; se correr dentro da tx, um rollback descarta também os comandos (consistente: sem bump, sem hint).
5. Replicar o mesmo envelope em `reorderPlaylistItems`, `removePlaylistItem`, `updatePlaylistItem`, `updatePlaylistDetails` (mesmo risco de órfão/inconsistência) — fase separada se se quiser limitar o blast-radius do primeiro PR.
6. Efeitos externos não revertíveis: **nenhum** — todas as escritas são na mesma BD; não há chamadas R2/Drive/rede neste fluxo.

**Mecânica validada (PC3)** [FACTO]: sequência `tx.insert(playlist_items)` + `tx.update(playlists)` + `tx.update(devices … effectivePlaybackKey)` com falha no último statement → **rollback completo** (sem órfão, `version` intacta).

---

## 4. Testes executados (SQLite temporária, sem `.env.local`, sem remoto)

`scripts/test-schema-0012-atomicity-review.ts` — master + 8 filhos, cada um com BD temporária própria (removida no fim). **33/33 PASS.**

| Fase | Cenário (§4 do pedido) | Resultado-chave |
|---|---|---|
| P0 | Bloqueio journal-only | 8 objectos ausentes confirmados; 4 tabelas journaladas presentes |
| PA | A. Base nova (0000–0011+0012) | coluna `TEXT`/nullable/sem default/sem índice; `bumpPlaylistVersion` real OK **sem** `ensureSchema` (version 0→1, manifest 5→6) |
| PB1 | B. Base existente sem coluna → só 0012 | contagens/valores preservados; coluna NULL nas linhas antigas |
| PB2 | B′. Base existente COM coluna (via ensureSchema real) | 0012 falha `duplicate column` → exige marcação operacional; ensureSchema idempotente |
| PC1 | C. Falha controlada — estado actual | órfão persistido; auditoria ausente |
| PC2 | C′. Wrap externo como "solução" | `SQLITE_BUSY` fail-closed (com e sem coluna) → não é solução; handle `tx` obrigatória |
| PC3 | C″. Padrão proposto (mecânica tx real) | rollback total; sem órfão |
| PD | D. Sucesso — serviço real ×2 | ids persistidos; posições 0,1,2; version=2; device manifest=7 & epk=NULL; auditoria ×2 |

## 5. Limitações e riscos

- **Turso remota não testada** (guardrails): comportamento transaccional libsql/HTTP inferido, não verificado (3.4 HIPÓTESE). A transacção interactiva é já usada pelo projecto em produção (`withTenantAllocationLock`), o que reduz o risco.
- **Codec/coluna**: `effective_playback_key` é escrita também por `devices.ts`, `device-groups.ts`, `schedules.ts` e `manifest.ts` — todos beneficiam de 0012, mas só o caminho de playlist foi exercitado.
- `0010`/`0011` untracked: ordenação de commit de 0012 (2.2) é decisão de staging.
- `drizzle-kit generate` futuro está em risco de diff gigante por falta de snapshots pós-0002 (2.2) — dívida separada.
- PC3/PC2 são provas de **mecânica** do desenho proposto, não do código final (que não foi escrito, conforme guardrails).
- `ensureSchema` não cobre `0003` (`pairing_client_id`) — lacuna independente de 0012.

## 6. Plano de implementação em etapas — [PROPOSTA]

1. **Etapa 1 (schema):** commit de `0010`/`0011` (se aprovados) → criar `drizzle/0012_devices_effective_playback_key.sql` + entrada journal idx 7 + snapshot 0012 (regenerar baseline). Em ambientes existentes: marcar 0012 como aplicada em `__drizzle_migrations` (a coluna já existe via `ensureSchema`); em ambientes novos: `migrate` aplica-a directamente.
2. **Etapa 2 (atomicidade, PR separado):** refactor `addPlaylistItem` + `bumpPlaylistVersion` com handle `tx` (desenho 3.5), teste de regressão: repetir PC1→esperado sem órfão; PD intacto.
3. **Etapa 3 (generalização):** mesmo envelope nas restantes mutações de playlist; decidir inclusão de `enqueueDeviceCommand` dentro da tx.
4. **Etapa 4 (higiene, separado):** snapshots 0003–0011 / baseline generate; cobrir `pairing_client_id` em `ensureSchema` **ou** journalar 0003–0007 como migrações "de arquivo" (decisão de governança — a convenção actual diz não reescrever histórico); criar script `db:migrate` se `migrate` passar a ser caminho oficial.

---

**Condição de paragem cumprida:** nenhum código editado, nenhuma migração aplicada, nenhum staging/commit. Aguardo autorização explícita para a Etapa 1 ou 2.
