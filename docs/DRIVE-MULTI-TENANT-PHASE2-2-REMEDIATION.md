# Vitrine360 — Google Drive Multi-Tenant Fase 2.2 Remediation

**Data:** 2026-10-16  
**Âmbito:** Correcções P0/P1 após [DRIVE-MULTI-TENANT-PHASE2-1-REVIEW.md](./DRIVE-MULTI-TENANT-PHASE2-1-REVIEW.md) (**NOT READY**).  
**Decisão desta fase:** `READY FOR PHASE 2.1 RE-REVIEW`  
**Não autorizado nesta fase:** piloto staging, deploy, migração Turso, activação em produção.

---

## 1. Resumo executivo

A Fase 2.2 implementou a **Opção B** (pasta criada pela aplicação) e fechou os bloqueadores P1 de scopes, identidade, cache/revogação e memória no streaming. Testes unitários/isolados com mocks Google: **19/19** (`test:drive-mt-2-2`) + **15/15** (`test:drive-mt`). TypeScript e build: **PASS**. Lint do âmbito Drive: sem erros nos ficheiros alterados (lint global do repo tem avisos/erros pré-existentes fora deste âmbito).

**Prova live Google Drive / Hisense:** não executada — depende de credenciais e revisão independente. Mocks ≠ integração real.

---

## 2. Decisão arquitectural (P0) — Opção B

| Escolha | Detalhe |
|---------|---------|
| **Opção** | B — pasta dedicada criada via Drive API após OAuth |
| **Não nesta fase** | Google Picker; paste manual de `folderId` |
| **Scope** | Continua apenas `https://www.googleapis.com/auth/drive.file` (sem expansão) |
| **CONNECTED** | Só após: scope confirmado → identidade (`about.get`) → create folder → `files.get` verify |

### Fluxo pós-OAuth

1. `exchangeDriveCode` + `assertDriveFileScope` (fail-closed se omitido/insuficiente).
2. `fetchDriveAccountIdentity` via `drive/v3/about?fields=user(...)` (compatível com `drive.file`; sem `openid`/`userinfo`).
3. Persistência temporária `ERROR` com refresh token cifrado.
4. `createTenantDriveFolder` (`mimeType=folder`, `appProperties.v360` + `tenantId`).
5. `verifyDriveFolderAccess` — se falhar: revoke refresh, limpar tokens, **não** declarar `CONNECTED`.
6. Upsert `CONNECTED` + `googleFolderId` + email.

### Limitações — pastas existentes

- Pastas pré-existentes no Drive do utilizador **não** são suportadas sob `drive.file` sem Picker (concessão explícita).
- `setTenantDriveFolder` e `POST .../drive/folder` devolvem `DRIVE_FOLDER_MANUAL_DISABLED`.
- Religar cria **nova** pasta app-owned; assets Drive antigos permanecem com `storage_provider=google_drive` no DB mas playback falha até reconnect com tokens válidos ou re-upload para platform.

### Compatibilidade `drive.file`

Ficheiros criados pela app (upload resumable com `parents: [folderId]`) ficam no âmbito `drive.file`. Pastas/ficheiros que a app não criou e o utilizador não partilhou via Picker **não** são acessíveis — comportamento esperado e documentado na UI.

---

## 3. Correcções P1

### 3.1 Scopes (`assertDriveFileScope`)

| Estado | Comportamento |
|--------|----------------|
| `confirmed` | Contém `drive.file` (ou `drive` completo) |
| `insufficient` | Scope presente mas sem drive.file → throw |
| `unverifiable` | Scope omitido/vazio → throw (`DRIVE_SCOPE_UNVERIFIABLE`) |

Connect com scope omitido ou insuficiente **não** grava `CONNECTED`.

### 3.2 Identidade

- Removida a dependência de `userinfo` sem scopes `openid`/`email`.
- Identidade obrigatória via Drive `about.user.emailAddress`; falha → revoke + `ERROR`, sem `CONNECTED`.
- Tokens Google **nunca** enviados ao browser/player/device.

### 3.3 Cache / revogação

| Evento | Comportamento |
|--------|----------------|
| Access token em cache | TTL ≤ **5 min** (`ACCESS_TOKEN_CACHE_MAX_MS`) |
| Disconnect | `invalidateTenantDriveAccessCache` + revoke Google + wipe refresh |
| Refresh `invalid_grant` / 400/401 | Status `REVOKED`, wipe refresh; `folderId` pode ficar para auditoria |
| Refresh 5xx / `temporary` | **Não** marca `REVOKED`; cache invalidado; erro sobe |
| 401/403 em media Drive | Invalida cache do tenant; proxy devolve **502** |

**Assets após disconnect:** linhas `media_assets` com `google_drive` **não** são migradas; novos uploads usam platform; playback Drive → 502 até religar ou reenviar.

**Residual:** enquanto um access token em cache ainda for aceite pelo Google (até ~5 min), a detecção de revogação no Google Account pode atrasar-se; refresh path e cold cache cobrem o caso permanente.

### 3.4 Streaming / memória

- Device media (`/api/device/media/[assetId]`): para `google_drive`, **nunca** faz fallback para `getObject` completo após falha de Range.
- Sem tamanho/`getObjectRange`: Drive → **502** fail-closed.
- `GoogleDriveTenantProvider.getObject`: hard cap **2 MiB** (probes); vídeos grandes → erro explícito “use Range”.
- Range 206 / 416 / `Content-Range` / `Content-Length` preservados; auth device + filtro `tenant_id` mantidos.
- Admin `/api/media/[...key]`: preferência por `getObjectRange` / chunk inicial (sem full download Drive).

---

## 4. Ficheiros alterados / adicionados (âmbito 2.2)

### Novos / núcleo Drive

| Path | Papel |
|------|--------|
| `src/services/tenant-storage.ts` | Connect Option B, cache, disconnect, revoke |
| `src/services/media/google-drive-tenant-provider.ts` | Provider + create/verify folder + getObject cap |
| `src/lib/google-drive-oauth.ts` | classify/assert scope, identity `about.get` |
| `src/lib/drive-token-crypto.ts` | AES-GCM tokens |
| `src/app/api/admin/storage/drive/**` | status/connect/callback/disconnect; folder disabled |
| `src/features/storage/drive-connect-panel.tsx` | UI Option B (sem paste folderId) |
| `drizzle/0011_tenant_storage_configs.sql` | Schema (não aplicada a staging/prod nesta fase) |
| `scripts/test-drive-mt-phase2-2.ts` | Suite remediação 2.2 |
| `scripts/test-drive-multi-tenant.ts` | Suite MT actualizada Option B |
| `docs/DRIVE-MULTI-TENANT-PHASE2-2-REMEDIATION.md` | Este relatório |
| `docs/DRIVE-MULTI-TENANT-STAGING-CHECKLIST.md` | Actualizado para Option B / gate 2.1 re-review |

### Rotas / media tocadas

| Path | Alteração |
|------|-----------|
| `src/app/api/device/media/[assetId]/route.ts` | Sem fallback full-buffer para Drive; invalidate cache em 401/403 |
| `src/app/api/media/[...key]/route.ts` | Preferência Range / evitar full getObject Drive |
| `src/services/contents.ts` / `manifest.ts` / `media/index.ts` | Resolução provider por tenant |
| `.env.example` | `TENANT_DRIVE_ENABLED=false` documentado |
| `package.json` | script `test:drive-mt-2-2` |

**WIP preservado:** PoP, PRD, ffmpeg lab, docs PLAYER-PRO-*, etc. — sem commit/push/deploy.

**Default:** `TENANT_DRIVE_ENABLED` ausente/`false` → APIs connect desactivadas.

---

## 5. Testes executados (evidência)

### Classificação

| Tipo | Suite / comando | Prova? |
|------|-----------------|--------|
| Unitário / isolado + **mocks Google** | `npm run test:drive-mt-2-2` | Comportamento app + contratos HTTP mock |
| Unitário / isolado + mocks | `npm run test:drive-mt` | Regressão multi-tenant Option B |
| Isolamento tenant (platform) | `npm run test:tenant` | Pass |
| Domínio | `npm run test:domain` | Pass |
| TypeScript | `npx tsc --noEmit` | Pass |
| Build | `npm run build` | Pass |
| Lint âmbito Drive | eslint em ficheiros Drive | Sem issues Drive |
| Lint repo completo | `npm run lint` | Falha por erros/avisos **pré-existentes** fora do âmbito |
| **Live Google Drive** | — | **Não executado** (credenciais / contas reais) |
| **Hisense / device** | — | **Não executado** |

### `test:drive-mt-2-2` — 19/19 PASS (2026-10-16)

```
PASS SCOPE-01 omitted → unverifiable / assert throws
PASS SCOPE-02 insufficient → throws
PASS SCOPE-03 drive.file confirmed
PASS SCOPE-04 connect rejects omitted scope
PASS SCOPE-05 connect rejects insufficient scope
PASS P0-01 connect creates folder + CONNECTED
PASS P0-02 manual folderId API disabled
PASS P0-03 folder create failure → not CONNECTED
PASS P0-04 identity failure → not CONNECTED
PASS ISO-01 upload A uses Drive; B uses platform
PASS ROUTE-01 device A Range 206
PASS ROUTE-02 device B cross-tenant → 404
PASS ROUTE-03 416 unsatisfiable
PASS MEM-01 getObject refuses large Drive object
PASS REVOKE-01 temporary refresh 503 does not mark REVOKED
PASS REVOKE-02 invalid_grant → REVOKED + wipe refresh
PASS DISC-01 disconnect + existing asset stays google_drive
PASS COMPAT-01 local asset still resolves local
PASS FLAG-01 default disabled path
NOTE: All Google HTTP calls were mocked — not live Drive proof.
```

### `test:drive-mt` — 15/15 PASS

Inclui CRYPTO, OAUTH PKCE/`drive.file`, CONNECT Option B, FOLDER manual disabled, UPLOAD A/B, ISOLATION, RANGE helpers, EXISTING local, DISCONNECT, FLAG, DEVICE filter pattern.

### Mapeamento aos requisitos obrigatórios

| # | Requisito | Cobertura 2.2 | Tipo |
|---|-----------|---------------|------|
| 1 | Autorização pasta válida/inválida | P0-01 / P0-03 | Mock |
| 2 | Scope omitido/insuficiente | SCOPE-01..05 | Unit + mock connect |
| 3 | Ligação / desconexão | P0-01, DISC-01 | Mock |
| 4 | Revogação + recuperação | REVOKE-01/02; warm-cache residual documentado | Mock |
| 5 | Isolamento A/B upload+leitura | ISO-01, ROUTE-02 | Mock + DB isolada |
| 6 | Streaming Range 206/416 | ROUTE-01/03 | Mock provider + route |
| 7 | Ficheiros grandes / upstream | MEM-01; 502 path Drive | Mock |
| 8 | Assets local/R2 | COMPAT-01 | Isolado |
| 9 | Regressão TSC/build/suites | tsc, build, domain, tenant, drive-mt* | Real (local) |

**Dependência externa para validação real:** conta Google de teste, OAuth client com redirect local/staging, `TENANT_DRIVE_ENABLED=true` só em env não-prod, migração `0011` só em DB staging após gate. **Não simulado como PASS.**

---

## 6. Riscos residuais

1. **Sem prova live** de create-folder / upload / Range 206 contra Google API real.
2. **Cache access token ≤5 min** pode atrasar detecção de revoke no Google Account até refresh/cold path.
3. **Hisense/VIDAA** não certificados (ver [DRIVE-MULTI-TENANT-PHASE2-CACHE.md](./DRIVE-MULTI-TENANT-PHASE2-CACHE.md)).
4. **Migração `0011`** ainda não aplicada a qualquer DB partilhada (correcto para esta fase).
5. Religar cria pasta nova; ficheiros na pasta antiga permanecem no Drive do utilizador (órfãos app) — limpeza manual fora de âmbito.
6. Lint global do monólito Next não está limpo (pré-existente); não bloqueia a remediação Drive se o âmbito Drive estiver limpo.

---

## 7. O que ainda depende de validação externa

- Re-review independente Fase 2.1 sobre este relatório e o diff.
- Consentimento explícito para piloto staging (checklist §0).
- Aplicar `0011` **só** em Turso/DB staging.
- Teste vivo: OAuth → pasta → upload → Range → disconnect → revoke Google.
- Isolamento live com dois tenants / duas contas Google.
- Gate Hisense manual.

---

## 8. Decisão

| Item | Valor |
|------|--------|
| **Fase 2.2** | Concluída (código + testes mock + documentação) |
| **Decisão** | **`READY FOR PHASE 2.1 RE-REVIEW`** |
| Autorizar staging / upload-playback Drive? | **Não** — só após re-review e checklist §0 |
| Deploy / migrate prod / flag prod? | **Não** |

Revisor: usar [DRIVE-MULTI-TENANT-STAGING-CHECKLIST.md](./DRIVE-MULTI-TENANT-STAGING-CHECKLIST.md) apenas **depois** de actualizar a decisão 2.1 para READY / READY WITH CONDITIONS.
