# SCHEMA-0012 + PLAYLIST-ATOMICITY — Revisão final (Etapas 1 e 2)

**Data:** 2026-10-19
**HEAD:** `9d4ee96e64d7e1d0859269f2ad9398132b21dde0` — `9d4ee96 fix(oauth): enforce authorized origins and safe callbacks`
**Branch:** `main...origin/main [ahead 1]`
**Staged:** nenhum ficheiro
**Âmbito desta revisão:** leitura, diffs e testes locais. Não houve edição de código de produção, staging, commit, push, deployment, `db:push` nem migração remota. `.env.local` não foi carregado.

## Veredicto

| Área | Veredicto |
|---|---|
| A. Migração `0012` | **Aceite na lógica local.** A coluna, o journal e o reconciliador fazem o que a Etapa 1 pediu. **Não está pronta para commit** enquanto `drizzle/meta/_journal.json` continuar a juntar `0010`, `0011` e `0012` no mesmo hunk. |
| B. Atomicidade da adição | **Aceite.** A operação `addPlaylistItem` usa um único handle `tx`, a auditoria `playlist.item_added` entra nessa transacção, e os hints `FORCE_SYNC` saem depois do commit. |
| C. Testes | **Aceites como integração real** em SQLite isolada. Há lacunas (falha do hint após commit, concorrência entre processos) que não invalidam o que foi provado. |
| D. Commit único | **Não.** Um commit do worktree, ou um `git add` do journal inteiro / de `docs/diagnostics/`, arrasta WIP não revisto. |
| Prontidão para preparar commit | **Etapa 2: sim, num commit selectivo futuro, após autorização.** **Etapa 1: só depois de separar o journal de `0010`/`0011`.** Esta revisão não autoriza esse passo. |

---

## Estado Git observado

`git status --short --branch` confirma o WIP anterior intacto (Drive multi-tenant, PLAYER-PRO, proof-of-play, OAuth, schema/client, rotas, player) mais os ficheiros destas duas etapas. `git diff --cached` está vazio.

Ficheiros destas etapas:

| Ficheiro | Estado face ao Git |
|---|---|
| `src/services/playlists.ts` | modificado (diff vs HEAD = só Etapa 2) |
| `src/services/activity-log.ts` | modificado (só Etapa 2) |
| `drizzle/meta/_journal.json` | modificado (um hunk: `0010` + `0011` + `0012`) |
| `drizzle/0012_devices_effective_playback_key.sql` | não rastreado |
| `scripts/migrate-0012-reconcile.ts` | não rastreado |
| `scripts/test-schema-0012-implementation.ts` | não rastreado |
| `scripts/test-playlist-atomicity.ts` | não rastreado |
| `docs/diagnostics/SCHEMA-0012-IMPLEMENTATION-REPORT.md` | não rastreado |
| `docs/diagnostics/PLAYLIST-ATOMICITY-IMPLEMENTATION-REPORT.md` | não rastreado |
| `drizzle/0010_proof_of_play_events.sql` | não rastreado (WIP anterior; o journal aponta para ele) |
| `drizzle/0011_tenant_storage_configs.sql` | não rastreado (WIP anterior; o journal aponta para ele) |

`docs/diagnostics/` contém ainda relatórios anteriores (`SCHEMA-0012-ATOMICITY-REVIEW.md`, `STAGING-FUNCTIONAL-FIX-*.md`, evidência PNG). Adicionar o directório inteiro misturaria esse material.

---

## A. Migração 0012

### O que o diff faz

`drizzle/0012_devices_effective_playback_key.sql` é uma alteração aditiva:

```sql
ALTER TABLE `devices` ADD `effective_playback_key` text;
```

TEXT, nullable, sem default, sem índice. Coincide com `effectivePlaybackKey: text("effective_playback_key")` já presente em HEAD (`src/db/schema.ts`) e com o `ALTER` idempotente já presente em `ensureSchema()` (HEAD, `src/db/client.ts`). A Etapa 2 não passou a depender desta migração para correr: o código em HEAD já escreve a coluna e o backstop já a cria.

O journal de trabalho fica:

| idx | when | tag | origem |
|---|---|---|---|
| 5 | 1790000000010 | `0010_proof_of_play_events` | WIP anterior (proof of play) |
| 6 | 1790100000011 | `0011_tenant_storage_configs` | WIP anterior (Drive storage) |
| 7 | 1790200000012 | `0012_devices_effective_playback_key` | Etapa 1 |

A convenção é a mesma de `0008`/`0009`: `version: "6"`, `breakpoints: true`, `when` estritamente crescente. Os nomes dos ficheiros `.sql` coincidem com as tags. **O diff do journal é um único hunk de 21 linhas.** Não há forma de stagear só a entrada `0012` sem partir esse hunk.

### Reconciliador

`scripts/migrate-0012-reconcile.ts` recusa URL que não seja `file:` sem `--allow-remote`. Antes de inserir marcas:

1. Confirma que cada migração journalada ainda por marcar tem sentinela. Sem sentinela definida, falha e não marca. Tabelas em falta, falha e não marca.
2. Coluna ausente: aplica o SQL de `0012` e volta a ler `PRAGMA table_info`.
3. Exige tipo `TEXT`, `notnull = 0`, sem default, `pk = 0` e nenhum índice na coluna. Qualquer desvio termina com exit 1 e **zero** `INSERT` em `__drizzle_migrations`.
4. Só então marca **todas** as entradas pendentes, com `sha256` do ficheiro e `created_at = when`.

Isto foi o comportamento observado nos testes LEGACY, ENSURE e WRONGDEF desta revisão.

### Efeitos colaterais

- **Base nova:** `migrate()` do drizzle aplica a sequência journalada, incluindo `0012`, e a repetição é no-op.
- **Base anterior à coluna:** o reconciliador acrescenta a coluna e preserva o seed.
- **Base já provisionada por `ensureSchema()`:** reconhece a coluna, não emite `duplicate column`, marca, e `ensureSchema()` continua a correr.
- **Definição errada:** falha explícita, coluna intocada, sem marcas.
- **`0003`–`0007`:** continuam de fora do journal. O teste FRESH regista que uma base só com `migrate()` não cria `memberships`. Não foi reescrito.

### Riscos remanescentes (migração)

1. **Sentinelas de `0000`–`0011` são existência de tabela**, não a forma das colunas. Uma tabela com o nome certo e o conteúdo errado seria marcada. A verificação estrita é a da coluna `0012`.
2. **Caminho “já marcada”** (`created_at` mais recente ≥ `when` de `0012`) reconfirma só `TEXT` e `notnull = 0`. Não repete default, `pk`, índice, nem as sentinelas anteriores.
3. **`CREATE TABLE IF NOT EXISTS __drizzle_migrations` corre antes da verificação.** Uma falha posterior deixa a tabela vazia. `migrate()` sem linhas continua a aplicar tudo; o efeito prático é o mesmo de a tabela não existir.
4. **O ciclo de `INSERT` das marcas não está numa transacção.** Uma falha a meio deixaria um prefixo marcado. É um risco baixo (inserts simples, depois da verificação), mas a marcação não é atómica entre si.
5. **Hash sensível a CRLF/LF.** O runner ordena por `created_at`; o hash é informativo.
6. **Turso / remoto não foi exercitado.** O script recusa esse URL.

---

## B. Atomicidade da playlist

### Diff vs HEAD

`src/services/playlists.ts` — hunks apenas em imports, mutex, corpo de `addPlaylistItem` e `bumpPlaylistVersion`. `createPlaylist`, `reorderPlaylistItems`, `removePlaylistItem`, `updatePlaylistItem`, `duplicatePlaylist` e `deletePlaylist` não mudam de forma. O diff líquido deste ficheiro não transporta outro WIP.

`src/services/activity-log.ts` — `logActivity(params, tx?)`. Sem `tx`, o insert continua na ligação principal. Os outros call sites (o repositório tem dezenas de `logActivity(`) não precisam de ser editados.

`AllocationTx` e `EnqueueCommandInput` **já existem em HEAD** (`src/db/client.ts`, `src/db/index.ts`, `src/services/device-commands.ts`). O commit da Etapa 2 não depende do WIP de `src/db/client.ts` nem de `src/db/schema.ts`.

### Handle `tx`

Dentro de `db.transaction`, as leituras de playlist e conteúdo, o `max(position)`, o `INSERT` do item, o `UPDATE` da versão, o `SELECT`/`UPDATE` dos devices e o `logActivity(..., tx)` usam o handle recebido. `bumpPlaylistVersion` faz `const q = tx ?? db` e usa `q` em todas as queries. Não há `db.select` / `db.update` / `db.insert` dentro do callback.

`db.transaction` do cliente instalado abre `BEGIN IMMEDIATE` (`client.transaction(mode = "write")` em `@libsql/client`).

### Mutex, `BEGIN IMMEDIATE` e várias instâncias

- **Mesmo processo:** `withPlaylistMutationLock` serializa adições à mesma playlist. O teste T4 (cinco `addPlaylistItem` reais em `Promise.all`) obteve posições `0..6` e versão sem perda de incremento.
- **Outros processos no mesmo ficheiro SQLite:** o mutex não atravessa processos. O `BEGIN IMMEDIATE` é que serializa escritores. Não há `busy_timeout` configurado no client local revisto; o default do SQLite é falhar com `SQLITE_BUSY` em vez de esperar. Quem perde não escreve (o lock obtém-se no `BEGIN`). Não há retry. Não houve teste com dois processos.
- **Várias instâncias contra Turso:** não testado. Não se deve tratar o mutex em processo como coordenação entre instâncias.

### Auditoria

`playlist.item_added` é inserido no mesmo callback, com `tx`. T2 e T3 (triggers `RAISE(ABORT)` no `UPDATE` de `playlists` e no `INSERT` de `playlist_items`) fizeram rollback da linha de auditoria juntamente com o item e a versão. T6 contou linhas só para operações que chegaram a commit.

As outras acções (`playlist.created`, `updated`, `reordered`, `item_removed`, `item_updated`, `duplicated`, `deleted`) continuam **fora** de transacção: escrita de negócio e depois `logActivity` sem `tx`. A recuperação descrita no relatório de implementação é inspecção manual (`activity_logs` contra `playlists` / `playlist_items`). Não há job, alerta nem reemissão. Isso chega como registo do risco desta etapa. **Não chega como controlo operacional** para o resto do módulo. Não se deve dizer que a auditoria da playlist é atómica.

### Hints `FORCE_SYNC`

Com `tx`, `bumpPlaylistVersion` não chama `enqueueDeviceCommand`. Devolve `pendingSyncHints`. O ciclo de enqueue está **depois** do `await db.transaction(...)`, portanto depois do commit, e cada chamada está em `try/catch`. Uma falha de `enqueueDeviceCommand` não desfaz o item. T1c observou o hint na inbox com `correlationId playlist:pl1:v1` no caminho de sucesso.

Lacuna: o `import()` de `device-commands` está fora desse `try`. Se o import falhar, `addPlaylistItem` rejeita **com a transacção já commitada**. O chamador pode repetir e criar outro item. É um caso estreito (o módulo não carrega), não coberto por teste.

Sem `tx`, o enqueue imediato e o `catch` mantêm-se. T7g confirmou `pendingSyncHints` vazio e um hint novo na inbox.

### Chamadores de `bumpPlaylistVersion`

Só existem em `src/services/playlists.ts`:

| Chamada | `tx` |
|---|---|
| `updatePlaylistDetails` | não |
| `addPlaylistItem` | sim |
| `reorderPlaylistItems` | não |
| `removePlaylistItem` | não |
| `updatePlaylistItem` | não |

A assinatura antiga `(playlistId, tenantId?)` continua válida. O retorno `{ newVersion, pendingSyncHints }` é ignorado por quem não o lê. T7b–T7e exercitam reorder, update, remove e update de detalhes contra as funções reais.

---

## C. Testes e TypeScript

Reexecutados nesta revisão, com `DATABASE_URL=file:` temporário dentro dos próprios scripts. Exit code 0 nos dois. Sem alterações remotas. Directórios `v360-s12i-*` e `v360-atom-*` em `%TEMP%`: 0 no fim.

| Suite | Resultado nesta revisão |
|---|---|
| `node --import tsx scripts/test-schema-0012-implementation.ts` | exit 0, banner `SCHEMA-0012-IMPLEMENTATION: PASS` (o script só o imprime quando todas as verificações das fases FRESH, LEGACY, ENSURE e WRONGDEF passam) |
| `node --import tsx scripts/test-playlist-atomicity.ts` | **22/22 PASS** |

Os testes importam o serviço real, o `migrate()` real do `drizzle-orm/libsql` e o reconciliador real. O seed e os triggers são instrumentação da base, não uma segunda implementação da regra de posição ou de versão. Os triggers T2/T3 obrigam o SQL verdadeiro a abortar; o rollback observado é o do libsql.

Não vi um teste que substitua `addPlaylistItem` ou `bumpPlaylistVersion` por um double local.

Lacunas, sem simular o contrário:

- ninguém força `enqueueDeviceCommand` a falhar depois do commit;
- a concorrência provada é intra-processo (`Promise.all`), não dois processos;
- o caminho “já marcada” do reconciliador, mais fraco, não tem teste próprio.

### Os 12 erros `tsc --noEmit`

Reexecução nesta revisão: **12 erros, os mesmos 12**. Zero em `src/services/playlists.ts`, `src/services/activity-log.ts` e `scripts/test-playlist-atomicity.ts`.

| Ficheiro | Erros | Relação com as etapas |
|---|---|---|
| `scripts/test-schema-drift-effective-playback-key.ts` | 10 (`TS2352`, `TS2339`, `TS7006`, `TS2322`) | script não rastreado de uma fase anterior; estas etapas não o editaram |
| `scripts/test-offline-video-real.ts` | 1 (`TS2339` em `code` sobre `never`, linha 257) | idem |
| `scripts/migrate-0012-reconcile.ts` | 1 (`TS2352` linha 108, cast de `Row` sem passar por `unknown`) | nasceu com o script da Etapa 1; é só de tipos; não mudou na Etapa 2 nem nesta revisão |

Não são regressões do código de aplicação em HEAD. O erro do reconciliador também não é anterior à Etapa 1: o ficheiro não existia. Não impede a execução (`tsx` correu o script com sucesso). Não foi corrigido nesta revisão porque a autorização era não editar código.

---

## D. Mapa de integração selectiva

Não foi feito `git add`. Nenhum hunk foi staged.

### Pode ir junto, mais tarde, sem arrastar o resto do WIP

**Commit selectivo da Etapa 2** (autocontido face a HEAD):

- `src/services/playlists.ts` — hunks de import, mutex, `addPlaylistItem`, `bumpPlaylistVersion`
- `src/services/activity-log.ts` — parâmetro `tx` opcional
- `scripts/test-playlist-atomicity.ts`
- `docs/diagnostics/PLAYLIST-ATOMICITY-IMPLEMENTATION-REPORT.md` (ficheiro, não o directório)

**Commit selectivo da Etapa 1**, só depois de o journal deixar de obrigar `0010`/`0011`:

- `drizzle/0012_devices_effective_playback_key.sql`
- a entrada idx 7 de `drizzle/meta/_journal.json` **isolada**
- `scripts/migrate-0012-reconcile.ts`
- `scripts/test-schema-0012-implementation.ts`
- `docs/diagnostics/SCHEMA-0012-IMPLEMENTATION-REPORT.md`

A Etapa 2 não precisa do ficheiro `0012` para funcionar em ambientes que já passam por `ensureSchema()`.

### Não pode entrar nesse commit

- O hunk actual de `_journal.json`, porque adiciona também `0010_proof_of_play_events` e `0011_tenant_storage_configs`.
- `drizzle/0010_proof_of_play_events.sql` e `drizzle/0011_tenant_storage_configs.sql`, salvo um commit próprio desses temas, já revisto. Commitar o journal sem os `.sql` faz `migrate()` procurar tags em falta. Commitar os três `.sql` com o journal publica schema de proof-of-play e de storage por tenant que esta revisão não avaliou como funcionalidade.
- O resto do WIP listado em `git status` (player, Drive, OAuth, `src/db/client.ts`, `src/db/schema.ts`, rotas, `package.json`, evidências, `docs/diagnostics/` completo).
- Este relatório pode acompanhar a documentação da revisão; não misturá-lo com um commit de código sem o dizer.

---

## Recomendação

Não fazer staging e não preparar um commit único.

Quando houver autorização explícita para commits:

1. Primeiro, um commit só com os quatro ficheiros da Etapa 2.
2. A Etapa 1 fica à espera de uma edição que separe a entrada `0012` das entradas `0010`/`0011`, ou de commits já revistos desses dois schemas. Essa separação não foi feita aqui.

Até lá, as duas implementações permanecem locais, com o WIP preservado.

## Paragem

Revisão concluída. Sem staging, commit, push, deployment ou migração remota.
