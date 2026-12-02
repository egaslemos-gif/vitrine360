# Vitrine360 — Relatório de sessão do piloto (onda 1)

**Estado da execução:** `COMPLETED`  
**Data deste modelo:** 2026-10-17  
**Protocolo:** `PILOT-RUNBOOK.md`  
**HEAD na preparação do protocolo:** `9d4ee96`  
**HEAD no fecho da sessão:** `9d4ee96e64d7e1d0859269f2ad9398132b21dde0` (inalterado)

> Sessão operacional executada no âmbito autorizado: PC + Chromium + Preview existente + H.264 ≤ 1080p30.  
> Sem alterações de código funcional, env, aliases, staging, Production, migrações, commit, push ou deployment.

---

## 1. Cabeçalho da sessão

| Campo | Valor |
|---|---|
| Data / hora (início) | 2026-10-17 ~18:12 +0200 |
| Data / hora (fim) | 2026-10-17 ~19:45 +0200 |
| Operador | Cursor Agent (sessão autorizada) |
| Deployment URL | `https://vitrine360-nf21vdv55-egaslemos-5751s-projects.vercel.app` |
| Deployment ID | `dpl_5WdTEeG9da9LUvkCsihVzkMxd8QZ` |
| Navegador | Chromium (Cursor IDE browser) |
| Dispositivo | PC — Windows 10 (build 26200) |
| Tenant de teste (ID truncado / slug) | `14b57fef…` (laboratório) |
| Device de teste (ID truncado / nome) | `0f6bce91…` / MEU CEL-GDRIVE |
| Playlist de teste (ID truncado / nome) | `0639ed33…` (1 item TEXT na sessão) |

---

## 2. Pré-voo (runbook §2)

| ID | Verificação | Estado | Notas / evidência |
|---|---|---|---|
| P1 | Preview disponível | PASS | HTTP OK no host `nf21vdv55`; deployment READY |
| P2 | `/api/health` = Preview | PASS | Health indica Preview (DB/R2 preview); não Production |
| P3 | Conta/device de teste autorizados | PASS | Device laboratório com share param já autorizado; Strategy B (sem novo OAuth admin) |
| P4 | Playlist/conteúdos isolados | PASS | Playlist de teste; sem edição de playlists de cliente |
| P5 | Artefactos no âmbito H.264≤1080p30 + imagens suportadas | PASS | Coldplay H.264 via `/api/device/media/…` (1092×614); probe local D: 7/10 (falhas = fora de âmbito) |
| P6 | Limitações L-01…L-10 revistas | PASS | Aceites; ver secção 5 |
| P7 | WIP / PRO02B-S conhecido | PASS | WIP = **82** itens; HEAD `9d4ee96`; PRO02B-S FAIL conhecido (não bloquear onda PC) |

---

## 3. Resultados dos passos (runbook §3)

| Passo | Descrição | Estado | Evidência |
|---|---|---|---|
| 1 | Acesso e carregamento do player | PASS | Player abriu no Preview com device share; chrome TEXT · 1 of 1; sem crash |
| 2 | Playlist e ordem | PASS | Manifest / UI: **1 item TEXT**, ordem 1 of 1 (estado actual da playlist de teste) |
| 3 | Vídeo H.264 aprovado | PASS* | *Via API device media (coldplay): Range **206** `video/mp4` + play Chromium ~5,17 s, 1092×614. **Não** havia item VIDEO na playlist |
| 4 | Controlos aplicáveis | PASS | TEXT: Play/Pause/Stop/Restart. Vídeo (blob Preview): pause/seek/resume. Overlay vídeo interceptou alguns cliques chrome (workaround: CDP) |
| 5 | Transições entre tipos | BLOCKED / parcial | Multi-tipo VIDEO→IMAGE **BLOCKED** (playlist só TEXT). Loop automático TEXT OK. Next em 1 item → LOADING temporário; recuperado Stop→Play (INC-20261017-001) |
| 6 | Progressão automática + item inválido | PASS | TEXT auto-loop; blob inválido → `MediaError` code **4** sem destruir sessão |
| 7 | Disponibilidade pós-sequência | PASS | Após Stop→Play e loop, TEXT voltou a reproduzir (`00:01`/`00:10`, Pause pressed) |
| 8 | Isolamento / provider (amostra) | PASS | Sem auth → **401**; coldplay Drive → 206 + `ftyp` MP4 (não JSON R2) |
| 9 | Evidências anexadas | PASS | Este relatório + incident log; probe `D:\Vitrine360-Lab\MULTI-MEDIA-VALIDATION-2026-10-17\` (PASS=7 FAIL=3) |
| 10 | Paragem de emergência (se aplicável) | N/A | Sem indício cross-tenant / perda de dados / alteração fora de âmbito |

\* Restrição: vídeo demonstrado no mesmo host Preview + Chromium via media endpoint autorizado, não como item VIDEO da playlist.

---

## 4. Critérios críticos da sessão (runbook §4)

| ID | Critério | Estado | Evidência desta sessão |
|---|---|---|---|
| S-01 | Player carrega sem erros impeditivos | PASS | Player Preview + chrome controlos; sem ecrã preto permanente |
| S-02 | Playlist itens/ordem | PASS | Observado TEXT · 1 of 1 conforme playlist de teste actual |
| S-03 | Vídeo imagem (+ som se existir) | PASS* | Coldplay Preview: decode/play 1092×614; muted-first aceite; áudio não exigido como FAIL |
| S-04 | Controlos aplicáveis | PASS | TEXT play/pause/stop/restart; vídeo pause/seek no blob Preview |
| S-05 | Transições sem bloqueio permanente | PASS* | Sem bloqueio permanente após recuperação; multi-tipo **NOT TESTED** (playlist 1×TEXT). INC-001 resolvido com workaround |
| S-06 | Artefacto inválido controlado | PASS | `MediaError` 4 em blob inválido; sessão TEXT intacta |
| S-07 | Sem acesso indevido entre tenants | PASS | Media sem auth → 401; sem testes cross-tenant com dados reais |
| S-08 | Provider correcto na entrega | PASS | Asset Drive: 206 `video/mp4` + assinatura `ftyp` |
| S-09 | Sem perda/alteração não autorizada de dados | PASS | Sem migrações, env, deploy, commit; Git WIP preservado |
| S-10 | Limitações conhecidas listadas abaixo | PASS | Secção 5 actualizada |

\* Ver restrições na decisão (secção 7).

---

## 5. Limitações ainda visíveis (obrigatório no fecho)

| ID | Limitação | Aceite nesta onda? | Observação na sessão |
|---|---|---|---|
| L-01 | TV TCL não validada | Sim (fora de âmbito) | Não testado |
| L-02 | 4K / bitrate elevado | Sim (fora) | Probe local FAIL alinhado |
| L-03 | HEVC | Sim (fora) | Não testado / fora |
| L-04 | Stress imagens grandes | Sim (fora) | Não stressado |
| L-05 | Paint QR/EVENT/NEWS live | Sim (fora) | Não testado |
| L-06 | 1080p60 browser | Sim (fora) | Não exigido |
| L-07 | `/player/lab` bloqueado | Sim (fora) | Confirmado fora de uso |
| L-08 | PRO02B-S por WIP | Sim | WIP 82; HEAD inalterado |
| L-09 | Disco E: limitado | Sim | Lab/probe em D: |
| L-10 | Poucos assets Drive live | Sim | Amostra coldplay + TEXT |

**Restrições adicionais observadas nesta sessão (não estavam como L-*):**

| ID | Restrição | Impacto |
|---|---|---|
| R-01 | Playlist de teste com **apenas TEXT** | Transições multi-tipo e VIDEO-as-playlist-item não observados no player |
| R-02 | Next em playlist de 1 item → estado LOADING até Stop→Play | Workaround documentado (INC-20261017-001) |
| R-03 | Canvas pode mostrar “Associe conteúdo” enquanto chrome reproduz TEXT | Cosmético / UX; não impediu controlos |

---

## 6. Incidentes da sessão

| INC ID | Gravidade | Estado | Ligação |
|---|---|---|---|
| INC-20261017-001 | média | resolvido (workaround) | `PILOT-INCIDENT-LOG.md` |

Incidentes críticos abertos: **0**.

---

## 7. Decisão de encerramento

| Decisão | Condição |
|---|---|
| **APROVADO PARA A ONDA DEFINIDA** | S-01…S-09 = PASS; zero incidentes críticos abertos |
| **APROVADO COM RESTRIÇÕES** | Essenciais PASS; limitações não críticas aceites; zero críticos abertos |
| **REPROVADO** | Falha crítica ou requisito essencial FAIL |
| **INCONCLUSIVO** | Evidência insuficiente |
| **NOT STARTED** | Sessão ainda não executada |

### Decisão actual

```text
APROVADO COM RESTRIÇÕES
```

**Justificação:** S-01…S-09 observados com PASS no âmbito PC/Chromium/Preview; zero incidentes críticos; isolamento e provider Drive amostrados. Não se declara **APROVADO PARA A ONDA DEFINIDA** porque: (1) VIDEO H.264 foi provado via media API + decode Chromium, não como item VIDEO da playlist; (2) transições multi-tipo VIDEO→IMAGE **não** foram executáveis (playlist só TEXT); (3) INC-001 (LOADING pós-Next) exige workaround Stop→Play. L-01…L-10 e R-01…R-03 permanecem vigentes.

**Não autoriza** Production, TV TCL, 4K/HEVC, nem lançamento público.

---

## 8. Assinaturas / fecho

| Papel | Nome | Data | Assinatura / ok |
|---|---|---|---|
| Operador da sessão | Cursor Agent (autorizado) | 2026-10-17 | Execução + relatório |
| Revisor (opcional) | | | |

### Git no fecho

| Campo | Valor |
|---|---|
| HEAD | `9d4ee96e64d7e1d0859269f2ad9398132b21dde0` |
| Branch | `main` (ahead 1 vs origin — inalterado pela sessão) |
| WIP count | **82** (preservado; docs `docs/pilot/` incluídos no inventário untracked) |
| Acções proibidas | Nenhuma migração / commit / push / deploy / env / alias |

---

## 9. Reavaliação pós-piloto — investigação INC (2026-10-17 ~19:45+)

> **Não altera** a decisão da secção 7. Nova execução de diagnóstico/correção em WIP local.  
> Preview `nf21vdv55` / `dpl_5WdTEeG9da9LUvkCsihVzkMxd8QZ` **inalterado**. Sem commit / push / deploy / env / DB.

### 9.1 Diagnóstico

| INC | Causa | Correção local |
|---|---|---|
| INC-001 | Next em 1 item → `selectIndex(0)` → LOADING; chrome “A carregar…” até MEDIA_READY | Soft-restart timer slides: manter PLAYING + reset posição + generation++ |
| INC-002 | Body do TEXT default (“Associe conteúdo…”) no canvas vs tipo TEXT no chrome — **mesma** fonte de item, copy enganador | Marcadores TEXT + copy default novo (só criações futuras) |

### 9.2 Testes executados (fixtures isoladas)

| Suite | Resultado |
|---|---|
| `scripts/test-pilot-inc-20261017.ts` | **6/6 PASS** |
| `test:runtime-playback-01` | **36/36 PASS** |
| `test:runtime-playback-02` | **33/33 PASS** |
| `test:runtime-playback-03` (PLAYLIST-044…048) | **48/48 PASS** |

### 9.3 Matriz de validação pedida (Fase C)

| # | Cenário | Resultado | Nota |
|---|---|---|---|
| 1 | Next playlist 1 item | PASS (unit/controller) | Runtime Preview **NOT TESTED** |
| 2 | Next playlist vários itens | PASS (unit) | Continua LOADING no item seguinte |
| 3 | Recuperação após erro media | PASS (unit) | ERROR→PLAY→LOADING→READY |
| 4 | Consistência canvas/cabeçalho/item | PASS (análise + markers) | Não era dual-state; runtime Preview NOT TESTED |
| 5 | Vídeo como item VIDEO de playlist | NOT TESTED (runtime) | Só fixtures controller; sem redeploy |
| 6 | Transições TEXT→VIDEO→IMAGE | PASS (unit) / NOT TESTED (runtime) | Controller multi-item; Preview playlist ainda 1×TEXT |

### 9.4 Decisão desta reavaliação

```text
CORRIGIDO EM WIP — RUNTIME PREVIEW PENDENTE
```

A decisão original do piloto (**APROVADO COM RESTRIÇÕES**) **mantém-se**. Não se promove a onda sem evidência runtime no Preview após deploy autorizado.

---

## 10. Validação runtime — candidato Preview isolado (2026-10-17 ~20:08+)

> Nova execução autorizada. **Não** altera a decisão da secção 7.  
> Preview anterior `dpl_5WdTEeG9da9LUvkCsihVzkMxd8QZ` / `nf21vdv55` **preservado** (READY).  
> Sem alias, staging, Production, commit, push, migração ou mutação de dados.

### 10.1 Candidato

| Campo | Valor |
|---|---|
| URL | `https://vitrine360-qorj3412l-egaslemos-5751s-projects.vercel.app` |
| Deployment ID | `dpl_38bmVUuNaDpmztfzPTE9dGo8XSrx` |
| Estado | READY · target preview · **sem alias** |
| Health | `environmentHint=preview`, DB `vitrine360-preview-…turso.io`, R2 `vitrine360-preview` |
| `TENANT_DRIVE_ENABLED` | Confirmado `true` (Preview env; pré-existente) |
| Overlay | HEAD `9d4ee96` + WIP media-MT + soft-restart + TEXT markers + FORCE_SYNC types |
| Aliases TV/staging/psi | **Inalterados** (TV continua `j3yl82ufn`) |

### 10.2 Testes locais pré-publicação

| Suite | Resultado |
|---|---|
| `test-pilot-inc-20261017.ts` | 6/6 PASS |
| runtime-playback-01/02/03 | 36/36, 33/33, 48/48 PASS |
| drive-mt-phase2-2 / drive-mt / google-drive | 25/25, 15/15, PASS |
| oauth-app-origin.test.ts | 22/22 PASS |
| `tsc --noEmit` / `next build` (local) | PASS |
| 1.ª tentativa deploy | FAIL TS2322 FORCE_SYNC (overlay incompleto) → corrigido com `device-command` + `command-mapping` |

### 10.3 Runtime no candidato

| Cenário | Estado | Evidência |
|---|---|---|
| INC-001 Next 1×TEXT soft-restart | **PASS** | gen 5→6, `status=PLAYING`, pos `00:00`→`00:01`, sem “A carregar”, `softRestartOk=true` |
| INC-002 identidade TEXT | **PASS*** | Eyebrow `VITRINE360 · TEXTO`, title `Vitrine360 pronta`, chrome `TEXT · 1 of 1`, `data-media-kind=text` |
| Body TEXT legado | Esperado | Body DB ainda “Associe conteúdo…” (sem mutação de conteúdo); *não* dual-state |
| Next multi-item | **BLOCKED** | Manifest: 1 item TEXT (`0639ed33…`); sem alterar dados |
| TEXT→VIDEO→IMAGE | **BLOCKED** | Idem |
| coldplay como item VIDEO da playlist | **BLOCKED** | Não está na playlist; 206/`ftyp` só prova entrega media API |
| coldplay Drive Range + auth | **PASS** (entrega) | 206 `video/mp4` + `ftyp` + Content-Range; sem auth → 401; sem R2 JSON |
| Regressões suites locais | PASS | Ver 10.2 |

### 10.4 Decisão desta validação

```text
INC-001 VALIDADO EM PREVIEW ISOLADO
INC-002 IDENTIDADE VALIDADA (body legado DB permanece)
CENÁRIOS MULTI-TIPO / VIDEO-PLAYLIST BLOCKED SEM MUTAÇÃO DE DADOS
```

**Não** promove o candidato. **Não** autoriza lançamento geral. Decisão do piloto (secção 7) mantém-se **APROVADO COM RESTRIÇÕES**.

---

## 11. Tentativa playlist mista TEXT→VIDEO→IMAGE (2026-10-17 ~20:15+)

> Objectivo: desbloquear cenários multi-tipo e `coldplay` como item VIDEO real no candidato `qorj3412l`.  
> Decisão do piloto (secção 7) **inalterada**.

### 11.1 Git / preservação

| Campo | Valor |
|---|---|
| HEAD | `9d4ee96` |
| WIP antes | **87** |
| Commit / push / deploy / aliases | **Não** |
| Preview antigo `dpl_5WdTEe…` | Intacta |
| Candidato `dpl_38bmVUu…` | Intacta (sem redeploy) |

### 11.2 Recursos de teste existentes

| Recurso | Estado |
|---|---|
| Playlist Padrão `0639ed33…` no device lab | 1× TEXT (sessão anterior) |
| Asset `coldplay` `1efa3e28…` | Existe no tenant lab (entrega API já PASS) |
| Asset IMAGE histórico `85fc22dd…` | Candidato a fixture (usado em TEST-PLAYER-ISOLATED anterior; já limpo) |
| Playlist TEST-PLAYER-ISOLATED antiga | **Já eliminada** (cleanup autorizado prévio) |

### 11.3 Tentativa de preparar fixture isolada

| Passo | Resultado |
|---|---|
| Confirmar candidato + staging partilham DB preview | PASS — ambos `vitrine360-preview-elemos…turso.io` |
| Ligar à Preview DB com `.env.preview.runtime` | **FAIL** — token HTTP **401** (expirado) |
| `vercel env pull` Preview | URL OK; `DATABASE_AUTH_TOKEN` / `AUTH_SECRET` **len=0** (sensitive não materializam) |
| `vercel env run -e preview` (sem `.env.local`) | `DATABASE_URL` presente; **tokenLen=0** — sem escrita DB possível |
| Criar playlist TEST via admin staging | **Não executado** — fora do âmbito (proibido alterar/usar staging como bypass) |
| Mutar Playlist Padrão / assets / devices reais | **Recusado** por protocolo |

### 11.4 Cenários runtime pedidos

| Cenário | Estado | Motivo |
|---|---|---|
| Playlist TEXT → VIDEO(coldplay) → IMAGE | **BLOCKED** | Sem credencial Preview sensível para criar fixture isolada |
| coldplay como item VIDEO da playlist | **BLOCKED** | Idem; 206 API ≠ item de playlist |
| Transições + Next/Prev/Pause/Play na mista | **BLOCKED** | Dependem da fixture |
| LOADING permanente / erros controlados | **NOT TESTED** | Sem playlist mista no player |

### 11.5 Recursos criados nesta tentativa

**Nenhum.** Sem INSERT/UPDATE/DELETE na Preview DB; sem reassign de device; sem novo deployment.

### 11.6 Decisão desta tentativa

```text
BLOCKED — FIXTURE ISOLADA INDISPONÍVEL (CREDENCIAIS PREVIEW SENSÍVEIS)
```

Para desbloquear, é necessária **autorização separada** para um destes caminhos (sem tocar Production/aliases):

1. Materializar `DATABASE_AUTH_TOKEN` + `AUTH_SECRET` Preview numa sessão operativa com secrets injectados; ou  
2. Autorizar criação da playlist TEST via UI/API admin no host allowlisted, com restore explícito do device lab.

Até lá: decisão original **APROVADO COM RESTRIÇÕES** mantém-se.

---

## 12. Desbloqueio INC-003 — fixture mista + runtime (2026-10-17 ~20:25+)

> Via administrativa **TV** (`vitrine360-tv.vercel.app`) — mesma Preview DB que o candidato; **não** staging; **não** PSI (Production).  
> Sem novo deployment; candidato `qorj3412l` / `dpl_38bmVUu…` inalterado.

### 12.1 Via administrativa (avaliação)

| Critério | Evidência |
|---|---|
| APIs existentes | `POST /api/admin/playlists`, `PATCH add_item`, `POST /api/admin/contents`, `POST …/devices/{id}/assign`, `DELETE` playlist/content |
| Tenant-scoped | `requireSession` + filtros `tenantId` em services |
| Host allowlisted | TV OAuth host; sessão ADMIN Egas Workspace já activa |
| Mesma DB do candidato | TV + `qorj3412l` → `vitrine360-preview-elemos…turso.io` |
| Device lab | `MEU CEL-GDRIVE` `0f6bce91…` |
| Estado anterior capturado | `currentPlaylistId=0639ed33…` (Playlist Padrão), `manifestVersion=9` |
| Staging / Production | **Não usados** (PSI = Production DB — recusado) |

### 12.2 Fixture isolada

| Campo | Valor |
|---|---|
| Playlist | `TEST-MIXED-INC003-2026-10-17T18-26-06-988Z` (`cf38c660…`) |
| Sequência | TEXT → VIDEO(`1efa3e28…` coldplay, Drive) → IMAGE(`85fc22dd…`) |
| Conteúdos temporários | `2ee299dc…`, `6cdcb562…`, `7878c182…` |
| Assets históricos | **não** eliminados / **não** mutados |
| Playlist Padrão | version **7** antes e depois (intacta) |

### 12.3 Runtime no candidato `qorj3412l`

| Cenário | Estado | Evidência |
|---|---|---|
| TEXT primeiro | **PASS** | idx 0, `data-media-kind=text`, title TEST TEXT INC003…, PLAYING |
| coldplay como VIDEO de playlist | **PASS** | idx 1, `<video>` 1092×614, playing, t 3.4→4.9 s; asset `1efa3e28…` no manifest |
| VIDEO → IMAGE | **PASS** | idx 2, still `naturalWidth=64`, PLAYING |
| Pause / Play | **PASS** | IMAGE PAUSED → PLAYING |
| Next wrap | **PASS** | IMAGE → TEXT idx 0 PLAYING |
| LOADING permanente | **PASS** (ausente) | nenhum snap stuck em LOADING |
| Erro de media forçado | **NOT TESTED** | não injectado artefacto inválido nesta sessão |

### 12.4 Restauro

| Passo | Resultado |
|---|---|
| Reassign Playlist Padrão | PASS — manifestVersion 11; device `0639ed33…` |
| DELETE playlist TEST | PASS |
| DELETE 3 conteúdos TEST | PASS |
| Assets coldplay + image intactos | PASS |
| playlistCount=1 (só Padrão) | PASS |
| Outro device (`navegador edge`) | permanece em Playlist Padrão |

### 12.5 Git / deployments

| Campo | Valor |
|---|---|
| HEAD | `9d4ee96` |
| WIP | **87** (preservado) |
| Commit / push / deploy / aliases | **Não** |
| Candidatos | `dpl_38bmVUu…` e `dpl_5WdTEe…` intactos |

### 12.6 Decisão desta execução

```text
INC-003 DESBLOQUEADO — RUNTIME MISTO PASS NO CANDIDATO ISOLADO
```

Decisão original do piloto (**APROVADO COM RESTRIÇÕES**) **mantém-se** (sem promoção; TV física / 4K / etc. ainda fora de âmbito).

---

## 13. Recuperação após erro de media (E-01…E-06) — 2026-10-17 ~20:35+

> Candidato inalterado: `qorj3412l` / `dpl_38bmVUu…`. Sem deploy, aliases, staging ou Production.  
> Contrato: `usePlaybackRecovery` — ERROR → 1 retry (2,5 s) → NEXT (4,5 s); LOADING watchdog 30 s → `MEDIA_TIMEOUT`.

### 13.1 Preparação

| Item | Valor |
|---|---|
| Git antes | HEAD `9d4ee96`, WIP **87** |
| Harness local | Probe `127.0.0.1:8765` + blob `NOT_A_REAL_VIDEO` → MediaError **4** |
| Unitário (não substitui integrado) | `test-runtime-playback-05` MEDIA-010/019/024/029/054-* **PASS** |
| Via remota | Admin TV (`vitrine360-tv.vercel.app`), mesma Preview DB |
| Device lab (antes) | `MEU CEL-GDRIVE` → Playlist Padrão `0639ed33…`, manifest **11** |
| Fixture | `TEST-ERRREC-E06-…` (`dc094e49…`) TEXT → VIDEO(coldplay) → IMAGE |
| Isolamento | Padrão version **7** intacta; asset `coldplay` **não** mutado |

### 13.2 Resultados E-01…E-06

| ID | Cenário | Estado | Evidência (runtime `qorj3412l`) |
|---|---|---|---|
| E-01 | Ficheiro inválido | **PASS** | Injecção blob inválido no `<video>` → MediaError **4**; overlay “Unsupported media format”; status `ERROR` |
| E-02 | Falha de entrega | **PASS** | `GET /api/device/media/00000000-…` → HTTP **401** (asset inexistente; coldplay intacto); player `ERROR` → retry → `ERROR` → skip |
| E-03 | Continuação | **PASS** | Após 2.ª falha, contrato aplica `NEXT` → index **2** `still` `PLAYING` (passagem automática **definida** pelo recovery) |
| E-04 | Controlos pós-falha | **PASS** | No still: Pause→`PAUSED`, Play→`PLAYING`, Next→TEXT, Previous→still |
| E-05 | Estado / LOADING | **PASS** | Sem bloqueio permanente em `LOADING`; estados coerentes com o item actual |
| E-06 | Isolamento + restauro | **PASS** | Device → Padrão (manifest **13**); playlist+3 conteúdos TEST eliminados; `coldplay`+image intactos; playlistCount=1; outro device inalterado |

### 13.3 Notas

- Falha de entrega (401 JSON) foi classificada no elemento como MediaError **4** / overlay “Unsupported media format” (corpo não-MP4); a recuperação (retry→skip) manteve-se conforme contrato.
- Não se alterou o ficheiro/asset real `coldplay` nem a Playlist Padrão.
- Nenhum incidente novo aberto; sem regressão face a INC-001/002/003.

### 13.4 Git / deployments (após)

| Campo | Valor |
|---|---|
| HEAD | `9d4ee96` |
| WIP | **87** (preservado) |
| Commit / push / deploy / aliases / env | **Não** |
| Candidatos | `dpl_38bmVUu…` e `dpl_5WdTEe…` intactos |
| Decisão piloto | **APROVADO COM RESTRIÇÕES** (inalterada) |
