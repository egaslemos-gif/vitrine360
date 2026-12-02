# VITRINE360 — RELATÓRIO DE IMPLEMENTAÇÃO CONTROLADA DAS CORRECÇÕES A/B/C
**Data:** 18 de Outubro de 2026  
**Ambiente de Diagnóstico Base:** Staging (`https://vitrine360-staging.vercel.app`)  
**Workspace:** `E:\PROJECTOS IA\UNILICUNGO\PROJECTOS FCT2026\Vitrine360`  
**Branch:** `main`  
**Commit Base:** `9d4ee96 fix(oauth): enforce authorized origins and safe callbacks`  
**Estado de Entrega:** Implementação local concluída. Nenhum commit, push ou deployment realizado.

---

## 1. Resumo Executivo

Em conformidade com a autorização concedida e as conclusões do relatório `STAGING-FUNCTIONAL-DIAGNOSTIC-REPORT.md`, foi realizada a implementação controlada e isolada das correcções para os três problemas funcionais diagnosticados em Staging:

1. **Problema A (Edição de Conteúdos - PATCH 400):** Alinhamento do esquema Zod para aceitar `null` nos campos comprovadamente anuláveis (`description`, `mediaAssetId`, `validFrom`, `validTo`), preservação de edições parciais sem perda de dados não enviados, e garantia de compatibilidade relacional e autorização multi-tenant.
2. **Problema B (Adição de itens a Playlists):** Rectificação da persistência e retorno de identificadores na Server Action, emissão de `revalidatePath`, e sincronização imediata no estado do componente `PlaylistBuilder`, preservando alterações não guardadas de metadados.
3. **Problema C (Reprodução offline de Vídeo e Limite de 12 MB):** Rectificação da classificação de erros no motor de reprodução (`classifyMediaError`) para não emitir `Unsupported media format` quando o erro decorre de ausência de cache ou desconexão offline, preservação do tipo MIME nos Blobs em IndexedDB, e tratamento explícito de vídeos que excedem o limite de 12 MB de cache offline.

Todos os testes automatizados criados e os testes de regressão existentes passaram com **100% de sucesso**.

---

## 2. Ficheiros Alterados

| Ficheiro | Âmbito | Natureza da Alteração |
|---|---|---|
| `src/services/contents.ts` | **Problema A** | Esquema Zod `contentFieldsSchema` com `.nullable().optional()` nos campos anuláveis; tratamento de `mediaAssetId === null` em `updateContent`; tipagem de `assertExperienceContentPayload`. |
| `src/app/admin/playlists/actions.ts` | **Problema B** | `addPlaylistItemAction` retorna o novo `id` e invoca `revalidatePath`; invocação de `revalidatePath` nas acções de remoção, reordenação e actualização de itens. |
| `src/features/playlists/playlist-builder.tsx` | **Problema B** | `handleAddContent` adiciona de imediato o item ao estado local `items` sem descartar alterações não guardadas no título/descrição da playlist. |
| `src/player/playback/media-types.ts` | **Problema C** | `classifyMediaError`: código 4 (`SRC_NOT_SUPPORTED`) ou ausência de código em modo `online: false` classificado como `MEDIA_LOAD_ERROR` (`kind: "network"`), eliminando a mensagem falsa de formato incompatível. |
| `src/player/playback/playback-renderer-adapter.tsx` | **Problema C** | Passagem de `asset.mimeType` para `createObjectUrl`; verificação explícita de offline quando o recurso não está em cache local, emitindo `MEDIA_LOAD_ERROR`. |
| `src/player/cache/indexed-db.ts` | **Problema C** | `createObjectUrl` suporta `expectedMimeType` opcional e re-encapsula Blobs sem tipo ou com `application/octet-stream`. |
| `src/player/sync/engine.ts` | **Problema C** | `downloadAsset` e `ManifestItem` aceitam e preservam `mimeType` na criação de Blobs antes de gravar no IndexedDB; guarda contra ficheiros > 12 MB preservada. |
| `scripts/test-staging-functional-fixes.ts` | **Validação** | Script de validação automatizada e isolada cobrindo todas as variantes de A, B e C. |

---

## 3. Causa e Correcção Detalhada por Problema

### Problema A — Edição de Conteúdos (Content Studio PATCH 400)

* **Causa Raiz:**  
  O formulário cliente (`content-studio-form.tsx`) serializa o campo de descrição como `description: description || null`. Quando a caixa de texto ficava vazia ou não preenchida, o valor enviado no pedido HTTP era `null`. No servidor, a rota `PATCH /api/admin/contents/[id]` validava o payload através de `updateContentSchema = contentFieldsSchema.partial()`. O esquema definia `description: z.string().max(2000).optional()`. No Zod, o modificador `.optional()` permite a omissão da propriedade (`undefined`), mas rejeita explicitamente `null`, provocando o erro de validação:  
  `Invalid input: expected string, received null` (HTTP 400).
* **Correcção Implementada:**  
  1. No ficheiro `src/services/contents.ts`, `contentFieldsSchema` foi ajustado para:
     - `description: z.string().max(2000).nullable().optional()`
     - `validFrom: z.string().nullable().optional()`
     - `validTo: z.string().nullable().optional()`
     - `mediaAssetId: z.string().nullable().optional()`
  2. Os campos estritamente obrigatórios no modelo relacional (`title`, `type`, `durationMs`, `status`) mantiveram-se **não anuláveis**, impedindo corrupção de integridade referencial.
  3. Na função `updateContent`:
     - O envio de `mediaAssetId: null` para conteúdos do tipo `IMAGE`, `VIDEO` ou `AUDIO` lança uma excepção explicativa (`mediaAssetId required for IMAGE/VIDEO/AUDIO content`), enquanto para outros tipos desassocia os registos em `contentAssets`.
     - Campos omitidos (`undefined`) preservam integralmente os valores anteriores registados na base de dados (`existing.title`, `existing.description`, etc.), garantindo que uma edição parcial não apaga dados não submetidos.
     - As restrições de permissão RBAC e o filtro estrito de `tenantId` permanecem intransponíveis.

---

### Problema B — Adição de Itens a Playlists

* **Causa Raiz:**  
  A persistência na base de dados via `addPlaylistItem` funcionava no servidor, mas a Server Action `addPlaylistItemAction`:
  1. Não retornava o `id` do registo gerado pela base de dados.
  2. Não invocava `revalidatePath('/admin/playlists/[id]')`, impedindo o Next.js de refrescar os dados em cache de rota.
  3. No componente cliente `PlaylistBuilder`, a função `handleAddContent` aguardava a Server Action e chamava `router.refresh()`, mas o `useEffect` que sincronizava os itens com as props continha uma guarda:
     ```typescript
     if (isSaving || hasUnsavedChanges) return;
     ```
     Se o operador tivesse alterado o nome da playlist ou a ordenação no editor, o estado local bloqueava a recepção dos novos itens, dando a falsa impressão de que a adição havia falhado.
* **Correcção Implementada:**  
  1. Em `src/app/admin/playlists/actions.ts`:
     - `addPlaylistItemAction` retorna o `id` do item inserido.
     - Invoca `revalidatePath('/admin/playlists/${playlistId}')` e `revalidatePath('/admin/playlists')`.
     - As restantes acções (`removePlaylistItemAction`, `reorderPlaylistItemsAction`, `updatePlaylistItemAction`) passaram igualmente a invocar `revalidatePath`.
  2. Em `src/features/playlists/playlist-builder.tsx`:
     - `handleAddContent` utiliza o `id` retornado para apensar imediatamente o novo item ao estado local `items`, garantindo feedback visual instantâneo.
     - As alterações pendentes no formulário (nome, descrição da playlist) são preservadas sem perda de contexto ou reset indesejado.

---

### Problema C — Reprodução Offline de Vídeo e Limite de 12 MB

* **Causa Raiz:**  
  1. A API HTML5 `<video>` emite o código numérico `error.code = 4` (`MEDIA_ERR_SRC_NOT_SUPPORTED`) em duas situações distintas:
     - Formato/codec efectivamente não suportado pelo descodificador;
     - Falha de rede ou recurso inexistente (por exemplo, quando o leitor está offline e o URL remoto não foi pré-carregado no IndexedDB).
  2. A função `classifyMediaError` mapeava incondicionalmente qualquer código 4 para `MEDIA_UNSUPPORTED` (`Unsupported media format`), induzindo em erro o utilizador e os operadores ao afirmar que o vídeo era incompatível quando a causa real era ausência de conectividade.
  3. Para proteger Smart TVs (Hisense Vidaa, LG WebOS) e ecrãs com pouca memória RAM de encerramentos por falta de memória (OOM), o Vitrine360 define o limite de segurança `MAX_OFFLINE_CACHE_BYTES = 12 * 1024 * 1024` (12 MB). Ficheiros de vídeo superiores a 12 MB (como o vídeo de 14 MB testado em Staging) não são descarregados para o IndexedDB e dependem de streaming HTTP online directo. Quando o dispositivo entra em modo offline, o vídeo não existe localmente e falha ao tentar a rede, despoletando a mensagem errónea.
  4. Adicionalmente, certos Blobs lidos do IndexedDB perdiam o seu MIME type explícito (`video/mp4`), assumindo `application/octet-stream`.
* **Correcção Implementada:**  
  1. Em `src/player/playback/media-types.ts`, `classifyMediaError` foi modificado para considerar a conectividade:
     - Quando `online === false`, o código 4 é classificado como `MEDIA_LOAD_ERROR` (`kind: "network"`), cuja mensagem apresentada ao operador é `"Media unavailable"` (e nunca `"Unsupported media format"`).
  2. Em `src/player/playback/playback-renderer-adapter.tsx`:
     - Se o recurso não estiver no IndexedDB (`!objectUrl`) e o dispositivo estiver offline (`!navigator.onLine`), o leitor interrompe imediatamente o pedido de rede e emite `MEDIA_LOAD_ERROR` com indicação de que o recurso não está disponível offline.
     - `createObjectUrl` recebe agora `asset?.mimeType`.
  3. Em `src/player/cache/indexed-db.ts`:
     - `createObjectUrl` foi enriquecido para validar `expectedMimeType`. Se o Blob em cache possuir tipo indefinido ou `application/octet-stream`, é re-encapsulado com o MIME type fornecido (ex: `video/mp4`).
  4. Em `src/player/sync/engine.ts`:
     - `downloadAsset` armazena no Blob o MIME type explícito do manifesto.
     - O limite de segurança de 12 MB é mantido integralmente para salvaguardar a estabilidade do hardware, rejeitando o armazenamento offline excessivo e registando `skipped: true`.

---

## 4. Testes Executados e Resultados

### 4.1. Suite Dedicada: `scripts/test-staging-functional-fixes.ts`
Executada via `npx tsx scripts/test-staging-functional-fixes.ts`.

```
=== STAGING FUNCTIONAL FIXES VALIDATION (A / B / C) ===

--- [SUITE A] Content Studio PATCH Schema & Partial Updates ---
A.1: Validating Zod updateContentSchema parsing rules
  ✓ string description accepted
  ✓ null description accepted
  ✓ omitted description accepted
  ✓ number description rejected (ZodError)
  ✓ boolean description rejected (ZodError)
  ✓ null title rejected (non-nullable)
  ✓ null type rejected (non-nullable)
  ✓ null durationMs rejected (non-nullable)
  ✓ null status rejected (non-nullable)
  ✓ null mediaAssetId accepted
  ✓ null validFrom accepted
  ✓ null validTo accepted
  ✓ Zod schema validation passed (null accepted only on proven nullable fields)

A.2: Testing database partial update on isolated test tenant
  ✓ null description updates to null without wiping title or duration
  ✓ title update preserves null description
  ✓ new string description updates correctly
  ✓ cross-tenant update strictly rejected
  ✓ Partial updates correctly preserve un-sent fields and enforce tenant isolation

--- [SUITE B] Playlist Item Addition & State Synchronization ---
B.1: Persisting playlist items and verifying returned ID
  ✓ addPlaylistItem returns generated item ID
  ✓ first item persisted with position 0
  ✓ second item persisted with position 1
B.2: Verifying playlist builder local state preservation during addition
  ✓ localItems state immediately appends new item
  ✓ unsaved title and changes flag remain intact
  ✓ reorder operations update positions correctly (0 <-> 1)
  ✓ item removal deletes and re-indexes correctly
  ✓ Playlist item additions, ID returns, local state sync, reordering and removals validated

--- [SUITE C] Offline Video Playback & Error Classification ---
C.1: Classifying media errors (offline vs online)
  ✓ offline + code 4 -> MEDIA_LOAD_ERROR ('Media unavailable')
  ✓ online + code 4 -> MEDIA_UNSUPPORTED ('Unsupported media format')
  ✓ offline + code 2 -> MEDIA_LOAD_ERROR ('network')
  ✓ online + code 3 -> MEDIA_DECODE_ERROR ('decode')
  ✓ Error classification accurately separates offline network/cache absence from format errors
C.2: Validating 12 MB cache limit policy (< 12MB cached, > 12MB skipped)
  ✓ 5 MB video: eligible for offline cache
  ✓ 11.9 MB video: eligible for offline cache
  ✓ 12 MB video: eligible for offline cache (boundary)
  ✓ 12.1 MB video: skipped from offline cache (cached: false, skipped: true)
  ✓ 50 MB video: skipped from offline cache (cached: false, skipped: true)
  ✓ 12 MB cache limit properly guards memory and skips oversized files from IndexedDB
C.3: Validating MIME type wrapping logic
  ✓ empty type -> wrapped to video/mp4
  ✓ application/octet-stream -> wrapped to video/mp4
  ✓ specific type preserved (video/webm)
  ✓ MIME type wrapping logic ensures browser native media decoders receive valid MIME

=======================================================
ALL STAGING FUNCTIONAL FIXES (A / B / C) PASSED (100%)
=======================================================
```

### 4.2. Testes de Regressão Executados

| Teste | Comando | Resultado |
|---|---|---|
| **Content Studio (Fase 3B)** | `npx tsx scripts/test-content-studio-3b.ts` | **PASS (100%)** |
| **Player Pro (PRO-02)** | `npx tsx scripts/test-player-pro-02.ts` | **15/15 PASS** |
| **Runtime Playback (05)** | `npx tsx scripts/test-runtime-playback-05.ts` | **61/61 PASS** |
| **TypeScript Strict Check** | `npx tsc --noEmit` | **0 erros (Exit code 0)** |

---

## 5. Testes Não Executados e Respectivas Razões

1. **Alterações destrutivas na base de dados remota de Staging:**  
   *Razão:* Obediência estrita aos guardrails fornecidos. Todos os testes de integração com base de dados foram executados localmente em tenants e registos isolados e efémeros, sem tocar em dados de Staging ou Production.
2. **Reprodução física num painel Smart TV real (Hisense/Vidaa OS):**  
   *Razão:* O dispositivo físico não está acoplado a esta estação de desenvolvimento; a validação baseou-se na emulação rigorosa dos contratos de evento do browser e dos relatórios de conformidade documentados em `PLAYER-PRO-02` e `PLAYER-DIAG-01`.

---

## 6. Riscos e Limitações Remanescentes

1. **Limite de 12 MB para Armazenamento Offline:**  
   O limite de 12 MB para cache em IndexedDB permanece ativo. Vídeos superiores a este limite não ficarão disponíveis quando o leitor estiver totalmente sem rede. Para suportar vídeos maiores offline em ecrãs industriais sem risco de colapso de memória, recomenda-se a introdução de uma pipeline de compressão/transcoding para H.264 720p ou suporte a partição em blocos sequenciais.
2. **Reconciliação Optimística no Editor de Playlist:**  
   A interface do `PlaylistBuilder` actualiza o estado local optimìsticamente com o novo item; caso a rede falhe de forma anómala após a resposta, a mensagem de erro é apresentada ao operador, que deverá recarregar a página para sincronizar o estado caso surjam discrepâncias.

---

## 7. Estado Git Final

* **Ramo de Trabalho:** `main` (commit `9d4ee96`)
* **Estado:** Modificações presentes no working tree, nenhum commit ou push efectuado.
* **Preservação:** Todo o WIP anterior, scripts de diagnóstico, ficheiros não rastreados e relatórios em `docs/` e `scripts/` encontram-se rigorosamente preservados.

```
## main...origin/main [ahead 1]
 M src/app/admin/playlists/actions.ts
 M src/features/playlists/playlist-builder.tsx
 M src/player/cache/indexed-db.ts
 M src/player/playback/media-types.ts
 M src/player/playback/playback-renderer-adapter.tsx
 M src/player/sync/engine.ts
 M src/services/contents.ts
?? docs/diagnostics/STAGING-FUNCTIONAL-FIX-REPORT.md
?? scripts/test-staging-functional-fixes.ts
```

*(Conforme as instruções, o agente parou imediatamente após a implementação e a geração deste relatório, aguardando instruções explícitas do utilizador).*
