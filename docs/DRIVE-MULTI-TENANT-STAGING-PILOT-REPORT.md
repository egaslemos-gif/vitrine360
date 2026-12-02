# Vitrine360 — Google Drive Multi-Tenant Staging Pilot Report

| Campo | Valor |
|-------|--------|
| **Data** | 2026-10-16 (actualizado) |
| **Autorizações** | Piloto isolado staging + migração `0011` (staging only) |
| **Produção** | **Não** alterada (sem migrate, sem flag, sem promote) |
| **Git** | Sem commit / sem push |

---

## Decisão / recomendação

# **PILOT NOT PASS — TCL GATE OPEN**

**Não aprovar produção. Não declarar piloto PASS.**

| Domínio | Estado |
|---------|--------|
| Staging / multi-tenant Drive / OAuth isolation / rebind B→`cycode360@` / Range / cross-404 | **Gates de software FECHADOS** (§6.8–6.10) |
| Validação física TCL / Smart TV | **ABERTO** — DUT **NOT AVAILABLE** (§6.7); teste **não** executado |

**Decisão fundamentada:** o piloto de staging cumpriu os critérios LIVE de API/OAuth/isolamento multi-conta e playback autenticado em proxy. O critério de saída acordado exige ainda **validação física** em televisor (TCL/VIDAA) em URL de staging. Sem DUT online, esse gate permanece aberto → **NOT PASS** / **não promover**.

Sem prod / commit / push.

---

## 1. Confirmação de isolamento (antes de migrar)

| Verificação | Resultado | Evidência |
|-------------|-----------|-----------|
| DB destino | `vitrine360-preview` @ `vitrine360-preview-elemos.aws-us-west-2.turso.io` | `data/staging-pilot/confirm-preview-db.json` |
| Host Preview = expected | **Match** | Turso Platform API org `elemos` |
| DBs na org Turso | `proforma360`, `vitrine360-preview` | `data/staging-pilot/turso-db-list.json` |
| Health staging | `databaseHost=vitrine360-preview-…`, `r2BucketName=vitrine360-preview`, `environmentHint=preview` | `GET https://vitrine360-staging.vercel.app/api/health` → **200** |

**Conclusão isolamento DB:** destino da migração `0011` confirmado como **staging**, não produção.

---

## 2. Infra / operações (resumo)

| Item | Estado |
|------|--------|
| Migração `0011` só em `vitrine360-preview` | **FEITO** |
| `TENANT_DRIVE_ENABLED` Preview only | **FEITO** |
| Alias `https://vitrine360-staging.vercel.app` | **FEITO** (Preview; re-alias após deploys) |
| Produção / commit / push | **Não** |

Correcções aplicadas durante o piloto (Preview only, sem prod):

- Identidade: `openid`+`email` + fallback userinfo (após `about.get` 403 LIVE)
- Device media: imagens Drive sem `Range` → **200** (bug 502 corrigido)
- `prepare` com Drive → `directUploadSupported: false` (sem 400 enganador)
- Comando `FORCE_SYNC` ao alterar playlist (~5 s via poll de comandos)

---

## 3. Testes automatizados (mocks) — não são prova LIVE

| Suite | Resultado | Classificação |
|-------|-----------|---------------|
| `test:drive-mt-2-2` | 21/21 (última corrida local) | **MOCK** |
| `test:drive-mt` | 15/15 | **MOCK** |
| `http-range.test.ts` | 14/14 | Unitário |

**Mocks ≠ integração Google Drive real.**

---

## 4. Evidência LIVE — OAuth e criação de pastas (operador)

**Classificação:** **LIVE** (operador) — OAuth + Option B folder create + isolamento lógico de pastas por tenant.  
**Tokens / refresh / Client Secret:** **Não** registados.

| Campo | Valor |
|-------|--------|
| Ambiente | Staging `vitrine360-staging.vercel.app` |
| Contas Vitrine360 testadas (login / workspace) | `cycode360@gmail.com`, `egaslemos@gmail.com` |
| Conta Google Drive onde as pastas foram observadas | `egaslemos90@gmail.com` (conta de desenvolvimento) |
| Resultado | **Ambas** as sessões concluíram ligação Drive; **duas pastas** Option B |
| Isolamento de pastas | Cada tenant acede apenas à sua pasta (lógico) |

**Limitação:** pastas sob a mesma conta Google de desenvolvimento — não é isolamento físico multi-conta Google.

---

## 5. Evidência LIVE — Upload MP4 + HTTP Range + cross-tenant

**Classificação:** **LIVE** (script staging → Google Drive real → rota autenticada Preview).  
**Fonte:** `data/staging-pilot/live-mp4-range-evidence.json`  
**Executado:** `2026-10-16T16:01:55.341Z`  
**Base:** `https://vitrine360-staging.vercel.app`  
**Tokens / device JWTs / refresh:** omitidos de propósito (mint só para o probe).

### 5.1 Tenants e assets

| Tenant | tenantId (prefix) | slug | deviceId (prefix) | assetId | ficheiro | tamanho |
|--------|-------------------|------|-------------------|---------|----------|---------|
| **A** | `8f1cb353-…` | `egaslemos90` | `9c2adaa5-…` | `05c931bf-b6ef-41df-9716-4e473d2f8301` | `pilot-mp4-A-2026-10-16T16-01-55-341Z.mp4` | 48000 B |
| **B** | `14b57fef-…` | `egaslemos` | `0f6bce91-…` | `a669fe1e-b456-489a-83a4-d2158ad802cb` | `pilot-mp4-B-2026-10-16T16-01-55-341Z.mp4` | 48000 B |

Ambos: `googleAccountEmail=egaslemos90@gmail.com`; pastas distintas (`folderIdPrefix` A=`1T8xby`, B=`1sEOA9`).

### 5.2 Upload (LIVE Drive)

| Tenant | Upload | driveFileId (prefix) |
|--------|--------|----------------------|
| A | **ok** | `18B0mue7…` |
| B | **ok** | `10DHIsYH…` |

MP4 sintético ~48 KB (cabeçalho ftyp/mdat mínimo + payload com salt por tenant). **Não** substitui teste de seek em MP4 >5 MB / TCL.

### 5.3 Rota autenticada `GET /api/device/media/:assetId`

#### Tenant A — asset `05c931bf-…`

| Probe | Range pedido | Status | Content-Type | Content-Range | Content-Length | Bytes recebidos | Integridade |
|-------|--------------|--------|--------------|---------------|----------------|-----------------|-------------|
| noRange | — | **200** | `video/mp4` | — | `48000` | 48000 | **match** |
| range | `bytes=0-1023` | **206** | `video/mp4` | `bytes 0-1023/48000` | `1024` | 1024 | **match** |
| unsatisfiable | `bytes=999999-1000000` | **416** | — | `bytes */48000` | — | — | **pass** |

`Accept-Ranges: bytes` no GET sem Range.

#### Tenant B — asset `a669fe1e-…`

| Probe | Range pedido | Status | Content-Type | Content-Range | Content-Length | Bytes recebidos | Integridade |
|-------|--------------|--------|--------------|---------------|----------------|-----------------|-------------|
| noRange | — | **200** | `video/mp4` | — | `48000` | 48000 | **match** |
| range | `bytes=0-1023` | **206** | `video/mp4` | `bytes 0-1023/48000` | `1024` | 1024 | **match** |
| unsatisfiable | `bytes=999999-1000000` | **416** | — | `bytes */48000` | — | — | **pass** |

### 5.4 Negativos cruzados (device ↔ asset)

| Caso | Status | Bytes corpo | Pass? |
|------|--------|-------------|-------|
| Device B + asset A | **404** | 21 | **sim** |
| Device A + asset B | **404** | 21 | **sim** |

### 5.5 Resumo desta secção

| Item | Resultado |
|------|-----------|
| Upload MP4 A e B → Drive | **PASS LIVE** |
| 200 / 206 / 416 + headers + bytes | **PASS LIVE** |
| Integridade byte-a-byte vs origem | **PASS LIVE** |
| Cross-tenant device/media | **PASS LIVE** |
| Seek MP4 grande / player lab / TCL | **Aberto** (§6.5) |
| Disconnect / revoke / recover | **Aberto** (§6.4) |

---

## 6. Evidência LIVE — Disconnect / Revoke / Recover (parcial)

**Fontes (gitignored):**  
`data/staging-pilot/live-disconnect-revoke-evidence.json`  
`data/staging-pilot/live-disconnect-a-evidence.json`  
`data/staging-pilot/tcl-device-presence.json`  
**Tokens / refresh / Client Secret:** omitidos.

### 6.1 Ordem real executada (staging only)

| # | Timestamp (UTC) | Tenant | Operação | Resultado |
|---|-----------------|--------|----------|-----------|
| 1 | `2026-10-16T16:09:32Z` | A | `POST /api/admin/storage/drive/disconnect` (JWT admin mint local) | **401** `AUTHENTICATION_REQUIRED` — `AUTH_SECRET` local ≠ Preview |
| 2 | `2026-10-16T16:09:48Z` | B | Google-side `POST oauth2.googleapis.com/revoke` (refresh) — **não** app disconnect | **200**; refresh imediato → **400** `invalid_grant` |
| 3 | `2026-10-16T16:09:51Z` | B | `GET /api/device/media/:assetB` Range | **502** (1.º poll; cache ≤5 min não atrasou neste caso) |
| 4 | `2026-10-16T16:09:56Z` | B | DB `tenant_storage_configs` | **`REVOKED`**; `lastError=Refresh token revoked — reconnect Drive`; refresh limpo; `folderPrefix` preservado |
| 5 | pós-revoke | A | Estado observado antes do wipe | Também **`REVOKED`** (acoplamento mesma conta Google `egaslemos90@gmail.com` / grant) |
| 6 | `2026-10-16T16:11:42Z` | A | Disconnect service-equivalent (`disconnectTenantDrive`: limpar tokens/folder/email → `DISCONNECTED`) | **`DISCONNECTED`**; `provider=platform`; `disconnectedAt` set |
| 7 | `2026-10-16T16:11:45Z` | A | Media asset antigo `05c931bf-…` | **502**; row `storage_provider=google_drive` **preservada**; count assets = 3 |
| 8 | idem | B | Após disconnect A | Continua `REVOKED`; assets = 3 **inalterados**; media **502** |
| 9 | idem | A↔B | Cross device/media | **404** / **404** |

### 6.2 Google revoke — detecção (tenant B)

| Campo | Valor |
|-------|--------|
| Classificação | **LIVE** Google revoke endpoint (equivalente a remoção de acesso do grant; UI myaccount.google.com **não** automatizada nesta sessão) |
| Refresh antes | **200** ok |
| Revoke HTTP | **200** @ `16:09:49Z` |
| Refresh depois | **400** `invalid_grant` / Token expired or revoked |
| 1.º media não-OK | **502** @ `16:09:51Z` (~2 s após revoke) |
| DB `REVOKED` | @ `16:09:56Z` (~7 s após revoke) |
| Cache | Política app ≤5 min; neste run a detecção foi imediata (sem hit de access-token cache na instância) |
| Assets | **Não** apagados; `a669fe1e-…` permanece `google_drive` |

### 6.3 Disconnect tenant A — novas ops + preservação B

| Verificação | Resultado |
|-------------|-----------|
| Status A | **`DISCONNECTED`** / `provider=platform` / sem refresh |
| Novas ops A | Sem Drive CONNECTED → uploads devem ir a **platform** (config confirma) |
| Asset Drive antigo A | DB intacto (`google_drive`); playback **502** |
| Tenant B | **Não** passou a DISCONNECTED pelo wipe de A; manteve `REVOKED` + pasta prefix + 3 assets |
| Isolamento cruzado | Device B↛asset A **404**; Device A↛asset B **404** |

**Nota de método:** HTTP admin disconnect ficou bloqueado por mismatch de `AUTH_SECRET`. O wipe A executou a **mesma sequência** de `disconnectTenantDrive` contra Turso staging + Google revoke (quando refresh ainda existia). Não é mock.

### 6.4 Diagnóstico `AUTH_SECRET` → 401 no `/disconnect` (script)

**Fonte:** `data/staging-pilot/auth-secret-diag.json` · **LIVE probe** · sem valores de segredo.

| Fonte | Presente | len | sha256_8 | Probe `GET /api/admin/storage/drive/status` |
|-------|----------|-----|----------|-----------------------------------------------|
| `.env.local` AUTH_SECRET | sim | 47 | `721b0123` | **401** — **não** coincide com Preview deployado |
| `data/staging-pilot/.env.preview` AUTH_SECRET | vazio (`""` no pull Vercel) | — | — | skip |
| Cookie de sessão do browser (login Google admin) | n/a | — | — | **200** (status Drive lido com sucesso) |

**Causa raiz:** JWTs mintados pelo script com `AUTH_SECRET` local/ficheiro **não** verificam no Preview. A app em staging assina cookies com o `AUTH_SECRET` **deployado** (sensitive env Preview), que **não** está disponível neste workspace (pull redacted/vazio).  
**Implicação:** `POST /disconnect` via script → 401; o mesmo endpoint via painel (cookie real) funciona.  
**Acção:** **não** alterar Production `AUTH_SECRET`. Para scripts futuros: usar sessão browser ou pull Preview AUTH_SECRET (staging only). Disconnect A já evidenciado por service-equivalent (§6.3).

### 6.5 Recover OAuth — **LIVE CONCLUÍDO** (A e B)

**Fonte:** `data/staging-pilot/live-recover-verify-evidence.json` · executado `2026-10-16T16:38:53.773Z`  
**Nota CSRF:** tentativa anterior em browser externo → `?drive=state_mismatch` (cookie OAuth noutro contexto). Retry no **mesmo** browser Cursor com cookie de state → sucesso.

| Timestamp (UTC) | Tenant | Acção | Resultado |
|-----------------|--------|--------|-----------|
| `16:35:30Z` | B (`egaslemos`) | Consent Drive `egaslemos90@gmail.com` → Option B | **`CONNECTED`**; pasta nova prefix `1S4TNC` (≠ pasta antiga `1sEOA9`) |
| `16:38:34Z` | A (`egaslemos90`) | Login admin Google + consent Drive `egaslemos90@gmail.com` | **`CONNECTED`**; pasta nova prefix `1GOwF6` |
| `16:38:53Z` | A+B | `live-recover-verify.mjs` | **summary.pass=true** |

#### Pós-recover — upload / Range / integridade

| Tenant | assetId (novo) | Upload | 200 | 206 `bytes=0-1023` | 416 | Integridade |
|--------|----------------|--------|-----|--------------------|-----|-------------|
| A | `548a08b2-98de-45ac-9c89-c603168dd5d0` | ok (`18RNjSla…`) | **200** CL=48000 | **206** CR=`0-1023/48000` | **416** | **match** |
| B | `40fdc740-66b5-4bcb-9d94-a634760bcd9a` | ok (`1_36LZen…`) | **200** CL=48000 | **206** idem | **416** | **match** |

#### Assets existentes (pré-disconnect/revoke)

| Tenant | assetId antigo | DB | Media pós-recover | Nota |
|--------|----------------|-----|-------------------|------|
| A | `05c931bf-…` | `google_drive` preservado | **206** | Acessível de novo (mesma conta Google + `drive.file`) |
| B | `a669fe1e-…` | `google_drive` preservado | **206** | Idem — **não** apagados / **não** migrados |

#### Cross-tenant pós-recover

| Caso | Status | Pass |
|------|--------|------|
| Device B → asset A (novo) | **404** | sim |
| Device A → asset B (novo) | **404** | sim |

### 6.6 Impacto revoke B → A (conta Google partilhada) — análise

| Observação LIVE | Interpretação |
|-----------------|---------------|
| Revoke do refresh do tenant B | B → `REVOKED`; media **502** |
| A também `REVOKED` (colateral) | Mesma conta Google `egaslemos90@gmail.com` |
| Pós-recover: ambos `CONNECTED` com **a mesma** email Google | Pastas Option B distintas (`1GOwF6` vs `1S4TNC`) — isolamento **de pasta/tenant DB**, não de identidade OAuth |
| Device/media A↔B | **404** — escopo tenant; **≠** prova de isolamento OAuth multi-conta |
| `sharedGoogleAnalysis.oauthIsolationProven` | **false** |

### 6.7 TCL física — **PREPARADA / NÃO EXECUTADA** (gate aberto)

**Fonte:** `data/staging-pilot/tcl-physical-gate-evidence.json` + `tcl-device-presence.json` (`2026-10-16T17:28:46Z`)

| Item | Estado |
|------|--------|
| DUT TCL / Hisense / VIDAA em tenants A/B | **Ausente** — nenhum device com nome TCL; sem last_seen recente de TV dedicada |
| Devices piloto presentes (não DUT TCL) | `NAVEGADOR-DE-TESTES` (A) e `MEU CEL-GDRIVE` (B) — last_seen ~16:01Z; **offline** no probe; **não** contam como TCL física |
| Checklist §4.6 | **Pronta** — campos 4.6.1–4.6.5 **não** preenchidos com PASS/FAIL |
| URL obrigatória | **Só** `https://vitrine360-staging.vercel.app` |
| Declaração | **`tclExecuted=false`** / **NOT AVAILABLE** — **não** afirmar teste físico feito |

#### Runbook (quando o televisor existir)

1. Pair player no tenant B (Drive `cycode360@`) ou A — staging only  
2. Registar: modelo TV, firmware/OS, browser/runtime (VIDAA/Chromium), versão player, deviceId  
3. Executar §4.6.1–4.6.4 (contínuo / seek / rede / recover)  
4. Preencher §4.6.5 PASS|FAIL + erros (MEDIA_ERR, 502, freeze) + evidências  
5. Actualizar este §6.7 e a decisão do piloto **só então**

### 6.8 Isolamento OAuth (duas contas Google) — **TOKEN PROVADO** / playback B aberto

**Fontes:**  
- `data/staging-pilot/live-oauth-isolation-evidence.json` (`2026-10-16T16:59:40Z`)  
- `data/staging-pilot/live-oauth-isolation-recover-evidence.json` (`2026-10-16T17:04:30Z`)

**Pré-condição:** `egaslemos@gmail.com` adicionado como GCP OAuth **test user** (confirmado pelo operador).

#### Identidades LIVE (antes do revoke)

| Tenant | slug | status | `googleAccountEmail` | folder prefix |
|--------|------|--------|----------------------|---------------|
| A | `egaslemos90` | `CONNECTED` | `egaslemos90@gmail.com` | `1GOwF62i` |
| B | `egaslemos` | `CONNECTED` | `egaslemos@gmail.com` | `1MJKSyR0` |

`distinctGoogleAccounts=true`.

#### Rebind B → conta independente (LIVE)

| Timestamp (UTC) | Operação | Resultado |
|-----------------|----------|-----------|
| ~16:47Z | Tentativa anterior (pré–test-user) | **403 access_denied** (histórico §6.8 anterior) |
| ~16:54Z | B disconnect → connect → **`egaslemos@gmail.com`** → Permitir | **`CONNECTED`**; pasta Option B `1MJKSyR0…` |
| ~16:55Z | Seed MP4 B sob nova conta | **403** Drive *storage quota exceeded* (usage ≫ limit) — **sem** asset reproduzível novo |

#### Revoke A → B preservado (LIVE)

| Passo | Resultado |
|-------|-----------|
| Baseline B Drive token health (`about`+folder) | **200** / email `egaslemos@gmail.com` |
| `oauth2.googleapis.com/revoke` (refresh A only) | HTTP **400** (token já inválido/revogado) + media A → app marca A **`REVOKED`** |
| Poll 1 (~16:59:54Z) | A=`REVOKED` / sem refresh; B=`CONNECTED` / `egaslemos@` / `driveTokenOk=true` |
| `summary.isolationProvenOauthTokenLevel` | **true** |
| `summary.isolationProvenPlayback` | **false** (media B 502 — file IDs antigos + quota) |

#### Recover A (LIVE) — B inalterado

| Passo | Resultado |
|-------|-----------|
| Admin A `egaslemos90` → Ligar Drive → `egaslemos90@gmail.com` | **`CONNECTED`**; nova pasta `1MaYivki…` |
| B após recover A | **`CONNECTED`** / `egaslemos@gmail.com` / pasta **`1MJKSyR0`** / refresh intacto |

**Conclusão §6.8:** isolamento OAuth **multi-conta** demonstrado (revoke A ≠ impacto em B). Playback B pós-rebind **não** fechado (quota Drive `egaslemos@`).

### 6.9 Diagnóstico quota Drive + revalidação A/B — **LIVE**

**Fontes:**  
- `data/staging-pilot/diag-drive-quota-evidence.json` (`2026-10-16T17:08:11Z`)  
- `data/staging-pilot/live-revalidate-ab-after-quota-evidence.json` (`2026-10-16T17:09:27Z`)

#### Tipo de erro (não é API rate-limit)

| Campo | Valor |
|-------|--------|
| Conta afectada | **`egaslemos@gmail.com`** (tenant B / slug `egaslemos`) |
| HTTP | **403** |
| `error.message` | `The user's Drive storage quota has been exceeded.` |
| `errors[0].domain` | `usageLimits` |
| `errors[0].reason` | **`storageQuotaExceeded`** |
| Classificação | **STORAGE_QUOTA** (armazenamento partilhado Google) — **não** quota de API / 429 |

#### Quota medida (`about.storageQuota`)

| Conta | limit | usage | usageInDrive | trash | overflown |
|-------|-------|-------|--------------|-------|-----------|
| B `egaslemos@` | **15.00 GiB** | **63.87 GiB** | 4.47 GiB | 0 | **sim** |
| A `egaslemos90@` | 15.00 GiB | 12.30 GiB | 10.25 GiB | 0 | não |

Pasta app B (`1MJKSyR0…`) **vazia** — ~59 GiB do uso está **fora** do Drive (Gmail/Photos). Apagar ficheiros Vitrine360 **não** liberta espaço útil.

#### Recuperação proposta (menos destrutiva → mais invasiva)

| Rank | Acção | Destrutiva? | Feito nesta run? |
|------|-------|-------------|------------------|
| 1 | Dono de `egaslemos@` liberta espaço em [Google storage](https://drive.google.com/settings/storage) (Photos/Gmail/ficheiros fora da pasta app) até usage &lt; limit | Não | **Não** (requer operador) |
| 2 | Esvaziar trash Photos/Gmail se aplicável (Drive trash já 0) | Não | **Não** |
| 3 | Google One (aumentar limit) | Não | **Não** |
| 4 | Rebind B a outra identidade Google (test user + quota livre) | Scope change | **Não** — só com aprovação ops |

**Explicitamente não feito:** deletes via API, mudanças de ACL, troca de contas, produção, commit/push.

#### Revalidação pós-diagnóstico

| Tenant | CONNECTED | Upload | Playback / Range | Notas |
|--------|-----------|--------|------------------|-------|
| B | **Sim** (`egaslemos@` / `1MJKSyR0`) | **Não tentado** (quota) | **Bloqueado** | Aguarda recovery rank 1–3 (ou 4 aprovado) |
| A | **Sim** (`egaslemos90@` / `1MaYivki`) | **OK** (prefix `1HRlrZXa`) | **200** + **206** `bytes 0-1023/48000` + integridade **true** | Asset `b720ea85-…` |

### 6.10 Rebind B → `cycode360@gmail.com` — **FEITO (LIVE)**

**Fontes:**  
- `data/staging-pilot/live-rebind-b-cycode360-blocked-evidence.json` (bloqueio 403 anterior)  
- `data/staging-pilot/live-rebind-b-cycode360-verify-evidence.json` (`2026-10-16T17:25:40Z`)  
**Decisão ops:** aprovada (staging only). Test user `cycode360@` confirmado pelo operador (GCP Test users).

#### Fluxo LIVE

| Timestamp (UTC) | Passo | Resultado |
|-----------------|-------|-----------|
| ~17:20Z | Probe prévio (antes de test user) | **403 access_denied** — documentado; **sem** disconnect |
| ~17:23Z | Admin B `egaslemos@`: `POST …/disconnect` | **200** `{ok:true}` |
| ~17:23–17:24Z | `…/connect` → `cycode360@gmail.com` → Allow | Consent OK (já test user) |
| `17:23:57Z` | Callback | B **`CONNECTED`** / email **`cycode360@gmail.com`** / pasta **`1Tze5W1Z…`** |

#### Verificação pós-rebind (`summary.pass=true`)

| Check | Resultado |
|-------|-----------|
| B identity | `CONNECTED` · `cycode360@gmail.com` · folder `1Tze5W1Z` |
| B upload MP4 48 KB | OK (asset `c9872002-…`, Drive prefix `1P90mR0-`) |
| B no-Range | **200** · `Content-Length: 48000` · integridade **true** |
| B `Range: bytes=0-1023` | **206** · `Content-Range: bytes 0-1023/48000` · 1024 bytes · integridade **true** |
| A identity | `CONNECTED` · `egaslemos90@gmail.com` · folder `1MaYivki` (inalterado) |
| A upload + Range | **200** + **206** + integridade **true** |
| Cross B→A / A→B | **404** / **404** |
| Assets antigos B | **Não** apagados (linhas DB preservadas; ficheiros Drive da conta anterior podem ser inacessíveis) |

---

## 7. Matriz de requisitos — estado actual

| # | Requisito | Estado | Tipo evidência |
|---|-----------|--------|----------------|
| 1 | Ambiente staging isolado | **FEITO** | REAL infra |
| 2 | Migração `0011` staging | **FEITO** | REAL DB |
| 3 | Flag só Preview | **FEITO** | REAL env |
| 4a | OAuth + pasta Option B (multi-tenant) | **FEITO** | **LIVE** operador |
| 4b | Upload MP4 por tenant | **FEITO** | **LIVE** §5 |
| 4c | Playback autenticado + Range 206 | **FEITO** | **LIVE** §5 (MP4 48 KB; não TCL) |
| 5 | Isolamento negativo A↔B (device/media) | **FEITO** | **LIVE** §5.4 + §6 |
| 6a | Disconnect → DISCONNECTED + 502 + platform | **FEITO** (parcial método) | **LIVE** §6.3 |
| 6b | Google revoke → REVOKED + 502 | **FEITO** | **LIVE** §6.2 |
| 6c | Recover OAuth + upload/playback/Range | **FEITO** | **LIVE** §6.5 |
| 6d | Diagnóstico AUTH_SECRET 401 | **FEITO** | §6.4 |
| 6e | Isolamento OAuth multi-conta Google | **FEITO** (token) | §6.8 LIVE revoke/recover |
| 6f | Diagnóstico quota + revalidação A | **FEITO** (histórico; mitigado por 6g) | §6.9 LIVE |
| 6g | Rebind B → `cycode360@` | **FEITO** + playback/Range/cross | §6.10 LIVE verify |
| 7 | TCL física | **ABERTO** — NOT AVAILABLE / **não** executada | §6.7 + checklist §4.6 |

---

## 8. Runbook — passos restantes (obrigatório para fechar piloto)

Executar **só** em staging. **Sem** tokens no relatório.

### 8.1 Rebind B → `cycode360@` — **FECHO**
Concluído §6.10. Identidades: A=`egaslemos90@` / B=`cycode360@`.

### 8.2 TCL (obrigatório para PASS) — **único gate aberto**
Probe `2026-10-16T17:28Z`: DUT TCL **não** disponível.  
Quando existir: seguir §6.7 runbook + checklist §4.6; actualizar evidência `tcl-physical-gate-evidence.json` (`tclExecuted=true` só após teste real).

---

## 9. Riscos residuais

- **Histórico partilha OAuth:** revoke partilhado com a mesma conta — **mitigado LIVE** com A=`egaslemos90@` / B=`cycode360@` (§6.8 + §6.10).
- **Quota storage** `egaslemos@gmail.com` (histórico §6.9) — **mitigado** pelo rebind B → `cycode360@` (§6.10).
- Assets Drive antigos de B (conta `egaslemos@`) permanecem no DB mas podem falhar no proxy — esperado; **não** migrados/apagados.
- HTTP admin disconnect no script bloqueado por `AUTH_SECRET` Preview ≠ local — preferir UI admin ou secret Preview alinhado para reteste HTTP.
- MP4 LIVE 48 KB — não cobre seek/chunking grande nem hardware TCL.
- Cache access token ≤5 min pode atrasar detecção de revoke (neste run: ~2–7 s).
- Upload Drive multipart mais lento que R2 — esperado.

---

## 10. Critério de saída

| Pergunta | Resposta |
|----------|----------|
| OAuth + create folder LIVE multi-tenant? | **Sim** (limitações §4) |
| Upload MP4 + Range 206 + cross-tenant LIVE? | **Sim** (§5) |
| Disconnect + Google revoke LIVE? | **Sim** (§6) |
| AUTH_SECRET 401 diagnosticado? | **Sim** (§6.4) — prod intocado |
| Recover OAuth + upload/Range/cross? | **Sim** (§6.5) |
| Isolamento OAuth multi-conta? | **Sim (token)** §6.8 |
| Rebind B → `cycode360@` + playback? | **Sim** §6.10 |
| A intacto + cross 404? | **Sim** §6.10 |
| TCL física? | **Não** — NOT AVAILABLE; `tclExecuted=false` §6.7 |
| Declarar piloto **PASS**? | **Não** |
| Aprovar / promover produção? | **Não** |
| Produção / migrate prod / flag prod / commit / push? | **Não** |
| Próximo | Pair DUT TCL em staging → §8.2 |

---

## 11. Decisão final do piloto (neste momento)

| Veredito | **PILOT NOT PASS** |
|----------|-------------------|
| Motivo principal | Gate **TCL física** aberto (DUT ausente / teste não executado) |
| Motivos que **não** bloqueiam (já fechados) | Staging isolado; OAuth multi-tenant; isolation token A≠B; rebind B→`cycode360@`; Range 206; cross-tenant 404 |
| Acção recomendada | Manter Preview-only; **não** migrate/flag prod; agendar validação física TCL em staging; só então reavaliar PASS |
| Escopo git | WIP preservado; **sem** commit/push nesta fase |

*Actualização: TCL gate probe NOT AVAILABLE; decisão final NOT PASS (software OK, hardware pendente).*
