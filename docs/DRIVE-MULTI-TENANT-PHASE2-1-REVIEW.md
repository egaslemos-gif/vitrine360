# Vitrine360 — Fase 2.1 Staging Readiness Review

| Campo | Valor |
|-------|--------|
| **Data** | 2026-10-16 |
| **Âmbito** | Google Drive multi-tenant (Fase 2) — riscos residuais |
| **Acções proibidas nesta revisão** | commit, push, deploy, migração, flag em produção, alterações de produto |
| **WIP** | Preservado (`git status` no início: PoP, PRD, Drive Fase 2, ffmpeg lab, …) |

Documentos relacionados:

- [DRIVE-MULTI-TENANT-PHASE2-PLAN.md](./DRIVE-MULTI-TENANT-PHASE2-PLAN.md)
- [DRIVE-MULTI-TENANT-PHASE2-REPORT.md](./DRIVE-MULTI-TENANT-PHASE2-REPORT.md)
- [DRIVE-MULTI-TENANT-PHASE2-CACHE.md](./DRIVE-MULTI-TENANT-PHASE2-CACHE.md)
- Checklist: [DRIVE-MULTI-TENANT-STAGING-CHECKLIST.md](./DRIVE-MULTI-TENANT-STAGING-CHECKLIST.md)

---

## Decisão final

# **NOT READY**

**Não autorizar piloto de staging que inclua upload ou reprodução dependente de Google Drive por tenant.**

Justificação principal: o mecanismo actual de selecção de pasta (**colar `folderId`**) **não** constitui autorização previsível sob `drive.file`. Conhecer o ID de uma pasta **não** concede acesso. Não existe Google Picker (nem criação de pasta pela app) no código. Sem isso, o piloto de upload deve permanecer **bloqueado** até correcção aprovada.

Piloto limitado apenas a UI OAuth / disconnect **sem** upload/playback Drive também **não** é recomendado como “staging readiness” da integração — não valida o valor do produto.

---

## Classificação de riscos

Legenda: **BLOQUEADOR** | **CORRECÇÃO NECESSÁRIA** | **ACEITÁVEL PARA PILOTO**

### 1. Google OAuth e acesso à pasta

| ID | Achado | Classe | Evidência |
|----|--------|--------|-----------|
| OAuth-CSRF | Cookie HttpOnly assinado `v360_drive_oauth` + comparação `state`; PKCE S256; callback limpa cookie | **ACEITÁVEL PARA PILOTO** | Código `google-drive-oauth.ts`, `callback/route.ts`; testes Fase 2 OAUTH-01/02 |
| OAuth-scopes | Pedido efectivo: só `https://www.googleapis.com/auth/drive.file` | **ACEITÁVEL PARA PILOTO** | `DRIVE_OAUTH_SCOPES`; authorize URL |
| OAuth-scope-check | `assertDriveFileScope(undefined)` **não falha** se Google omitir `scope` no token response | **CORRECÇÃO NECESSÁRIA** | Review FOLDER/OAUTH-01; linha `if (!scope) return` |
| OAuth-email | Connect usa `userinfo` sem scopes `openid email` → email frequentemente `null` | **CORRECÇÃO NECESSÁRIA** | Review OAUTH-02 (401 userinfo simulado → email null) |
| Folder-ID≠Auth | `files.get` 403 para pasta sem grant Picker; paste manual de ID **não** autoriza | **BLOQUEADOR** (upload) | Review FOLDER-01/02; `verifyDriveFolderAccess` |
| Folder-Picker | **Zero** integração Google Picker no UI; só input de `folderId` | **BLOQUEADOR** (upload) | Review FOLDER-03 (grep Picker negativo) |
| Folder-create | Não há criação de pasta app-owned via Drive API após OAuth | **BLOQUEADOR** (upload) | Inspecção `tenant-storage.ts` / panel |

**Conclusão §1:** CSRF/PKCE OK para um connect experimental. **Upload Drive bloqueado** até Picker **ou** `files.create` (pasta da app) + verificação.

Diferença documentada:

| Método | Autorização sob `drive.file` |
|--------|------------------------------|
| Colar `folderId` de uma pasta existente no Drive | **Não** autoriza por si. Só funciona se a app já tiver grant (Picker prévio / criada pela app). |
| Google Picker (não implementado) | Utilizador selecciona pasta → Google concede acesso per-file à app sob `drive.file`. |
| Criar pasta via API com o token OAuth (não implementado) | Pasta nasce “owned” pela app → `drive.file` suficiente. |

---

### 2. Desconexão e revogação

| ID | Achado | Classe | Evidência |
|----|--------|--------|-----------|
| Disc-wipe | Disconnect: revoke Google + limpa ciphertext + `provider=platform` + `DISCONNECTED` | **ACEITÁVEL PARA PILOTO** | Review DISC-01; `disconnectTenantDrive` |
| Disc-assets | Linhas `media_assets` com `storage_provider=google_drive` **não** migram | **ACEITÁVEL PARA PILOTO** (política) | Review DISC-03; alinhado ao plano Fase 2 |
| Disc-playback | Após disconnect (sem SA legado): proxy devolve **502**, não 200 silencioso | **ACEITÁVEL PARA PILOTO** | Review DISC-02 |
| Disc-UX | UI mostra estado + aviso “assets não migrados”; **sem** lista de assets órfãos / playbook ops | **CORRECÇÃO NECESSÁRIA** | `drive-connect-panel.tsx` |
| Revoke-cold | Refresh inválido (cache frio) → status `REVOKED` + `lastError` | **ACEITÁVEL PARA PILOTO** | Review REVOKE-01 |
| Revoke-warm | Access token em memória atrasa detecção de revogação até expirar cache (~1h) | **CORRECÇÃO NECESSÁRIA** | Review REVOKE-02 (cache quente ainda devolve token) |
| Player-fail | Manifest aponta `offlineUrl` → 502; sem UX dedicada “Drive desligado” no player | **CORRECÇÃO NECESSÁRIA** | Inspecção manifest + DISC-02 |

**Comportamento efectivo (sem alterar política):**

1. **Admin desliga Drive** → tokens apagados; novos uploads usam platform (`local`/`r2`); assets Drive antigos ficam no DB.
2. **Player pede asset Drive** → `resolveMediaStorageForAsset` falha → **502 Media unavailable** (log server).
3. **Refresh revogado (cache frio)** → `REVOKED` na config; UI mostra status/`lastError` no próximo load.
4. **Refresh revogado (cache quente)** → playback pode continuar até o access token expirar → depois falha.

---

### 3. HTTP Range e streaming

| ID | Achado | Classe | Evidência |
|----|--------|--------|-----------|
| Route-206 | `GET /api/device/media/:id` + Drive mock → **206**, `Content-Range`, `Content-Length`, bytes correctos | **ACEITÁVEL PARA PILOTO** | Review ROUTE-01/02 (rota completa, não só helper) |
| Route-416 | Range fora do ficheiro → **416** + `bytes */N` | **ACEITÁVEL PARA PILOTO** | Review ROUTE-03 |
| Route-chunk | Cap `MEDIA_RANGE_MAX_CHUNK` (4 MB) aplicado no parse | **ACEITÁVEL PARA PILOTO** | ROUTE-04; `http-range.test.ts` 14/14 |
| Route-503 | Upstream Drive 503 → resposta **502** (não silenciosa) | **ACEITÁVEL PARA PILOTO** | Review ROUTE-05 |
| Mem-fallback | Se `getObjectRange` falha, fallback `getObject` carrega **ficheiro inteiro** em memória | **CORRECÇÃO NECESSÁRIA** | `device/media` `readSlice` / legacy path |
| Live-Google | Range **não** validado contra Google Drive real nem Hisense | **BLOQUEADOR** (certificação TV/staging media) | Não testado |
| Large-file | Ficheiro >4 MB com múltiplos 206 sequenciais só coberto com fixture 100 B | **CORRECÇÃO NECESSÁRIA** (antes de piloto media) | Limite do review mock |

Helpers isolados (`parseRangeHeader`) **não** foram considerados prova suficiente; a Fase 2.1 exigiu a **rota** `deviceMediaGet`.

---

### 4. Isolamento multi-tenant

| ID | Achado | Classe | Evidência |
|----|--------|--------|-----------|
| Iso-read | Device B + asset A → **404** (`tenant_id` no WHERE) | **ACEITÁVEL PARA PILOTO** | Review ISO-01 |
| Iso-auth | Sem Bearer → **401** | **ACEITÁVEL PARA PILOTO** | Review ISO-02 |
| Iso-folder | Tenant B sem connect não define pasta | **ACEITÁVEL PARA PILOTO** | Review ISO-03 |
| Iso-upload | Upload resolve provider por `tenantId` da sessão | **ACEITÁVEL PARA PILOTO** | Fase 2 UPLOAD-01/02 |
| Iso-admin-APIs | `requireSession("manage_contents")` + `session.tenantId` | **ACEITÁVEL PARA PILOTO** | Rotas `admin/storage/drive/*` |
| Iso-callback | Callback confia `tenantId` do cookie OAuth (15 m), sem revalidar sessão activa | **CORRECÇÃO NECESSÁRIA** (hardening) | `callback/route.ts` |
| Iso-delete | Delete media usa `resolveMediaStorageForAsset` + tenant no service | **ACEITÁVEL PARA PILOTO** | `contents.ts` (Fase 2) |

---

## Testes executados (resultados reais)

| Comando | Resultado |
|---------|-----------|
| `npx tsx scripts/review-drive-mt-phase2-1.ts` | **PASS 18/18** |
| `npx tsx scripts/test-drive-multi-tenant.ts` | **PASS 15/15** |
| `npx tsx --test src/lib/http-range.test.ts` | **PASS 14/14** |
| Commit / push / deploy / migrate | **Não executados** |
| Google Drive live / Hisense | **Não executados** |

Script de revisão (só evidência, sem alteração de produto): `scripts/review-drive-mt-phase2-1.ts`.

---

## Limitações não verificadas

1. Google OAuth live (consent screen, refresh_token real, scope exacto no token response).
2. Google Picker end-to-end.
3. Upload real para pasta Drive e listagem no Drive UI.
4. Range / MP4 seeking em Hisense / VIDAA / Sraf.
5. Soak de ficheiros multi-MB / timeout Vercel sob carga.
6. Concorrência multi-instance do cache de access token (Map in-process).
7. Migração `0011` em Turso staging (propositadamente não aplicada).

---

## Correcções propostas (aguardar aprovação — **não implementadas**)

### P0 — desbloqueiam piloto de upload

1. **Google Picker** (ou fluxo “criar pasta Vitrine360” via `files.create`) após OAuth; remover paste cego de `folderId` como caminho feliz.
2. Persistir pasta **só** após grant verificado (Picker token / create).
3. Teste de integração staging com Drive real (upload + Range 206).

### P1 — antes de piloto media

4. Invalidar cache de access token no disconnect **e** ao detectar refresh inválido; opcional TTL mais curto.
5. Falhar connect se `scope` omitido ou não incluir `drive.file`.
6. Obter email via scope adicional mínimo **ou** `about.get` Drive — não `userinfo` sem openid.
7. Evitar fallback `getObject` full-buffer para Drive em rotas de proxy (falhar o range em vez de OOM).
8. Callback: revalidar sessão admin + `session.tenantId === tx.tenantId`.
9. UX admin/player para assets Drive órfãos após disconnect/REVOKED.

### P2

10. Feature flag staging-only + runbook ops.
11. Métricas de 502 Drive no heartbeat/diagnostics.

---

## Critério de saída desta revisão

| Pergunta | Resposta |
|----------|----------|
| Autorizar piloto staging **com upload Drive**? | **Não** |
| Autorizar deploy / migrate / flag produção? | **Não** |
| Próximo passo | Aprovar correcções P0 (Picker ou create-folder); re-correr Fase 2.1 |

---

*Fim da revisão Fase 2.1 — NOT READY*
