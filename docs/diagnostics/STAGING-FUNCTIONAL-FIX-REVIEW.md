# VITRINE360 — REVISÃO FINAL DAS CORRECÇÕES A/B/C
**Data:** 19 de Outubro de 2026
**Objecto de Revisão:** `docs/diagnostics/STAGING-FUNCTIONAL-FIX-REPORT.md` e as alterações locais nele descritas
**Base:** branch `main` (ahead 1 de `origin/main`), commit base `9d4ee96`
**Guardrails observados:** nenhum ficheiro modificado, nenhum commit/push/deploy, nenhuma alteração a dados, configurações ou segredos remotos. Os testes com persistência foram executados contra uma base SQLite temporária local (`C:\Temp`, eliminada após o uso) e storage local temporário — nunca contra o Turso/R2 remotos para que `.env.local` aponta.

---

## 1. Resultado por Problema

| Problema | Resultado | Síntese |
|---|---|---|
| **A — Conteúdos (PATCH 400)** | **APROVADO** | Correcção correcta, validada por testes reais de BD em ambiente isolado. Validações de tenant e RBAC intactas. |
| **B — Playlists** | **APROVADO COM RESERVAS** | Persistência e retorno de `id` comprovados em BD real. Reservas: (1) teste da sincronização de estado do componente é uma simulação com variáveis locais, não exerce o `PlaylistBuilder` nem a Server Action; (2) item optimista usa `fitMode: "contain"` mas o default persistido é `"black"`. |
| **C — Vídeo offline / 12 MB** | **APROVADO COM RESERVAS** | Classificação de erros correcta e testada com o código real; limite de 12 MB intacto no código. Reservas: os testes C.2 e C.3 são reimplementações locais da lógica (não executam `downloadAsset`/`createObjectUrl` reais); não existe qualquer teste de reprodução efectiva de vídeo em cache com a rede desactivada — **cobertura parcial**, conforme o critério definido. |

---

## 2. Diffs e Ficheiros Alterados (âmbito A/B/C)

Inspeccionados via `git diff` ficheiro a ficheiro:

| Ficheiro | Correspondência com o relatório | Observações |
|---|---|---|
| `src/services/contents.ts` | Parcial | Contém a correcção A (schema `.nullable().optional()` em `description`, `validFrom`, `validTo`, `mediaAssetId`; guarda `mediaAssetId === null` para IMAGE/VIDEO/AUDIO; dissociação em `contentAssets`), **mas também alterações alheias ao A/B/C** do trabalho Drive multi-tenant (`resolveMediaStorageForAsset/ForUpload`, ramo `google_drive`, `resolveDeclaredMediaMime` de `src/domain/media-mime.ts` — ficheiro não rastreado). Na linha 493 há um artefacto cosmético de formatação: `mediaUrl,        status: row.status,` (JS válido, sem impacto funcional). |
| `src/app/admin/playlists/actions.ts` | Total | `addPlaylistItemAction` captura e devolve o `id`; `revalidatePath(\`/admin/playlists/${playlistId}\`)` + `revalidatePath("/admin/playlists")` nas quatro acções (add/remove/reorder/update). Import de `next/cache` presente. Apenas uma linha em branco extra no fim do ficheiro (cosmético). |
| `src/features/playlists/playlist-builder.tsx` | Total | `handleAddContent` apenda imediatamente ao estado local usando o `id` devolvido; guarda `if (isSaving \|\| hasUnsavedChanges) return;` no `useEffect` de sincronização mantém-se, mas deixa de bloquear a adição porque o item é inserido localmente. `transition: "fade"`, `active: true`, `durationOverrideMs: null` coincidem com os defaults do servidor/BD; **`fitMode: "contain"` diverge do default da BD (`"black"`)**. |
| `src/player/playback/media-types.ts` | Total | Código 4 com `online === false` → `MEDIA_LOAD_ERROR`/`network` ("Media unavailable"); caso contrário → `MEDIA_UNSUPPORTED` ("Unsupported media format"). Comportamento online preservado. |
| `src/player/playback/playback-renderer-adapter.tsx` | Parcial | Contém a correcção C (`createObjectUrl(assetId, asset?.mimeType)`; ramo offline explícito quando não há cache → `MEDIA_LOAD_ERROR` recuperável), **mas a maioria do diff é de outro trabalho (PLAYER-PRO)**: posse do timer, `audioBlocked`/`playBlocked`, capa opaca anti-glyph, slides de texto, etc. |
| `src/player/cache/indexed-db.ts` | Total | `createObjectUrl(assetId, expectedMimeType?)` re-encapsula Blob sem tipo ou `application/octet-stream`. |
| `src/player/sync/engine.ts` | Total | `downloadAsset` e `ManifestItem` aceitam `mimeType`; Blob re-encapsulado antes de gravar; **as duas guardas de 12 MB (header `content-length` e `blob.size` pós-download) permanecem intactas**, devolvendo `{ cached: false, skipped: true }`. |
| `scripts/test-staging-functional-fixes.ts` (novo) | Total | Suite de validação — ver análise de realismo na secção 4. |

**Encadeamento fora de âmbito (relevante para o commit):** o working tree contém WIP extenso não relacionado (Drive multi-tenant fase 2, OAuth, proof-of-play, PLAYER-PRO, `.env.example`, `drizzle/*`, etc.). Dois dos sete ficheiros da correcção (`contents.ts`, `playback-renderer-adapter.tsx`) misturam correcção A/C com esse WIP, pelo que um commit limpo "apenas A/B/C" exigiria staging parcial (`git add -p`).

---

## 3. Testes Efectivamente Executados Nesta Revisão e Resultados

Como `.env.local` aponta para uma BD **Turso remota** e storage **R2 remoto**, e os guardrails proíbem alterar dados remotos, os testes com persistência foram executados com overrides de ambiente para uma BD SQLite temporária local (12 migrações `drizzle/0000–0011` aplicadas + coluna self-heal `devices.effective_playback_key`) e `MEDIA_STORAGE_PROVIDER=local` com directoria temporária. Todos os artefactos foram eliminados no fim.

| Teste | Comando / Ambiente | Resultado |
|---|---|---|
| Suite A/B/C | `npx tsx scripts/test-staging-functional-fixes.ts` (BD SQLite temp isolada) | **PASS (100%)** — A.1, A.2 (BD real), B.1 (BD real), B.2 (simulação), C.1 (código real), C.2 e C.3 (reimplementações) |
| Regressão Content Studio | `npx tsx scripts/test-content-studio-3b.ts` (mesma BD temp + storage local temp) | **PASS** ("PASS Phase 3B content studio") |
| Regressão Player Pro | `npx tsx scripts/test-player-pro-02.ts` | **15/15 PASS** |
| Regressão Runtime Playback | `npx tsx scripts/test-runtime-playback-05.ts` | **61/61 PASS** |
| TypeScript strict | `npx tsc --noEmit` | **0 erros (exit 0)** |

**Incidente de execução (relevante):** a primeira corrida da suite A/B/C contra uma BD fresca falhou em `addPlaylistItem → bumpPlaylistVersion` com `SQLITE_ERROR: no such column: effective_playback_key`. Causa: essa coluna **não existe em nenhuma migração** — só é criada pelo self-heal `ensureSchema()`, que `bumpPlaylistVersion` não invoca. Na BD remota de desenvolvimento a coluna já existia (self-heal prévio), por isso a execução original reportada passou. Após aplicar o ALTER equivalente na BD temporária, a suite passou na íntegra. **Isto não é uma regressão das correcções A/B/C** (o drift é pré-existente e está em código já cometido), mas afecta directamente a superfície do Problema B em ambientes recém-provisionados.

**Testes reportados no FIX-REPORT mas não reexecutados aqui:** `test-runtime-playback-03.ts` e `test-runtime-playback-04.ts` não constam da lista de regressão do relatório (apenas 05, pro-02 e 3B) e não foram executados (execução adicional fora do conjunto reportado ficou bloqueada por precaução de âmbito). O relatório original não os invoca, pelo que não há inconsistência.

---

## 4. Verificação dos Critérios Pedidos

### Revisão A — Conteúdos ✅ (confirmado)
- **Apenas campos comprovadamente anuláveis aceitam `null`:** confirmado. Na BD (`src/db/schema.ts`), `contents.description`, `valid_from`, `valid_to` são colunas anuláveis; `title`, `type`, `status`, `duration_ms` são `notNull`. O schema Zod espelha exactamente isto; testes rejeitam `null` em `title`/`type`/`durationMs`/`status`.
- **PATCH parcial preserva omitidos:** confirmado no código (`input.x !== undefined ? input.x : existing.x` campo a campo) e por teste de BD real (edição com `description: null` preserva título/duração; edição de título preserva `description` nula).
- **Cobertura de testes:** valores válidos, `null`, omissão e tipos inválidos (number/boolean rejeitados) — todos presentes e executados contra o schema real.
- **Tenant/autorização não enfraquecidas:** a rota `PATCH /api/admin/contents/[id]` mantém `requireSession("manage_contents")` e `session.tenantId`; `updateContent` resolve via `getContent(id, tenantId)` e o teste de escrita cruzada entre tenants é rejeitado (`/not found/i`). `loadTenantMediaAsset` continua filtrado por tenant.
- Causa-raiz confirmada no cliente: `content-studio-form.tsx` envia `description: description || null` no PATCH (linhas 389, 407).

### Revisão B — Playlists ⚠️ (confirmado com reservas)
- **Server Action devolve o identificador correcto e revalida:** confirmado. O `id` devolvido é o UUID gerado e persistido (B.1 verifica `items[0].id === itemId1` em BD real); `revalidatePath` na rota da playlist e na listagem.
- **UI actualiza sem perder alterações pendentes:** confirmado por inspecção — `setItems` não toca em `name`/`description`/`hasUnsavedChanges`; a guarda do `useEffect` já não bloqueia a adição porque o item entra directamente no estado local.
- **Adicionar → guardar → recarregar preserva a sequência:** ao nível de serviço, posições 0/1 e reordenação/remoção persistidas e verificadas em BD real (B.1/B.3). O fluxo `handleSave` reenvia a ordem completa (`reorderPlaylistItemsAction`), convergindo com o servidor. **Não verificado end-to-end (UI + refresh real do Next).**
- **Persistência real vs. estado React:** B.1/B.3 são persistência real em BD isolada ✅. **B.2 é simulação pura** — manipula variáveis locais no script (`localItems`, `localUnsavedName`) e não exerce o `PlaylistBuilder`, o `handleAddContent` nem a Server Action (que, note-se, também nunca é testada: `revalidatePath` fora do runtime Next não é verificável por estes testes).

### Revisão C — Vídeo offline ⚠️ (confirmado com reservas)
- **MIME preservado do download ao Blob:** confirmado no código — `downloadAsset` re-encapsula com `asset.mimeType` (ou `content-type` da resposta) antes de `putAssetBlob`; `createObjectUrl` volta a re-encapsular se o Blob lido perdeu o tipo; o adapter passa `asset?.mimeType`. Cadeia completa manifesto → engine → IndexedDB → `<video>` verificada por inspecção (o `ManifestAsset` inclui `mimeType` e a fila de download propaga o objecto completo).
- **Classificação não mascara codecs com o navegador online:** confirmado e testado com o código real (C.1: `online: true` + código 4 → `MEDIA_UNSUPPORTED`; PRO02-011: `errorCode: 4` sem `online` → `MEDIA_UNSUPPORTED`; `errorCode: 3, online: false` → `MEDIA_DECODE_ERROR` — offline não reclassifica erros de decode).
- **Limite de 12 MB activo e ficheiros maiores não anunciados como offline:** confirmado no código — duas guardas (`content-length` e `blob.size`) devolvem `skipped: true`; sem cache, o adapter emite `MEDIA_LOAD_ERROR` offline ou faz streaming HTTP online. **Não executado contra o `downloadAsset` real por nenhum teste.**
- **Reprodução efectiva de vídeo em cache com a rede desactivada:** **inexistente.** A suite testa apenas a classificação da mensagem de erro (C.1, código real) e **reimplementações locais** das lógicas de limite (C.2) e de MIME (C.3) — funções declaradas dentro do próprio script, que não importam `engine.ts` nem `indexed-db.ts`. **Classificado como cobertura parcial**, nos termos definidos.
- **Cache ausente / cache incompleta / ficheiro inválido / regressão online:**
  - Cache ausente offline: tratada no adapter (ramo `!navigator.onLine` → `MEDIA_LOAD_ERROR` recuperável) — **sem teste automatizado**.
  - Cache incompleta / ficheiro inválido: o caminho real é a validação de checksum SHA-256 em `downloadAsset` (rejeita e não grava) — **nenhum teste executa este caminho**.
  - Regressão de reprodução online: apenas ao nível da classificação; sem teste de reprodução online real.

---

## 5. Conclusões Confirmadas, Hipóteses e Lacunas

### Confirmado
1. As três correcções estão implementadas conforme o relatório e o código actual corresponde aos diffs inspeccionados.
2. Suite A/B/C passa em ambiente verdadeiramente isolado (BD SQLite efémera + storage local), bem como as regressões 3B, PRO-02 (15/15), PLAYBACK-05 (61/61) e `tsc --noEmit`.
3. Isolamento multi-tenant e RBAC intactos nas superfícies A e B.
4. Limite de 12 MB intacto no código; classificação de erro online não regrediu.
5. B.2, C.2 e C.3 **não testam o código de produção** (simulação/reimplementação); não existe teste de reprodução offline real.

### Hipóteses (não verificadas — fora dos guardrails)
1. A BD Turso remota de desenvolvimento contém agora linhas de teste (`Fix-Test-Tenant-*`, `C3B A/B *`, playlists isoladas) da execução original — higiene a considerar.
2. O ambiente de Staging usa presumivelmente outra BD; não verificado.
3. O artefacto de formatação na linha 493 de `contents.ts` resulta provavelmente de uma fusão manual; inócuo.

### Lacunas de validação
1. Sem teste de reprodução de vídeo em cache com rede desligada (browser real + IndexedDB) — requerido para cobertura total de C.
2. Sem teste dos caminhos reais de `downloadAsset` (limite 12 MB, re-encapsulação MIME, checksum inválido/cache incompleta).
3. Sem teste do ramo offline do adapter (`!objectUrl && !navigator.onLine`).
4. Sem teste da Server Action `addPlaylistItemAction` (retorno de `id` + `revalidatePath`) nem do componente `PlaylistBuilder`; fluxo adicionar→guardar→recarregar não verificado end-to-end.
5. Divergência optimista `fitMode: "contain"` (UI) vs. `"black"` (default da BD) — cosmética e transitória, converge após refresh, mas o popover de apresentação pode mostrar o valor errado enquanto houver alterações não guardadas.

### Riscos
1. **(Pré-existente, exposto por esta revisão)** `devices.effective_playback_key` não tem migração; qualquer BD fresca falha em `bumpPlaylistVersion` até `ensureSchema()` correr — afecta directamente adicionar/remover/reordenar itens de playlist em ambientes recém-provisionados (preview/staging novos). Recomenda-se migração explícita ou `ensureSchema()` no início de `bumpPlaylistVersion`.
2. **Encadeamento de WIP:** commit indiscriminado dos 7 ficheiros arrasta Drive-MT Fase 2 e PLAYER-PRO (incluindo dependência de ficheiros não rastreados como `src/domain/media-mime.ts`). Exige staging selectivo.
3. Testes de integração dependentes de `.env.local` escrevem por omissão na BD Turso partilhada — recomenda-se fixture de `DATABASE_URL` local nos scripts de teste.

---

## 6. Recomendação Explícita

**As correcções A/B/C estão APROVADAS para avançar para uma fase de validação isolada, COM CONDIÇÕES:**

1. **A:** sem reservas.
2. **B/C:** avançam com as reservas registadas — a validação isolada deve incluir obrigatoriamente: (i) teste browser real de reprodução offline de vídeo em cache (rede desactivada); (ii) exercício do `downloadAsset` real para o limite de 12 MB e checksum inválido; (iii) fluxo UI adicionar→guardar→recarregar no `PlaylistBuilder`.
3. **O commit NÃO está autorizado na forma de um único commit indiscriminado dos ficheiros modificados**, porque `src/services/contents.ts` e `src/player/playback/playback-renderer-adapter.tsx` misturam WIP alheio. O commit deve ser feito por **staging selectivo dos hunks A/B/C** (ou aguardar que o WIP Drive-MT/PLAYER-PRO seja ele próprio revisto e cometido separadamente).
4. Antes de qualquer deploy em ambiente recém-provisionado, resolver o drift da coluna `devices.effective_playback_key` (risco 1).
5. Corrigir, no mesmo commit ou em follow-up trivial: `fitMode` optimista `"contain"` → `"black"` no `PlaylistBuilder`, e o artefacto de formatação na linha 493 de `contents.ts`.

*(Revisão concluída. Nenhum ficheiro de código foi alterado, nenhum commit/push/deploy efectuado, nenhum dado remoto tocado. O agente para aqui, aguardando instruções explícitas.)*
