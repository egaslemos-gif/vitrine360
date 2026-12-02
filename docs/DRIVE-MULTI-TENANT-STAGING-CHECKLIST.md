# Vitrine360 — Google Drive Multi-Tenant Staging Checklist

**Estado actual (2026-10-16):** piloto em curso — ver [STAGING-PILOT-REPORT](./DRIVE-MULTI-TENANT-STAGING-PILOT-REPORT.md).  
**LIVE software:** OAuth isolation OK; B=`cycode360@` / A=`egaslemos90@`; 200+206; cross 404.  
**TCL §4.6:** checklist **preparada**; probe DUT **NOT AVAILABLE** → **não** executada / **não** PASS. **Piloto:** **NOT PASS**. Sem produção / commit.

---

## 0. Gate pré-piloto (obrigatório)

| # | Item | Pass? |
|---|------|-------|
| 0.1 | Re-review 2.1 concluída; decisão actualizada para READY / READY WITH CONDITIONS | ☑ `READY FOR STAGING AUTHORIZATION REVIEW` |
| 0.2 | Opção B (create-folder + verify) implementada e coberta por testes (ver relatório 2.2) | ☑ CODE+MOCK |
| 0.3 | Paste/manual `folderId` desactivado (`DRIVE_FOLDER_MANUAL_DISABLED`) | ☑ |
| 0.4 | `assertDriveFileScope` rejeita scope omitido e insuficiente | ☑ |
| 0.5 | Cache de access token ≤5 min; invalidação no disconnect / 401–403 / revoke | ☑ |
| 0.6 | Identidade via Drive `about.get` (não depender de userinfo sem scopes) | ☑ |
| 0.7 | Device media Drive sem fallback `getObject` completo | ☑ |
| 0.8 | Aprovação explícita por escrito para staging (não produção) | ☑ APPROVED piloto + 0011 |

Se qualquer item P0/P1 do gate estiver aberto → **STOP**. Não avançar.

---

## 1. Ambiente staging (após gate)

| # | Item | Notas | Pass? |
|---|------|-------|-------|
| 1.1 | Projecto Preview/Staging Vercel (não Production) | Alias `vitrine360-staging.vercel.app` | ☑ |
| 1.2 | DB staging separada (nunca produção) | `0011` aplicada em `vitrine360-preview` | ☑ |
| 1.3 | `TENANT_DRIVE_ENABLED=true` **só** no env Staging/Preview | Preview only | ☑ |
| 1.4 | `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Redirect staging + OAuth LIVE OK (projecto Vitrine360 / cycode360) | ☑ LIVE |
| 1.5 | `APP_URL` = URL staging | `https://vitrine360-staging.vercel.app` | ☑ |
| 1.6 | `DRIVE_TOKEN_ENCRYPTION_KEY` (recomendado) | Preview Sensitive | ☑ |
| 1.7 | `MEDIA_STORAGE_PROVIDER` permanece `local` ou `r2` | Preview `r2` + bucket `vitrine360-preview` | ☑ |
| 1.8 | Flag Production confirmada **OFF** / ausente | Não adicionada a Production nesta sessão | ☑ |

---

## 2. OAuth & pasta (Opção B)

| # | Item | Esperado | Pass? |
|---|------|----------|-------|
| 2.1 | Admin → Definições → Ligar Google Drive | Consent com scope `drive.file` (+ openid/email) | ☑ LIVE |
| 2.2 | CSRF: abrir connect, apagar cookie, completar consent | Redirect `state_mismatch` / fail seguro | ☐ |
| 2.3 | Callback sucesso | Status `CONNECTED`; pasta app-created | ☑ LIVE (2 tenants) |
| 2.4 | Pasta criada automaticamente | Duas pastas na conta Google de desenvolvimento; uma por tenant | ☑ LIVE |
| 2.5 | Falha create/verify pasta | **Não** `CONNECTED`; tokens limpos / ERROR | ☐ (falhas intermédias corrigidas; sem reteste formal) |
| 2.6 | Email / identidade mostrada | Conta Google ligada visível no painel | ☑ LIVE |
| 2.7 | Tentativa de API manual folder | Rejeitada (`DRIVE_FOLDER_MANUAL_DISABLED`) | ☐ |

---

## 3. Upload & assets existentes

| # | Item | Esperado | Pass? |
|---|------|----------|-------|
| 3.1 | Upload IMAGE/VIDEO pequeno com Drive ligado | JPEG LIVE parcial; **MP4 A/B LIVE** (`05c931bf-…` / `a669fe1e-…`, 48 KB) | ☑ LIVE MP4 |
| 3.2 | Asset antigo `local`/`r2` | Continua a reproduzir; **não** migrado | ☐ |
| 3.3 | Tenant B sem Drive | Uploads continuam em platform | ☐ |
| 3.4 | Prepare/direct R2 com Drive ligado | Comportamento documentado (buffer put / erro claro) | ☐ |

---

## 4. Playback & Range (staging + device)

| # | Item | Esperado | Pass? |
|---|------|----------|-------|
| 4.1 | `GET /api/device/media/:id` sem Range | **200**; `video/mp4`; `Content-Length: 48000`; `Accept-Ranges: bytes`; integridade OK (A e B) | ☑ LIVE |
| 4.2 | `Range: bytes=0-1023` | **206**; `Content-Range: bytes 0-1023/48000`; `Content-Length: 1024`; 1024 bytes; integridade OK | ☑ LIVE |
| 4.3 | Range além do tamanho | **416**; `Content-Range: bytes */48000` | ☑ LIVE |
| 4.4 | Vídeo MP4 > 5 MB seek no browser lab | Sem 502; chunks ≤ ~4 MB; sem OOM | ☐ (48 KB sintético ≠ este gate) |
| 4.5 | Device tenant B + asset A (e A→B) | **404** ambos | ☑ LIVE |
| 4.6 | TCL / Hisense / VIDAA manual | Probe `17:28Z`: sem DUT TCL online; **não** executado | ☐ NOT AVAILABLE |

#### 4.6 TCL — checklist preparada (preencher **só** com DUT real em staging)

**Registo obrigatório (quando houver televisor):** modelo TV · firmware/OS · browser/runtime · versão player · deviceId · URL = staging.

| # | Item | Esperado | Pass? |
|---|------|----------|-------|
| 4.6.1 | Pair / open player → URL **staging** only | Manifest + media via `vitrine360-staging.vercel.app` | ☐ |
| 4.6.2 | Playback contínuo ≥1 ciclo playlist (Drive asset) | Sem freeze / ecrã negro prolongado | ☐ |
| 4.6.3 | Seek / salto no vídeo | Range 206 no proxy; sem MEDIA_ERR prolongado | ☐ |
| 4.6.4 | Rede: briefly offline → online | Recover / re-buffer sem crash permanente | ☐ |
| 4.6.5 | Resultado + erros observados | PASS ou FAIL + notas/evidências | ☐ **não** preencher sem hardware |

**Estado actual:** `tclExecuted=false` — ver `data/staging-pilot/tcl-physical-gate-evidence.json`.

---

## 5. Disconnect & revogação

| # | Item | Esperado | Pass? |
|---|------|----------|-------|
| 5.1 | Desligar no admin | Status `DISCONNECTED`; tokens limpos | ☑ LIVE service-eq. (HTTP JWT 401 AUTH_SECRET; wipe idêntico a `disconnectTenantDrive`) |
| 5.2 | Novos uploads | Platform default | ☑ LIVE (`provider=platform` após disconnect A) |
| 5.3 | Asset Drive antigo | Continua `google_drive` no DB; playback **502** | ☑ LIVE (A `05c931bf-…` / B `a669fe1e-…`) |
| 5.4 | Revogar autorização Google | Refresh **400** `invalid_grant`; media **502**; DB **`REVOKED`** ~7 s | ☑ LIVE via `oauth2.googleapis.com/revoke` (UI myaccount **não** corrida) |
| 5.5 | Religar | Novo consent; **nova** pasta Option B; upload+206+cross | ☑ LIVE A+B (`1GOwF6` / `1S4TNC`; verify `16:38:53Z`) |

---

## 6. Isolamento & segurança

| # | Item | Esperado | Pass? |
|---|------|----------|-------|
| 6.1 | Dois tenants, dois admins + 2 Google OAuth | A=`egaslemos90@` / B=`cycode360@` (após rebind); isolation token §6.8 | ☑ LIVE |
| 6.1b | Quota B / revalidação | Histórico `egaslemos@` quota; mitigado por rebind | ☑ §6.9–6.10 |
| 6.1c | Rebind B → `cycode360@` | CONNECTED + pasta `1Tze5W1Z`; 200/206/integridade; A OK; cross 404 | ☑ LIVE §6.10 |
| 6.2 | Device token A não lê media B | 404 (e B↛A) | ☑ LIVE |
| 6.3 | Tokens Google nunca no browser (Network tab) | Só cookie sessão V360 | ☐ |
| 6.4 | Ficheiro Drive sem partilha “anyone” | Confirmado na UI Drive | ☐ |
| 6.5 | Rate limit / erros 502 registados | Logs sem refresh tokens | ☐ |

---

## 7. Rollback staging

| # | Item | Pass? |
|---|------|-------|
| 7.1 | `TENANT_DRIVE_ENABLED=false` no staging | ☐ |
| 7.2 | Disconnect todos os tenants de teste | ☐ |
| 7.3 | Confirmar platform storage continua a servir assets não-Drive | ☐ |
| 7.4 | **Não** apagar assets de produção (N/A se DB isolada) | ☐ |

---

## 8. Assinaturas

| Papel | Nome | Data | Decisão |
|-------|------|------|---------|
| Engineering | | | READY / NOT READY |
| Product | | | Autoriza piloto? SIM / NÃO |
| Ops | | | Env staging verificado? |

**Lembrete:** Esta checklist **não** autoriza produção nem o piloto até §0 estar completo. Produção exige gate separado (Hisense, migrate Turso, flag, pen-test leve).
