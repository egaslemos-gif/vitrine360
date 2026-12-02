# STAGING-FUNCTIONAL-FIX — Fecho de Lacunas (Pré-Commit)

**Data:** 2026-10-19 · **Base:** `9d4ee96` (`main`) · **Âmbito:** validação e preparação local apenas — **sem commit, push ou deployment**

Complemento de `STAGING-FUNCTIONAL-FIX-REVIEW.md`. Fecha as lacunas identificadas na revisão das correcções A (Conteúdos PATCH 400), B (Playlists) e C (Vídeo offline), e prepara o terreno para staging selectivo.

---

## 1. A — Drift de schema: `devices.effective_playback_key`

### 1.1 Causa raiz (confirmada)

- A coluna `devices.effective_playback_key` existe em `src/db/schema.ts` e é escrita por `bumpPlaylistVersion()` (`src/services/playlists.ts`, HEAD linha ~375: `effectivePlaybackKey: null`), mas **não existe em nenhuma migração versionada** (`drizzle/0000`–`0011`).
- O journal de migrações em HEAD está **inconsistente**: os ficheiros `0003`–`0007` estão rastreados mas ausentes de `drizzle/meta/_journal.json` — `drizzle-kit migrate` nunca os aplicaria numa BD fresca. Os ambientes actuais foram provisionados via `db:push` + backstop idempotente `ensureSchema()` (`src/db/client.ts`), que faz `ALTER TABLE … ADD COLUMN IF NOT EXISTS` em runtime.
- Incidente idêntico já registado em produção: `docs/evidence/production-smoke-post-exp/SMOKE-CHECKLIST.md` — `missing column effective_playback_key` em `/api/device/bootstrap`.
- Efeito secundário observado no teste: `addPlaylistItem()` insere a linha **antes** de `bumpPlaylistVersion()` falhar (não transaccional) → numa BD sem a coluna, cada tentativa de adicionar item deixa uma **linha órfã** e falha com erro de schema.

### 1.2 Proposta mínima (para revisão — NÃO aplicada)

1. **Migração versionada `0012_devices_effective_playback_key.sql`:**
   ```sql
   ALTER TABLE devices ADD COLUMN effective_playback_key text;
   ```
   com a respectiva entrada no `_journal.json` (idx 7, tag `0012_devices_effective_playback_key`). Idempotente por construção em BD que já tenha a coluna? **Não** — `ALTER TABLE ADD COLUMN` falha se a coluna existir; por isso:
2. **Manter `ensureSchema()` como backstop** (já é `IF NOT EXISTS`), garantindo convergência nos ambientes provisionados por `db:push`.
3. Ordem de aplicação em ambientes existentes (que já têm a coluna via `ensureSchema`): a migração deve ser marcada como aplicada (`drizzle-kit migrate` com verificação manual, ou `ADD COLUMN IF NOT EXISTS` na migração — decisão de estilo a aprovar na revisão; o repo não usa `IF NOT EXISTS` noutras migrações).
4. (Opcional, robustez) `await ensureSchema()` no arranque antes de mutações de playlist, ou tornar `addPlaylistItem`+`bumpPlaylistVersion` transaccionais para eliminar a escrita órfã.
5. (Higiene separada) Reparar o journal `0003`–`0007` — fora do âmbito A, mas documentado aqui como causa estrutural do drift.

### 1.3 Prova em SQLite fresca — `scripts/test-schema-drift-effective-playback-key.ts` → **PASS**

| Passo | Resultado |
|---|---|
| Drift scan (schema vs. migrações) | Apenas `devices.effective_playback_key` em falta |
| BD fresca sem a coluna → `addPlaylistItem` | Falha em `bumpPlaylistVersion` (reproduz o bug) + linha órfã confirmada |
| Aplicar `0012` proposta → repetir fluxo | PASS — item adicionado, version bump OK |
| `ensureSchema()` após migração | Idempotente, sem erro |

---

## 2. B — Playlist: provas de integração reais

### 2.1 B1 — Server Actions reais (pipeline de auth 100% real)

`scripts/test-playlist-action-integration.ts` → **PASS**

Invoca `addPlaylistItemAction` / `updatePlaylistDetailsAction` / `reorderPlaylistItemsAction` / `updatePlaylistItemAction` **reais** com JWT HS256 real (`createSessionToken`), `getSession` real (lookup user/membership/tenant) e RBAC real. Únicos stubs: fronteira Next (`next/headers` cookie jar, `next/cache` regista `revalidatePath`) — via `scripts/gap-lab/cjs-preload.cjs`.

| Asserção | Resultado |
|---|---|
| `addPlaylistItemAction` devolve `id` == persistido na BD | ✓ |
| `revalidatePath` chamado em `/admin/playlists/[id]` e `/admin/playlists` | ✓ |
| VIEWER → `Forbidden`; cross-tenant → `not found`; sem sessão → `Unauthorized` | ✓ |
| Save flow (detalhes + reorder) persiste ordem | ✓ |
| **`fit_mode` persistido = `black`** | ✓ (ver 2.3) |

### 2.2 B2 — E2E real no browser (`next dev` isolado + Playwright)

`scripts/e2e-playlist-builder-flow.ts` → **PASS**

Servidor `next dev` efémero (porta 4317) com SQLite temporária + storage local; login real via UI; `PlaylistBuilder` real. Fluxo **adicionar → editar → guardar → recarregar**:

| Passo | Resultado |
|---|---|
| "Adicionar Conteúdo" com nome da playlist **sujo** (não guardado) | Item aparece **imediatamente**; edição pendente **preservada** (fix B confirmado no UI real) |
| Server Action executada | `addPlaylistItemAction(...)` visível no log do dev server, 200 |
| Guardar → reload | Nome "Nome Sujo E2E" e ordem [Um, Dois] persistidos; BD confirma posições 0/1 |

### 2.3 Discrepância `fitMode` — **PROVADA a fuga do estado optimista**

- O item optimista (linha 403 de `playlist-builder.tsx`) usa `fitMode: "contain"`; o default persistido pela Server Action é `black`.
- **Prova:** abrir o popover de configuração do item recém-adicionado e clicar "Aplicar apresentação" **sem tocar no select** → `updatePlaylistItemAction(..., {"fitMode":"contain","transition":"fade"})` → BD fica com `fit_mode=contain`.
- Mecânica: o `<select>` só tem opções `black`/`adaptive`; o estado React `selectedFitMode` inicializa de `item.fitMode` (`"contain"` do estado optimista). Como `"contain"` não é opção, o browser **mostra** `black` mas o estado envia `contain` — divergência invisível para o utilizador.
- **Recomendação (não aplicada):** alinhar o optimista com o default persistido (`fitMode: "black"` na linha 403), ou alinhar `resolveObjectFit`/`mediaStyleFor` com os defaults do domínio. Divergência documentada; decisão pendente de revisão.

---

## 3. C — Vídeo offline: prova real no browser

`scripts/test-offline-video-real.ts` → **PASS (13/13)**

Bundle esbuild com imports **reais** (`downloadAsset` de `engine.ts`, `hasAsset`/`getAssetBlob`/`createObjectUrl`/`clearAllPlayerData` de `indexed-db.ts`, `classifyMediaError` de `media-types.ts`), servido a Chromium real (Playwright) por servidor HTTP temporário. Vídeo de teste: **WebM/VP8 real gerado no próprio browser** (canvas.captureStream + MediaRecorder; o Chromium do Playwright não traz H.264). Sem `.env.local`, sem serviços remotos.

| # | Classe | Teste | Resultado |
|---|---|---|---|
| 1 | INTEGRATION | `downloadAsset` real → `{cached:true}`; `hasAsset` true | ✓ |
| 2 | INTEGRATION | **MIME re-wrap**: servidor enviou `application/octet-stream`; IDB ficou `blob.type="video/webm"` (via `asset.mimeType`) | ✓ |
| 3 | INTEGRATION | **Integridade byte-a-byte**: SHA-256 do blob no IDB == original; tamanho igual (23 014 B) | ✓ |
| 4 | **REAL PLAYBACK** | `createObjectUrl` do IDB → `<video>`; `context.setOffline(true)` → `play()` real: `currentTime=0.32s`, `320x240`, `readyState=4`, `error=null` | ✓ |
| 5 | INTEGRATION | Cache ausente: `hasAsset` false; `createObjectUrl` → `null` | ✓ |
| 6 | INTEGRATION | Erro de rede real offline (`MediaError.code=4`, `navigator.onLine=false`) → `classifyMediaError` real → `MEDIA_LOAD_ERROR/network` | ✓ |
| 7 | INTEGRATION | Ficheiro truncado (30% dos bytes) → `downloadAsset` lança `Checksum mismatch`; **nada fica cacheado** | ✓ |
| 8 | INTEGRATION | 13 MB > limite 12 MB → `{cached:false, skipped:true}`; asset **não** entra no IDB | ✓ |
| 9 | UNIT | `classifyMediaError` 4/3/1 → `MEDIA_UNSUPPORTED`/`MEDIA_DECODE_ERROR`/`MEDIA_LOAD_ERROR` | ✓ |

**Evidência visual da reprodução offline:** `docs/diagnostics/offline-playback-evidence.png` (frame VP8 nº 52 pintado no elemento durante reprodução com rede desligada).

![Reprodução offline a partir do IndexedDB](offline-playback-evidence.png)

Nota de cobertura: o codec provado é VP8/WebM (único disponível no Chromium de teste). O caminho de código é independente do codec (fetch→blob→re-wrap→IDB→Object URL→`<video>`), mas H.264/MP4 fica como verificação recomendada em dispositivo real/TV.

---

## 4. D — Mapa de hunks para staging selectivo

`scripts/gap-lab/verify-hunk-map.ts` → **PASS** (21 hunks A/B/C incluídos, 58 excluídos; `git apply --check` sobre HEAD reconstruído OK; ficheiros puros HEAD+hunks == working tree; patch selectivo **não introduz imports novos** → compile-safe em HEAD).

### 4.1 Ficheiros PUROS (todos os hunks pertencem à correcção)

| Ficheiro | Fix | Hunks |
|---|---|---|
| `src/app/admin/playlists/actions.ts` | B | 6 (devolver `id` + `revalidatePath` ×4) |
| `src/features/playlists/playlist-builder.tsx` | B | 1 (inserção optimista com `id` real) |
| `src/player/playback/media-types.ts` | C | 1 (`classifyMediaError`: `online===false` no caso 4) |
| `src/player/cache/indexed-db.ts` | C | 1 (`createObjectUrl` com `expectedMimeType`) |
| `src/player/sync/engine.ts` | C | 4 (`mimeType` no asset + re-wrap pós-download) |

### 4.2 Ficheiros MISTOS (staging apenas por hunks — `git add -p`)

| Ficheiro | Incluir (HEAD -U0) | Excluir |
|---|---|---|
| `src/services/contents.ts` | **A:** hunks `@@ -30`, `@@ -155`, `@@ -159`, `@@ -1399`, `@@ -1431` (Zod `.nullable().optional()` + tratamento de `mediaAssetId===null`) | Drive-MT: imports `resolveMediaStorage*`/`media-mime`, branches `google_drive`, colunas `storageProvider`/`tenantId`, dedupe (~25 hunks) |
| `src/player/playback/playback-renderer-adapter.tsx` | **C:** hunks `@@ -666` (`createObjectUrl(assetId, asset?.mimeType)`) e `@@ -675` (bloco offline `MEDIA_LOAD_ERROR`) | PLAYER-PRO: audio-blocked/signals, cover native chrome, timer "piscar", slides de texto (~13 hunks) |

Compatibilidade dos hunks C do adapter com HEAD verificada: `signals` (media-signal), `MEDIA_ERROR_CODES` e `assets[].mimeType` (`EnginePlaybackItem`) **já existem em HEAD**.

### 4.3 Dependências e blocos inseparáveis

1. **`contents.ts`** — A e Drive-MT partilham o ficheiro; separação textual verificada, mas **proibido staging do ficheiro inteiro**.
2. **Cadeia de upload Drive (NÃO incluir em A/B/C):** `src/domain/media-mime.ts`(+teste, novos) + `src/app/api/admin/media/prepare/route.ts` + `src/features/media/direct-upload.ts` + hunks Drive de `contents.ts` formam **uma unidade inseparável** (`resolveDeclaredMediaMime` é importado por `contents.ts` e `direct-upload.ts`; `directUploadSupported` atravessa route↔client).
3. **`src/services/playlists.ts`** — o hunk presente (FORCE_SYNC via `@/services/device-commands`) é **PLAYER-PRO**, não B. Em HEAD, `addPlaylistItem` já devolve `id` (linha 212) → B não depende deste ficheiro.
4. **B depende em runtime da proposta A:** qualquer add/reorder de item chama `bumpPlaylistVersion()` → escreve `effective_playback_key`. Em BD existentes (coluna presente via `ensureSchema`) funciona; em BD fresca sem migração **0012**, falha com escrita órfã. Recomendado: staging de B **junto ou depois** da migração 0012.
5. **Dependência suave intra-C:** o hunk do adapter (`createObjectUrl` com mime) só produz efeito com o hunk de `indexed-db.ts`; compila sem ele (parâmetro opcional), mas devem viajar juntos.

---

## 5. Operações NÃO executadas (guardrails)

- ❌ `git add` / commit / push / deployment — índice intacto (0 ficheiros staged), HEAD em `9d4ee96`.
- ❌ Edição de `src/db/schema.ts`, migrações ou `_journal.json` — proposta A apresentada, a aguardar revisão.
- ❌ Migrações remotas; escrita em Turso/R2/Google Drive/Production.
- ❌ Uso de `.env.local` remoto — todos os testes com `DATABASE_URL`/`AUTH_TOKEN` sobre SQLite temporária em `%TEMP%`, `MEDIA_STORAGE_PROVIDER=local`.
- ❌ Alteração de playlists, caches ou assets reais — seeds sintéticos em BD descartável; IDB apenas na origem efémera do teste C.
- ❌ Compilação `tsc` da árvore sintética HEAD+A/B/C — verificação estática feita (sem imports novos); compilação completa recomendada como primeiro passo da fase de staging.

## 6. Cleanup

- Directórios temporários desta fase (`v360-b1-*`, `v360-b2-*`, `v360-c-*`, `v360-d-hunks-*`, `v360-diag-*` em `C:\Temp` e `%LOCALAPPDATA%\Temp`) — **removidos e verificados**.
- Pré-existentes não tocados: `v360-build-adb8e240`, `v360-mf-build-isolated` (anteriores a esta fase).
- `.next` (artefacto regenerável, 266 MB) removido duas vezes para libertar E: (estava com 9 MB livres; agora ~277 MB). **`scratch/` (587 MB, artefactos PLAYER-PRO) e `uploads/`, `data/` preservados integralmente.**
- Nota de ambiente: **E: está criticamente cheio** — causou falha de escrita do cache turbopack na 1ª execução do E2E. Recomenda-se libertação fora desta fase.

## 7. Artefactos criados nesta fase (untracked, preservados)

| Artefacto | Fase |
|---|---|
| `scripts/test-schema-drift-effective-playback-key.ts` | A |
| `scripts/test-playlist-action-integration.ts` | B1 |
| `scripts/e2e-playlist-builder-flow.ts` | B2 |
| `scripts/test-offline-video-real.ts` | C |
| `scripts/gap-lab/verify-hunk-map.ts` | D |
| `scripts/gap-lab/cjs-preload.cjs`, `scripts/gap-lab/stubs/{next-headers,next-cache}.cjs` | B1/B2 |
| `scripts/gap-lab/offline-video/entry.ts` | C |
| `docs/diagnostics/offline-playback-evidence.png` | C (evidência) |
| `docs/diagnostics/STAGING-FUNCTIONAL-FIX-GAPCLOSURE.md` | este relatório |

---

**Estado:** parado após este relatório, conforme instruído. Aguardo autorização explícita antes de qualquer staging, edição de schema/migrações ou correcção da divergência `fitMode`.
