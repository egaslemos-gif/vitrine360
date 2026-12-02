# ATOMICITY — revisão de integração no ramo `security/rbac-p0-p1`

**Data:** 2026-10-19
**Commit avaliado:** `e338f842f4fad53d425bae87b9dd9dad35d858cf` — `fix(playlists): make item additions atomic`
**Pai:** `9d4ee96e64d7e1d0859269f2ad9398132b21dde0` — `fix(oauth): enforce authorized origins and safe callbacks`
**Método:** só leitura (`git log`, `git show`, `git diff`, `git merge-tree`). Não houve checkout, cherry-pick, rebase, merge, criação de ramo, staging, commit, push, migração nem descarte de WIP.

## Veredicto

**Integração condicionada.** O commit não entra isolado com `git cherry-pick` sem resolução manual. Três dos quatro ficheiros aplicam. `src/services/playlists.ts` conflita com o endurecimento F-03 já presente no ramo de segurança. Aceitar o lado do commit de atomicidade nesse conflito reverte a obrigatoriedade de `tenantId` e os filtros por tenant, e faz falhar a suite A-06.

---

## 1. Estado Git observado

| Ref | SHA | Notas |
|---|---|---|
| `HEAD` / `main` | `e338f84` | worktree actual, com WIP largo por commitar; índice vazio |
| pai do commit | `9d4ee96` | também ainda não está em `origin/main` |
| `origin/main` | `6a9efb0` | `docs(evidence): register player test outputs and normalize formats` |
| `main` vs `origin/main` | ahead 2 | exactamente `9d4ee96` e `e338f84`; nada foi enviado |
| `security/rbac-p0-p1` | `809a950` | worktree ligado em `Vitrine360-rbac-security`; coincide com `origin/security/rbac-p0-p1` |
| remoto | `origin` | `https://github.com/egaslemos-gif/vitrine360.git` (fetch e push) |

`git branch -a --contains e338f84` devolve só `main`.

O worktree de `main` continua sujo (o WIP de Drive, player, journal, `0012` e relatórios). O worktree de segurança também está sujo: há alterações locais em docs, scripts de teste RBAC/media e em `src/services/tenant-storage.ts`, `src/services/media/serve-device-object.ts`, `src/lib/google-drive-oauth.ts`. `src/services/playlists.ts` e `src/services/activity-log.ts` estão limpos nesse worktree. Nenhum dos dois worktrees deve receber o cherry-pick.

`git merge-tree` gravou uma árvore solta `1946bb3811d4105a1677f05df519fb057eccab9e`. Não moveu ramos, índice nem ficheiros de trabalho.

## 2. Comparação dos ramos

Base comum de `main` e `security/rbac-p0-p1`: **`9d4ee96`**, que é o pai de `e338f84`. `9d4ee96` é ancestral do ramo de segurança. `e338f84` não é.

Commits em `main` que o ramo de segurança não tem:

- `e338f84` `fix(playlists): make item additions atomic`

Commits no ramo de segurança que `main` não tem:

| SHA | Assunto |
|---|---|
| `d7b756a` | `fix(security): harden tenant RBAC gates and add A-06 isolation suite` |
| `f115f80` | `fix(oauth): export driveRedirectUri from google-oauth for build` |
| `93660dd` | `fix(security): enforce tenant-safe media manifests` |
| `23dc698` | `fix(media): resolve device storage provider by asset` |
| `809a950` | `fix(media): serve device Drive assets via Tenant Drive OAuth` |

O ramo de segurança já contém o OAuth de `9d4ee96`. Não está atrás de `origin/main`; está à frente de `9d4ee96` por estes cinco commits, e `origin/main` é que ainda não tem `9d4ee96` nem `e338f84`.

## 3. Os quatro ficheiros

| Ficheiro | No ramo de segurança | Resultado do `merge-tree` (base `9d4ee96`, ours `809a950`, theirs `e338f84`) |
|---|---|---|
| `src/services/activity-log.ts` | blob **idêntico** a `9d4ee96` (`12ec83f`) | aplica; o commit só acrescenta `tx?` |
| `scripts/test-playlist-atomicity.ts` | não existe | ficheiro novo |
| `docs/diagnostics/PLAYLIST-ATOMICITY-IMPLEMENTATION-REPORT.md` | não existe | ficheiro novo |
| `src/services/playlists.ts` | blob `5c4aa88`, diferente de `9d4ee96` (`fa4d44e`) e de `e338f84` (`ccb1644`) | **CONFLICT (content)** |

`git merge-tree` terminou com exit 1 e listou conflito apenas em `src/services/playlists.ts`.

### Porque o conflito não é cosmético

`d7b756a` reescreveu `bumpPlaylistVersion` em cima de `9d4ee96`. O commit de atomicidade reescreveu a mesma função, também em cima de `9d4ee96`.

No ramo de segurança a função ficou:

- `tenantId: string` obrigatório;
- `tenantId` vazio ou só com espaços lança `"tenantId is required to bump playlist version"`;
- o `UPDATE` da playlist, o `SELECT` dos devices e o `UPDATE` de cada device filtram `tenantId`;
- não chama `enqueueDeviceCommand` (nem `9d4ee96` o fazia neste ficheiro).

No commit `e338f84` a função ficou:

- `tenantId?: string` outra vez opcional, sem rejeitar vazio ou espaços;
- com `tenantId` ausente ou vazio, o filtro cai para só o id da playlist;
- o `UPDATE` da playlist e o `UPDATE` do device voltam a filtrar só por id;
- acrescenta `tx?`, o retorno `{ newVersion, pendingSyncHints }` e o hint `FORCE_SYNC` (diferido dentro da transacção, imediato sem `tx`).

`addPlaylistItem` no ramo de segurança não foi alterado por estes cinco commits. Os hunks da transacção dessa função não são a zona do conflito. O conflito está em `bumpPlaylistVersion`.

A suite `scripts/test-rbac-cross-tenant-a06.ts` depende do contrato de segurança:

- `A06-PL-03` — sem argumento, `""` e `"   "` têm de falhar (`@ts-expect-error` no primeiro);
- `A06-PL-04` — bump com o tenant errado não muda a versão;
- `A06-PL-05` — bump com o tenant certo incrementa;
- `A06-DV-02` — o bump só sobe `manifestVersion` do device desse tenant.

Levar a assinatura e os `WHERE` de `e338f84` faz `A06-PL-03` falhar: `""` é falsy e o código de `main` volta a actualizar só por id. `"   "` não lança. O device de outro tenant deixa de estar excluído pelo `WHERE` se o id coincidir.

## 4. Dependências

Presentes em `809a950`, sem precisar do WIP de `main`:

- `export type AllocationTx` em `src/db/client.ts`;
- `export type EnqueueCommandInput` e `enqueueDeviceCommand` em `src/services/device-commands.ts`;
- `effectivePlaybackKey` em `src/db/schema.ts` e a escrita `effectivePlaybackKey: null` já no bump de segurança;
- `logActivity` com a assinatura anterior a `tx?` (o parâmetro novo é opcional);
- `db.transaction` via Drizzle, que o tipo `AllocationTx` já referencia.

O ramo de segurança não muda `drizzle/`. Em `src/db/client.ts` e `src/db/schema.ts` só acrescenta `tenant_storage_configs` (ensureSchema + tabela). Isso não bloqueia o commit. O teste de atomicidade aplica os `.sql` que existirem no worktree e depois `ensureSchema()`. Nesse worktree não estão os `.sql` não rastreados `0010`/`0011`/`0012` de `main`; a coluna `effective_playback_key` continua a nascer do `ensureSchema()` herdado de `9d4ee96`. O teste não deve levar esses ficheiros não rastreados.

O commit de atomicidade **não** depende do journal nem da migração `0012`. Não os incluir.

`FORCE_SYNC` é comportamento novo introduzido por `e338f84`, não uma preservação de `9d4ee96`. O teste `T1c` exige o hint depois de `addPlaylistItem`; `T7g` exige enqueue imediato em `bumpPlaylistVersion` sem `tx`. No ramo de segurança, reorder/remove/update passam a escrever na inbox de comandos se essa parte for copiada tal como está. A suite A-06 não afirma a ausência desses hints, mas o efeito lateral é real para devices `ACTIVE`.

## 5. Conflitos e regressões

| Risco | Se o cherry-pick for cego |
|---|---|
| Conflito textual | `src/services/playlists.ts`, função `bumpPlaylistVersion` |
| Regressão F-03 | `-X theirs` ou ficar com o bloco de `e338f84` restaura `tenantId` opcional e `WHERE` só por id |
| Suite A-06 | `A06-PL-03` deixa de rejeitar `""` / `"   "`; o isolamento do device fica mais fraco |
| `FORCE_SYNC` | passa a correr em todos os bumps sem `tx`, coisa que `809a950` não faz |
| Worktree sujo | cherry-pick dentro de `Vitrine360-rbac-security` ou de `main` mistura-se com WIP local |
| WIP de `main` | não faz parte do commit; não deve ser copiado junto |

Não é integração segura. Também não está bloqueada: a resolução é localizada numa função, desde que o contrato A-06 se mantenha.

## 6. Resolução exigida numa fase posterior

Na função combinada:

1. Manter `tenantId: string` obrigatório, o `trim` e o erro se ficar vazio.
2. Acrescentar `tx?: AllocationTx` no fim.
3. Usar `const q = tx ?? db` em **todas** as queries, incluindo os `WHERE` com `scopedTenantId` da versão de segurança (playlist, devices ligados, update de cada device).
4. Manter o retorno `{ newVersion, pendingSyncHints }` para o caminho de `addPlaylistItem`.
5. Não alargar o bump a um playlist id sem tenant.
6. Decidir o hint de forma explícita: ou se conserva o enqueue do commit (e os testes T1c/T7g passam, com o efeito lateral nos outros bumps), ou se limita o hint a `addPlaylistItem` e se ajusta `T7g` nesse ramo. Não resolver isto escolhendo o ficheiro inteiro de um dos lados.

`addPlaylistItem` transaccional, `logActivity(..., tx)` e os dois ficheiros novos podem ficar como no commit.

## 7. Comandos propostos — não executar agora

Num directório novo, sem tocar no WIP de `main` nem no worktree sujo de segurança:

```text
git worktree add -b security/rbac-p0-p1-atomicity -- "E:/PROJECTOS IA/UNILICUNGO/PROJECTOS FCT2026/Vitrine360-atomicity-on-security" security/rbac-p0-p1
git -C "E:/PROJECTOS IA/UNILICUNGO/PROJECTOS FCT2026/Vitrine360-atomicity-on-security" cherry-pick e338f842f4fad53d425bae87b9dd9dad35d858cf
```

O cherry-pick deve parar em `src/services/playlists.ts`. Resolver como na secção 6. Não usar `git checkout --theirs` nem `--ours` nesse ficheiro.

```text
git -C "E:/PROJECTOS IA/UNILICUNGO/PROJECTOS FCT2026/Vitrine360-atomicity-on-security" add -- src/services/playlists.ts
git -C "E:/PROJECTOS IA/UNILICUNGO/PROJECTOS FCT2026/Vitrine360-atomicity-on-security" diff --cached --stat
```

Confirmar que o índice do cherry-pick tem só os quatro ficheiros, com `playlists.ts` já combinado. Testes nesse worktree, com SQLite local:

```text
node --import tsx scripts/test-playlist-atomicity.ts
$env:DATABASE_URL = "file:./data/rbac-a06-test.db"
npm run test:rbac-a06
```

`test:rbac-a06` recusa URL que não seja `file:` e que não contenha `rbac-a06`. Não apontar isto a Turso. O `dotenv` do script não substitui `DATABASE_URL` já definida no processo.

Só depois dos dois resultados verdes:

```text
git -C "E:/PROJECTOS IA/UNILICUNGO/PROJECTOS FCT2026/Vitrine360-atomicity-on-security" cherry-pick --continue
```

Não fazer push. O ramo novo `security/rbac-p0-p1-atomicity` fica local até uma autorização própria. Remover o worktree auxiliar só quando esse ramo já não for preciso:

```text
git worktree remove "E:/PROJECTOS IA/UNILICUNGO/PROJECTOS FCT2026/Vitrine360-atomicity-on-security"
```

## 8. Paragem

Inspecção concluída. `main` permanece em `e338f84`, índice vazio, WIP intacto. `security/rbac-p0-p1` permanece em `809a950`, igual a `origin/security/rbac-p0-p1`. Nada foi enviado nem aplicado.
