# PLAYLIST-ATOMICITY — Relatório de Implementação Local (Etapa 2)

**Data:** 2026-10-19
**Âmbito autorizado:** apenas atomicidade da operação de **adição de itens à playlist** (`addPlaylistItem`). Sem commit/push, sem deployment, sem migrações remotas, sem `db:push`, sem correcções A/B/C de conteúdo/UI/player.
**Base:** desenho validado em `docs/diagnostics/SCHEMA-0012-ATOMICITY-REVIEW.md` (PC1–PC3).
**Resultado dos testes:** **22/22 PASS** — `PLAYLIST-ATOMICITY: PASS`

---

## 1. Ficheiros alterados

| Ficheiro | Estado | Alteração |
|---|---|---|
| `src/services/playlists.ts` | **modificado** | (a) mutex por playlist `withPlaylistMutationLock` (padrão idêntico a `withTenantAllocationLock`); (b) `addPlaylistItem` reescrito para executar verificações de tenant, cálculo de posição, inserção, bump de versão e auditoria **numa única transacção** com o handle `tx`; (c) `bumpPlaylistVersion` aceita `tx?` opcional e retorna `{ newVersion, pendingSyncHints }`. |
| `src/services/activity-log.ts` | **modificado** | `logActivity(params, tx?)` — segundo parâmetro opcional; sem `tx` comportamento idêntico ao anterior (insert na ligação principal). Todos os call sites existentes (10+ serviços) permanecem válidos sem alteração. |
| `scripts/test-playlist-atomicity.ts` | **novo** (untracked) | Bateria T1–T7 de integração contra as funções reais. |
| `docs/diagnostics/PLAYLIST-ATOMICITY-IMPLEMENTATION-REPORT.md` | **novo** (untracked) | Este relatório. |

**Não alterados (conforme autorização):** `reorderPlaylistItems`, `removePlaylistItem`, `updatePlaylistItem`, `updatePlaylistDetails`, `createPlaylist`, `duplicatePlaylist`, `deletePlaylist` (chamam `bumpPlaylistVersion` sem `tx` — caminho histórico, coberto por regressão T7); `enqueueDeviceCommand` e restantes serviços; journal e migrações (incl. `0003`–`0007` — não corrigido); nenhuma rota/Server Action/UI.

## 2. Desenho transaccional final

```
addPlaylistItem(params)
│  transition validada (puro, fora da tx) + id gerado
└─ withPlaylistMutationLock(playlistId)          ← mutex em processo
   └─ db.transaction(async (tx) => {…})          ← BEGIN IMMEDIATE (libsql)
      ├─ SELECT playlists  (id + tenant_id)  via tx → "Playlist not found"
      ├─ SELECT contents   (id + tenant_id)  via tx → "Content not found"
      ├─ SELECT max(position)                via tx
      ├─ INSERT playlist_items (position = max+1)  via tx
      ├─ bumpPlaylistVersion(playlistId, tenantId, tx)
      │   ├─ UPDATE playlists version+1, updated_at          via tx
      │   ├─ UPDATE devices manifest_version+1,              via tx
      │   │          effective_playback_key=NULL, updated_at
      │   └─ devices ACTIVE → hint FORCE_SYNC NÃO enfileirado aqui;
      │      devolvido em pendingSyncHints (diferido pós-commit)
      └─ logActivity(playlist.item_added, tx)   ← auditoria na mesma tx
   └─ pós-commit: para cada pendingSyncHint → enqueueDeviceCommand(hint)
      com try/catch (semântica "never fail" preservada)
```

**Porque BEGIN IMMEDIATE:** verificado no código do `@libsql/client` instalado — `client.transaction()` usa `mode = "write"` → `"BEGIN IMMEDIATE"` (`node_modules/@libsql/core/lib-cjs/util.js:6-19`, `sqlite3.js:346`), adquirindo o lock de escrita no início da transacção numa ligação dedicada do pool.

**Evitar corrida na posição (duas camadas):**
1. **Em processo:** o mutex por playlist serializa adições concorrentes neste Node — o `max(position)+1` nunca corre em paralelo para a mesma playlist (T4 prova: 5 adições paralelas → posições 2..6 únicas).
2. **Entre processos/ligações:** o BEGIN IMMEDIATE serializa escritores na base de dados; o perdedor recebe `SQLITE_BUSY` **antes de qualquer escrita** — falha controlada, sem estado parcial, segura para retry (limitação documentada em §5).

**Propagação do handle:** dentro da transacção, **todas** as queries (verificações, max, insert, updates de bump, auditoria) usam `tx`. Nenhuma usa a ligação principal — elimina a classe de falha `SQLITE_BUSY` provada em PC2a/b. `enqueueDeviceCommand` (usa a ligação principal e várias queries próprias) **não** foi chamado dentro da tx; os hints são diferidos para pós-commit.

**Retrocompatibilidade de `bumpPlaylistVersion`:** sem `tx` comporta-se exactamente como antes (enqueue imediato best-effort); o valor de retorno era `void` e nenhum caller o usava — o novo retorno `{ newVersion, pendingSyncHints }` é ignorado com segurança pelos 4 call sites existentes (verificado por T7b/c/d/e e T7g).

## 3. Semântica de auditoria (`logActivity`)

Definida e documentada no próprio ficheiro (`src/services/activity-log.ts`):

- **Com `tx`:** auditoria **ATÓMICA** com a alteração — commitam juntas, fazem rollback juntas. É o caso de `playlist.item_added` a partir desta etapa (T2c/T3b/T6 provam: falhas não deixam linhas de auditoria).
- **Sem `tx`** (todas as outras operações, incl. as restantes de playlist): auditoria em **melhor-esforço**, escrita após a alteração na ligação principal. **Pode divergir**: alteração commitada sem linha de auditoria se o processo falhar entre as duas escritas (ou vice-versa na prática impossível de observar, mas o inverso — auditoria sem alteração — não ocorre porque a escrita da auditoria é posterior). **Recuperação:** reconciliação por inspecção — cada linha de auditoria regista `resource`/`resourceId`/`metadata`; comparar `activity_logs` com o estado actual (`playlists.version`, `playlist_items`) permite detectar e reemitir eventos em falta. Não existe mecanismo automático de reconciliação nesta etapa.
- **Não se afirma atomicidade total do sistema de auditoria** — apenas de `playlist.item_added`. A extensão às restantes operações fica para etapa futura autorizada.
- **Hints FORCE_SYNC** (pós-commit): perda possível entre commit e enqueue (crash) ou por falha do enqueue (capturada). **Não é divergência de dados** — o hint é uma optimização; o player converge pelo poll de versão do manifest e por bumps subsequentes.

## 4. Testes executados e resultados

**Tipo:** testes de **integração** — invocam as funções reais de `src/services/playlists.ts` e toda a cadeia real (`bumpPlaylistVersion`, `logActivity`, `enqueueDeviceCommand`, `db.transaction` do drizzle/libsql) contra SQLite temporária com **schema completo** (migrações `0000`–`0012` aplicadas em ordem + `ensureSchema()` para as tabelas self-heal). A injecção de falhas é feita na camada SQLite (**triggers `RAISE(ABORT)`**), nunca por mock ou reimplementação das funções testadas. **Sem testes unitários novos:** a Etapa 2 não introduziu lógica pura nova (apenas propagação de handle + mutex); o domínio puro (`TRANSITIONS`, etc.) já tem cobertura.

Executor: `node --import tsx scripts/test-playlist-atomicity.ts` (env overrides `file:` locais; `.env.local` nunca carregado).

| # | Cenário | Prova | Resultado |
|---|---|---|---|
| T1a–e | **Sucesso** | item pos 0/1, versão 1→2, `manifest_version` 5→7, `effective_playback_key` limpo, auditoria, hint FORCE_SYNC pós-commit na inbox com `correlationId playlist:pl1:v1` | PASS (5 checks) |
| T2a–c | **Falha em `bumpPlaylistVersion`** (trigger aborta `UPDATE playlists`) | erro propaga com causa `forced bump failure` na query real; **rollback total**: item ausente, posições `[0,1]`, versão 2, auditoria inalterada, `manifest_version` inalterado | PASS (3 checks) |
| T3a–b | **Falha de inserção** (trigger aborta `INSERT playlist_items`) | erro propaga; **nenhuma alteração parcial** (versão/auditoria/devices intactos — bump nunca correu) | PASS (2 checks) |
| T4 | **Concorrência** | `Promise.all` de 5 `addPlaylistItem` reais na mesma playlist → ids únicos, posições exactamente `[0..6]`, versão 7 (=2+5, sem lost update), 5 linhas de auditoria | PASS |
| T5a–c | **Isolamento de tenant** | tenant B em playlist de A → `Playlist not found`; conteúdo de B em playlist de A → `Content not found`; B opera normalmente na sua playlist; pl1 intacta | PASS (3 checks) |
| T6 | **Auditoria** | 8 linhas `playlist.item_added` = 8 sucessos; 4 tentativas falhadas (T2/T3/T5a/T5b) deixaram **zero** linhas — atómica com a alteração | PASS |
| T7a–g | **Regressão** | `createPlaylist`, `listPlaylists`, `getPlaylistWithItems` (ordem), `updatePlaylistDetails`, `reorderPlaylistItems` (inversão real), `updatePlaylistItem` (duration/transition/fitMode/active), `removePlaylistItem`, `duplicatePlaylist`+`deletePlaylist`, e `bumpPlaylistVersion` directo **sem tx** (caminho histórico: enqueue imediato, retorno novo correcto) | PASS (7 checks) |

**Total: 22/22 PASS** (2 execuções consecutivas, determinístico).

**Typecheck:** `npx tsc --noEmit` — **zero erros** nos ficheiros da Etapa 2. Os 12 erros reportados são **pré-existentes** em scripts de fases anteriores (`test-schema-drift-*.ts` ×10, `migrate-0012-reconcile.ts` ×1, `test-offline-video-real.ts` ×1), de natureza type-only (casts), sem impacto de runtime; não corrigidos por estarem fora do âmbito autorizado.

## 5. Riscos e limitações

1. **Contenção cross-processo:** dois processos Node a adicionar itens à mesma playlist em simultâneo → o perdedor recebe `SQLITE_BUSY` no BEGIN IMMEDIATE (falha controlada, sem estado parcial, segura para retry). Não há retry automático nesta etapa — a camada chamadora (Server Action) recebe o erro. Em deployment single-instance (modelo actual) o mutex em processo cobre a concorrência.
2. **`SQLITE_BUSY` não é convertido em erro de domínio** — propaga como erro técnico. Aceitável nesta etapa; mapeamento para erro amigável fica para trabalho futuro.
3. **Âmbito limitado à adição:** `reorder`, `remove`, `updateItem`, `updateDetails`, `duplicate`, `delete` continuam multi-statement não transaccionais (mesmo risco pré-existente de estado parcial, hoje mitigado pelo facto de SQLite serializar escritas por statement). A generalização do padrão tx fica para etapa futura autorizada.
4. **Auditoria fora da tx nas restantes operações** — ver §3 (possibilidade de divergência documentada; sem reconciliação automática).
5. **Hint FORCE_SYNC diferido:** entre commit e enqueue há uma janela (ms) em que um crash perde o hint — sem impacto de correcção (player converge pelo poll de versão).
6. **Mutex é em processo e por playlist:** playlists diferentes não se bloqueiam (correcto — posições são por playlist); o mapa de chains faz cleanup após cada operação (sem crescimento ilimitado).
7. **Journal histórico `0003`–`0007` não corrigido** (conforme instruído); migração `0012` **não** aplicada remotamente; nada foi testado contra Turso/remoto.

## 6. Estado Git final e preservação do WIP

- **HEAD:** `9d4ee96 fix(oauth): enforce authorized origins and safe callbacks` — inalterado.
- **Branch:** `main...origin/main [ahead 1]` — inalterado. **Sem commit, push, staging ou deployment.**
- **Staged:** 0 ficheiros.
- **Rastreados modificados nesta etapa:** `src/services/playlists.ts`, `src/services/activity-log.ts` (somam-se ao WIP pré-existente, incl. `drizzle/meta/_journal.json` da Etapa 1).
- **Novos untracked desta etapa:** `scripts/test-playlist-atomicity.ts`, este relatório.
- **Artefactos da Etapa 1 verificados presentes e intactos:** `drizzle/0012_devices_effective_playback_key.sql`, `drizzle/meta/_journal.json`, `scripts/migrate-0012-reconcile.ts`, `scripts/test-schema-0012-implementation.ts`, `docs/diagnostics/SCHEMA-0012-IMPLEMENTATION-REPORT.md`.
- **WIP integralmente preservado:** todas as modificações/untracked pré-existentes (Drive multi-tenant, PLAYER-PRO, proof-of-play, OAuth, etc.) intactos.
- **Cleanup:** nenhum directório `v360-atom-*` residual em `%TEMP%` (o libsql retém o handle até ao processo terminar em Windows; o script agenda remoção pós-exit — verificado 0 restantes). `.env.local` nunca carregado; apenas SQLite `file:` temporária.

## 7. Condição de paragem

Implementação local concluída e verificada (22/22). **Parado aqui, a aguardar revisão explícita.** Não foi feito staging, commit, push ou deployment; o journal histórico não foi corrigido; a migração `0012` não foi aplicada remotamente.
