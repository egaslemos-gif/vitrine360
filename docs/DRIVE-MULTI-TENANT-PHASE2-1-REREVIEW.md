# Vitrine360 — Fase 2.1 RE-REVIEW (pós remediação 2.2)

| Campo | Valor |
|-------|--------|
| **Data** | 2026-10-16 |
| **Âmbito** | Reavaliação Google Drive multi-tenant após [PHASE2-2-REMEDIATION](./DRIVE-MULTI-TENANT-PHASE2-2-REMEDIATION.md) |
| **Baseline** | [PHASE2-1-REVIEW](./DRIVE-MULTI-TENANT-PHASE2-1-REVIEW.md) — **NOT READY** |
| **Acções nesta revisão** | Inspecção de código + testes locais seguros apenas |
| **Proibido / não feito** | commit, push, deploy, migração, activar `TENANT_DRIVE_ENABLED`, piloto staging, alteração de produção, alteração de código/docs de remediação |

**WIP:** preservado (`git status --short --branch` → `main...origin/main` com WIP PoP/PRD/Drive/ffmpeg intacto).

---

## Decisão final

# **READY FOR STAGING AUTHORIZATION REVIEW**

**Significado:** os bloqueadores de *desenho/código* da revisão 2.1 original (pasta = paste, scopes omitidos, identidade userinfo, cache ~1h, fallback `getObject` Drive) estão **fechados** por inspecção de código e por suites com **mocks**. A integração está apta a ser avaliada por Product/Ops para uma **autorização escrita** de piloto isolado de staging.

**Isto NÃO autoriza nem executa:**

- piloto de staging (upload/playback Drive);
- migração `0011` em qualquer DB;
- deploy;
- `TENANT_DRIVE_ENABLED=true` em qualquer ambiente.

**Live Google Drive e Hisense:** **Não verificados.** Mocks **não** contam como prova de integração real.

---

## Legenda de evidência

| Tag | Significado |
|-----|-------------|
| **CODE** | Verificado por inspecção de código |
| **MOCK** | Verificado por teste automatizado com mocks Google |
| **LIVE** | Verificado por teste real com Google Drive |
| **NV** | Não verificado |

---

## 1. Matriz: riscos 2.1 × correcções 2.2

### 1.1 OAuth e pasta

| ID 2.1 | Classe original | Estado pós-2.2 | Evidência | Tipo |
|--------|-----------------|----------------|-----------|------|
| OAuth-CSRF / PKCE / `drive.file` only | ACEITÁVEL | Mantido | `google-drive-oauth.ts` authorize URL; `callback/route.ts` state+cookie | CODE + MOCK (OAUTH-01/02) |
| OAuth-scope-check | CORRECÇÃO | **FECHADO** — omitido/insuficiente falha | `classifyDriveScope` / `assertDriveFileScope`; SCOPE-01..05 | CODE + MOCK |
| OAuth-email / userinfo | CORRECÇÃO | **FECHADO** — `about.get` + email obrigatório | `fetchDriveAccountIdentity`; connect P0-04 | CODE + MOCK |
| Folder-ID≠Auth / Folder-Picker / Folder-create | **BLOQUEADOR** | **FECHADO (Opção B)** — create + verify; paste desactivado | `createTenantDriveFolder`, `verifyDriveFolderAccess`, `completeDriveOAuthConnect`; `setTenantDriveFolder` / `folder/route.ts` 410; P0-01..03, FOLDER-01 | CODE + MOCK |
| Pasta na conta do tenant + utilizável | — | **Código garante** create com token OAuth do tenant + `files.get` antes de CONNECTED | `completeDriveOAuthConnect` L191–232 | CODE + MOCK |
| Create/upload live na conta Google real | — | **Aberto** | — | **NV / LIVE** |

### 1.2 Desconexão e revogação

| ID 2.1 | Classe original | Estado pós-2.2 | Evidência | Tipo |
|--------|-----------------|----------------|-----------|------|
| Disc-wipe / assets não migrados / 502 | ACEITÁVEL | Mantido | `disconnectTenantDrive`; DISC-01; device media 502 | CODE + MOCK |
| Revoke-cold | ACEITÁVEL | Mantido / reforçado | REVOKE-02 `invalid_grant` → REVOKED | MOCK |
| Revoke-warm (~1h) | CORRECÇÃO | **MITIGADO** — TTL cache ≤ **5 min**; invalidate on disconnect/401–403/refresh fail | `ACCESS_TOKEN_CACHE_MAX_MS`; `invalidateTenantDriveAccessCache` | CODE + MOCK (REVOKE-01 transient ≠ REVOKED) |
| Disc-UX órfãos / Player UX Drive off | CORRECÇÃO | **PARCIAL** — aviso admin no disconnect; **sem** UX player dedicada | `drive-connect-panel.tsx` | CODE |
| Revoke live no Google Account | — | **Aberto** | — | **NV / LIVE** |

### 1.3 HTTP Range e memória

| ID 2.1 | Classe original | Estado pós-2.2 | Evidência | Tipo |
|--------|-----------------|----------------|-----------|------|
| Route-206 / 416 / chunk cap | ACEITÁVEL | Mantido | ROUTE-01/03; `http-range.test.ts` 14/14 | MOCK |
| Mem-fallback full `getObject` | CORRECÇÃO | **FECHADO** para Drive — 502 sem fall-through; `getObject` cap 2 MiB | `device/media/[assetId]/route.ts` L175–203; `GoogleDriveTenantProvider.getObject`; MEM-01 | CODE + MOCK |
| Live-Google Range / Hisense | **BLOQUEADOR** (cert. media) | **AINDA ABERTO** | — | **NV / LIVE** |
| Large-file multi-MB sequencial | CORRECÇÃO | Parcial — path chunked em código; fixture mock pequena | route chunkedStream; ROUTE-01 | CODE + MOCK (não LIVE) |

### 1.4 Isolamento multi-tenant

| ID 2.1 | Classe original | Estado pós-2.2 | Evidência | Tipo |
|--------|-----------------|----------------|-----------|------|
| Iso-read / auth / upload / admin | ACEITÁVEL | Mantido | ROUTE-02, ISO-01, UPLOAD-01/02 | CODE + MOCK |
| Iso-callback session | CORRECÇÃO | **FECHADO** — `getSession()` deve bater `tx.userId` + `tx.tenantId` | `callback/route.ts` L42–52 | CODE |
| Isolamento live 2 contas Google | — | **Aberto** | — | **NV / LIVE** |
| Legacy SA fallback | — | Residual: se tenant Drive off e SA env presente, asset `google_drive` pode resolver SA | `resolveMediaStorageForAsset` L56–66 | CODE |

### 1.5 Flag / produção / checklist

| Item | Estado | Evidência | Tipo |
|------|--------|-----------|------|
| Default `TENANT_DRIVE_ENABLED` off | Confirmado | `isTenantDriveEnabled()`; `.env.example`; **ausente** em `.env.local` | CODE |
| Flag activada nesta revisão | **Não** | — | — |
| Migração / deploy / prod | **Não** | — | — |
| Checklist gates 0.1–0.8 | Ver §4 | | |

---

## 2. Fluxo ponta-a-ponta (inspecção)

```
Admin GET /connect → PKCE cookie (tenantId,userId) → Google consent drive.file
  → GET /callback → state + session match
  → exchangeCode → assertDriveFileScope
  → fetchDriveAccountIdentity (about.user)
  → createTenantDriveFolder → verifyDriveFolderAccess
  → CONNECTED + folderId  |  else ERROR + revoke (nunca CONNECTED a meio)
Upload → tryTenantGoogleDriveProvider(session.tenantId) → put parents=[folderId]
Device GET media → tenant_id filter → Range/chunk → 206/416/502 (Drive sem full getObject)
Disconnect → revoke + wipe tokens + cache invalidate; assets google_drive permanecem
```

**Pasta “pertence” à conta autorizada:** sob Opção B a pasta é criada com o access token obtido no OAuth desse utilizador; `appProperties.tenantId` marca ownership lógico app. Utilização confirmada no código por `verifyDriveFolderAccess` antes de `CONNECTED`. **Não verificado** contra uma conta Google real (**NV / LIVE**).

---

## 3. Bloqueadores ainda existentes

Para **autorizar/executar** um piloto staging com upload/playback:

| # | Bloqueador / gate | Classe para execução de piloto |
|---|------------------|--------------------------------|
| B1 | Nenhuma prova **LIVE** OAuth → pasta → upload → Range 206 | Obrigatório antes do piloto media |
| B2 | Hisense / VIDAA / seeking real | Gate TV separado (checklist 4.6) |
| B3 | Checklist **0.8** — aprovação escrita staging | Obrigatório |
| B4 | Migração `0011` só em DB staging (não feita) | Pré-requisito ambiente |
| B5 | UX player para Drive desligado / assets órfãos | Residual P1 UX (não bloqueia autorização *review*, mas deve constar no plano do piloto) |
| B6 | Cache in-process multi-instance + residual ≤5 min pós-revoke | Aceitável para piloto isolado; documentar |

**Não são bloqueadores de código P0** (já remedidos): paste `folderId`, scope omitido silencioso, userinfo sem scopes, fallback OOM Drive.

---

## 4. Checklist staging — gates 0.1–0.8 (parecer desta re-review)

| Gate | Parecer engineering | Notas |
|------|---------------------|-------|
| 0.1 Re-review decisão | **Satisfaz para “authorization review”** | Esta decisão: `READY FOR STAGING AUTHORIZATION REVIEW` — **não** marca piloto como autorizado |
| 0.2 Opção B | Satisfaz (CODE+MOCK) | LIVE ainda em falta para execução |
| 0.3 Manual folderId off | Satisfaz | |
| 0.4 Scope fail-closed | Satisfaz | |
| 0.5 Cache ≤5 min + invalidate | Satisfaz | Residual warm ≤5 min |
| 0.6 Identity about.get | Satisfaz (CODE+MOCK) | LIVE NV |
| 0.7 Sem full getObject Drive | Satisfaz | |
| 0.8 Aprovação escrita | **Aberto** | Fora do âmbito engineering desta revisão |

Checklist §1+ **não** deve avançar até 0.8 e plano LIVE estarem assinados.

---

## 5. Testes locais executados nesta re-review

| Comando | Resultado | Classificação |
|---------|-----------|---------------|
| `npx tsx scripts/test-drive-mt-phase2-2.ts` | **19/19 PASS** | MOCK (nota do script: não é live Drive) |
| `npx tsx scripts/test-drive-multi-tenant.ts` | **15/15 PASS** | MOCK |
| `npx tsx --test src/lib/http-range.test.ts` | **14/14 PASS** | Unitário (Range helpers) |
| Google Drive live / Hisense | **Não executados** | — |
| Commit / push / deploy / migrate / flag on | **Não executados** | — |

---

## 6. Dependências de validação real (antes de qualquer piloto)

1. Contas Google de teste (idealmente 2 tenants / 2 contas).
2. OAuth client com redirect staging/local; flag **só** em Preview/Staging após 0.8.
3. Aplicar `0011_tenant_storage_configs.sql` **apenas** em DB staging.
4. Percurso LIVE: connect → pasta visível no Drive UI → upload privado → Range 206 → disconnect → revoke em myaccount.google.com → reconnect (nova pasta).
5. Gate Hisense manual (não automatizado).

---

## 7. Limitações desta revisão

- Nenhum pedido HTTP real à Google API.
- Nenhum ambiente staging hit.
- Cache multi-região / multi-instance não exercitado.
- Lint global do repo não reavaliado como gate Drive (fora de âmbito; suites Drive verdes).

---

## 8. Critério de saída

| Pergunta | Resposta |
|----------|----------|
| Bloqueadores P0 de código da 2.1 original fechados? | **Sim** (CODE + MOCK) |
| Autorizar / executar piloto staging agora? | **Não** |
| Deploy / migrate / flag produção? | **Não** |
| Decisão desta re-review | **`READY FOR STAGING AUTHORIZATION REVIEW`** |
| Próximo passo | Product/Ops: deliberar autorização escrita (checklist 0.8) + plano LIVE; só então ambiente staging isolado |

---

*Fim da re-review Fase 2.1 — READY FOR STAGING AUTHORIZATION REVIEW (staging não autorizado).*
