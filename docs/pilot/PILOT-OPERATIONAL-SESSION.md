# Vitrine360 — Sessão operacional do piloto controlado

**Estado da sessão:** `COMPLETED` (fase 1 + fase 2 fixture + fase 3 regressão E-01…E-06)  
**Data / hora (início):** 2026-10-17 ~20:58 +0200  
**Data / hora (fim fase 1):** 2026-10-17 ~21:05 +0200  
**Data / hora (fase 2 fixture):** 2026-10-17 ~21:04–21:10 +0200  
**Data / hora (fase 3 ERRREC):** 2026-10-17 ~21:14–21:20 +0200  
**Decisão formal de prontidão:** `APTO COM RESTRIÇÕES` — `FINAL-PILOT-READINESS-REVIEW.md`  
**Protocolo:** `PILOT-RUNBOOK.md`  
**Executor:** Cursor Agent (sessão operacional autorizada)

> Esta sessão **não** autoriza lançamento geral, alteração de aliases, novo deploy, nem expansão para TCL/4K/HEVC.  
> Fase 1: sem mutação de dados. Fase 2: fixture temporária **explicitamente autorizada** + restauro obrigatório (secção 12).

---

## 1. Identificação da sessão e do deployment

| Campo | Valor |
|---|---|
| URL testada | `https://vitrine360-qorj3412l-egaslemos-5751s-projects.vercel.app` |
| Player URL | `…/player` (partilha Preview já autorizada; parâmetro de share **não** reproduzido aqui) |
| Deployment ID | `dpl_38bmVUuNaDpmztfzPTE9dGo8XSrx` |
| Host curto | `qorj3412l` |
| Estado deployment | **READY** · target preview · `alias: []` (sem aliases) |
| `/api/health` | `environmentHint=preview` · DB `vitrine360-preview-elemos…turso.io` · R2 `vitrine360-preview` |
| SO | Windows 10 (build 26200) |
| Navegador | Chromium embutido Cursor (`Chrome/148…` / Cursor 3.25.6) |
| Device lab | `0f6bce91…` / MEU CEL-GDRIVE |
| Tenant lab | `14b57fef…` |
| Playlist observada | Playlist Padrão `0639ed33…` · **1 item TEXT** · version **7** · manifest device **13** |

---

## 2. Âmbito autorizado

| Incluído | Excluído nesta sessão |
|---|---|
| Preview `qorj3412l` | Production / staging / PSI |
| PC + Chromium | TV TCL |
| H.264 ≤ 1080p30 (quando VIDEO disponível) | 4K / HEVC / 1080p60 |
| Leitura + smoke de player/media | Criação de fixtures / mutação de playlists |
| Evidência anterior E-01…E-06 (referência) | Reexecução de E-01…E-06 sem autorização de fixture |

---

## 3. Estado inicial do Git

| Campo | Valor |
|---|---|
| Branch | `main...origin/main [ahead 1]` |
| HEAD | `9d4ee96` (`9d4ee96e64d7e1d0859269f2ad9398132b21dde0`) |
| WIP (`git status --short` linhas) | **87** |
| Commit / push / deploy nesta sessão | **Não** |

---

## 4. Pré-voo (runbook §2)

| ID | Verificação | Estado | Evidência desta sessão |
|---|---|---|---|
| P1 | Preview disponível | **PASS** | HTTP 200 health + player; deployment READY |
| P2 | Health = Preview | **PASS** | `environmentHint=preview`; hosts preview (não Production) |
| P3 | Device de teste autorizado | **PASS** | Player abriu com device lab; controlos activos |
| P4 | Playlist/conteúdos isolados | **PASS*** | Estado actual = Playlist Padrão (pós-restauro); **sem** fixture mista nesta sessão |
| P5 | Artefactos no âmbito | **PASS*** | Asset coldplay Drive registado (amostra entrega); playlist actual só TEXT |
| P6 | Limitações revistas | **PASS** | L-01…L-10 aceites conforme readiness |
| P7 | WIP / PRO02B-S | **PASS** | WIP 87; PRO02B-S FAIL conhecido (não bloqueante PC) |

\* P4/P5: não se criou playlist de teste isolada nesta sessão (sem autorização de mutação).

---

## 5. Checklist dos testes executados

Estados usados: `PASS` · `FAIL` · `BLOCKED` · `NOT RUN`  
`PRIOR` = evidência de sessão anterior documentada; **não** conta como reexecução.

### 5.1 Critérios S-01…S-10 (runbook §4)

| ID | Resultado esperado | Procedimento nesta sessão | Observado | Evidência | Estado |
|---|---|---|---|---|---|
| S-01 | Player carrega sem erro impeditivo | Abrir player no candidato | TEXT a reproduzir; controlos visíveis; sem ecrã preto | Screenshot lab + snapshot DOM | **PASS** |
| S-02 | Playlist itens/ordem esperados | Observar chrome/DOM + admin GET | 1× TEXT · idx 0 · título “Vitrine360 pronta”; Padrão | DOM `data-playback-index=0` `kind=text` | **PASS** (estado actual 1×TEXT) |
| S-03 | Vídeo H.264 reproduz como conteúdo | — | Playlist **sem** item VIDEO; não mutar Padrão | — | **NOT RUN** |
| S-04 | Controlos aplicáveis | Pause → Play em TEXT | `PAUSED` → `PLAYING` | CDP Runtime | **PASS** |
| S-05 | Transições sem bloqueio permanente | Next em 1×TEXT (soft-restart); multi-tipo | Next: gen↑, `PLAYING`, sem LOADING stuck. TEXT→VIDEO→IMAGE **não** disponível sem fixture | CDP | **PASS*** (1 item) / multi-tipo **NOT RUN** |
| S-06 | Artefacto inválido controlado | Não injectar erro sem fixture autorizada | — | E-01…E-06 = **PRIOR** §13 | **NOT RUN** |
| S-07 | Sem acesso indevido (amostra) | `GET` media coldplay **sem** auth (cliente externo) | **401** | PowerShell Head | **PASS** |
| S-08 | Provider correcto (amostra) | Range `bytes=0-15` no player (sessão device) | **206** `video/mp4` + Content-Range + assinatura ftyp; asset `google_drive` | CDP fetch + admin media meta | **PASS** |
| S-09 | Sem perda/alteração não autorizada | Só GET admin + player; sem POST mutação | Device em Padrão; playlistCount=1; coldplay+image intactos; 0 playlists TEST residuais | Admin GET | **PASS** |
| S-10 | Limitações documentadas | Registar L-* | Ver §9 | Este documento | **PASS** |

### 5.2 Passos runbook §3

| Passo | Estado | Notas |
|---|---|---|
| 0 Cabeçalho | **PASS** | Secção 1 |
| 1 Acesso | **PASS** | Player Preview |
| 2 Playlist/ordem | **PASS** | 1× TEXT (Padrão) |
| 3 Vídeo H.264 item playlist | **NOT RUN** | Sem VIDEO na playlist actual |
| 4 Controlos | **PASS** | TEXT Pause/Play; Stop→Play |
| 5 Transições multi-tipo | **NOT RUN** | Requer fixture TEXT→VIDEO→IMAGE |
| 6 Progressão + inválido | **NOT RUN** | E-01…E-06 não reexecutados |
| 7 Disponibilidade pós-sequência | **PASS** | Stop→Play → TEXT `PLAYING` |
| 8 Isolamento/provider | **PASS** | 401 externo + 206 Drive |
| 9 Evidências | **PASS** | Este relatório + screenshot |
| 10 Emergência | N/A | Sem gatilho |

### 5.3 E-01…E-06 (recuperação)

| ID | Estado nesta sessão | Referência |
|---|---|---|
| E-01…E-06 | **NOT RUN** (evidência **PRIOR**) | `PILOT-RUN-REPORT.md` §13 — todos PASS em sessão anterior no mesmo candidato; **não** repetidos aqui |

### 5.4 Contagem desta sessão

| Estado | Quantidade (S-01…S-10 + passos materiais) |
|---|---|
| **PASS** | 12 (P1–P3,P6–P7; S-01,S-02,S-04,S-07,S-08,S-09,S-10; soft-restart/Stop-Play; passo 7) |
| **FAIL** | **0** |
| **BLOCKED** | **0** (ambiente confirmado) |
| **NOT RUN** | S-03; S-05 multi-tipo; S-06; E-01…E-06; passos 3/5/6 |

Nota: P4/P5 marcados PASS com asterisco (estado de laboratório pós-restauro, sem fixture nova).

---

## 6. Resultados e evidências

| Artefacto | Localização |
|---|---|
| Relatório desta sessão | `docs/pilot/PILOT-OPERATIONAL-SESSION.md` |
| Screenshot TEXT player | `D:\Vitrine360-Lab\PILOT-OPS-2026-10-17\ops-session-text-player.png` |
| Health JSON | Resposta `/api/health` (hosts preview) — sem secrets |
| Soft-restart | Next 1×TEXT: `status=PLAYING`, generation 4→5 |
| Media Range | 206 + `bytes 0-15/3947493` + ftyp no coldplay |
| Unauth media | HTTP 401 (cliente externo) |
| Estado dados | Admin GET: Padrão v7; manifest 13; playlistCount=1 |

**Não** foram impressos tokens, cookies nem Bearer nas evidências.

---

## 7. Incidentes e bloqueios

| Tipo | Detalhe |
|---|---|
| Incidentes novos | **Nenhum** |
| Incidentes críticos abertos | **0** |
| Bloqueio de ambiente | **Não** — candidato READY + health Preview |
| Limitação operacional (fase 1) | Sem autorização de fixture → S-03 / multi-tipo NOT RUN — **superada na fase 2** (secção 12); E-* continua NOT RUN |

---

## 8. Estado final dos dados (verificado)

| Recurso | Estado |
|---|---|
| Device lab (fim fase 1) | Playlist Padrão `0639ed33…`, manifest **13**, ACTIVE |
| Device lab (fim fase 2) | Playlist Padrão, manifest **15** (após restauro) |
| Outro device (`0121cb83…`) | Playlist Padrão |
| Playlist Padrão | version **7**, nome intacto |
| Playlists TEST residuais | **0** (após restauro fase 2) |
| Asset coldplay `1efa3e28…` | Presente · `google_drive` · `video/mp4` · size 3947493 |
| Asset image `85fc22dd…` | Presente · `google_drive` |
| Mutações fase 1 | Nenhuma |
| Mutações fase 2 | Fixture TEMP + restauro completo (autorizado) |

---

## 9. Limitações remanescentes

Mantêm-se L-01…L-10 de `KNOWN-LIMITATIONS.md`, em particular:

- L-01 TCL fora de âmbito  
- L-08 PRO02B-S / WIP 87  
- L-10 amostra Drive limitada  
- Body TEXT legado “Associe conteúdo…” (cosmético; identidade `VITRINE360 · TEXTO` OK)

**Restrição adicional (fase 1):** S-03 / multi-tipo / E-* NOT RUN até autorização de fixture — **resolvida na fase 2** para S-03/S-05/controlos (secção 12).  
E-01…E-06 e artefacto inválido (runbook S-06) permanecem **fora** desta autorização.

---

## 10. Recomendação final (actualizada após fase 2)

```text
CONTINUAR O PILOTO — RESTRIÇÕES DO ÂMBITO PC MANTIDAS
```

**Fundamento (após secção 12):**

1. Ambiente Preview `qorj3412l` correcto (health, READY, sem aliases).  
2. Fase 1: isolamento 401, Drive 206/ftyp, TEXT, soft-restart **PASS**.  
3. Fase 2: S-03 VIDEO-as-item, S-05 TEXT→VIDEO→IMAGE, controlos VIDEO/still **PASS** com restauro **PASS**.  
4. E-01…E-06 **não** reexecutados nesta autorização (PRIOR §13 apenas).  
5. Classificação de prontidão permanece **APTO COM RESTRIÇÕES** (L-01…L-10; sem TCL/4K/HEVC; sem promote).  
6. **Não** autoriza lançamento geral nem expansão automática do âmbito.

---

## 11. Verificação final fase 1 (histórico)

| Verificação | Resultado |
|---|---|
| Commit / push | **Não** |
| Novo deployment | **Não** |
| Alteração de aliases | **Não** |
| Alteração Production / staging / env / DB schema | **Não** |
| WIP preexistente preservado | **Sim** (87) |
| Código funcional alterado | **Não** |
| Documentação criada nesta sessão | `docs/pilot/PILOT-OPERATIONAL-SESSION.md` (+ screenshot em D:) |

### Git no fecho (fase 1)

| Campo | Valor |
|---|---|
| HEAD | `9d4ee96` |
| WIP | **87** |
| Ahead | 1 (inalterado) |

---

## 12. Fase 2 — Fixture temporária autorizada (2026-10-17 ~21:04+)

> Autorização delimitada: fixture TEXT→VIDEO(coldplay)→IMAGE no candidato `qorj3412l` / `dpl_38bmVUu…`.  
> **Sem** E-01…E-06, código, deploy, aliases, commit/push ou Production.

### 12.1 Preflight

| Item | Resultado |
|---|---|
| Health Preview | PASS — `environmentHint=preview` |
| Git | HEAD `9d4ee96`, WIP **87** |
| Device lab (antes) | Padrão `0639ed33…`, manifest **13** |
| Playlist Padrão | version **7** |
| coldplay `1efa3e28…` | Presente · `google_drive` · size 3947493 — **não** modificado |
| IMAGE `85fc22dd…` | Presente · `google_drive` — reutilizada (não crítica) |
| Mecanismos restauro | assign Padrão + DELETE playlist/conteúdos TEST — disponíveis |
| Restauro garantível? | **Sim** → fixture iniciada |

### 12.2 Fixture criada

| Campo | Valor |
|---|---|
| Playlist | `TEST-OPS-S03S05-2026-10-17T19-05-26-371Z` (`f36efa7a…`) |
| TEXT | `dd83146f…` |
| VIDEO (ref coldplay) | `93267877…` → asset `1efa3e28…` |
| IMAGE (ref histórico) | `f5dce69c…` → asset `85fc22dd…` |
| Device após assign | playlist TEST, manifest **14** |
| Padrão durante teste | version **7** (inalterada) |

### 12.3 Resultados S-03 / S-05 / controlos

> Nota: nesta autorização, **“S-06” = controlos** da fixture. O S-06 do runbook (artefacto inválido) permanece **NOT RUN** (E-* excluídos).

| ID | Procedimento | Esperado | Observado | Evidência | Estado |
|---|---|---|---|---|---|
| S-03 | Next até VIDEO; observar play | VIDEO playlist a reproduzir (não só HTTP) | `kind=video` idx 1 content `93267877…`; src coldplay; **1092×614**; `PLAYING`; tempo 0.22→**1.74** s (motion) | CDP Runtime | **PASS** |
| S-05 | TEXT→VIDEO→IMAGE→wrap | Sequência completa sem LOADING stuck | TEXT `PLAYING` → VIDEO playing → still `imgW=64` `PLAYING` → wrap TEXT `PLAYING`; `loadingStuck=false` | CDP + screenshot TEXT | **PASS** |
| S-06* controlos VIDEO | Pause / Play | PAUSED → PLAYING | Pause: `PAUSED` paused=true; Play: `PLAYING` t=2.74 | CDP | **PASS** |
| S-06* controlos IMAGE | Pause / Play | PAUSED → PLAYING | still `PAUSED` → `PLAYING` | CDP | **PASS** |
| E-01…E-06 | — | Fora de autorização | — | — | **NOT RUN** |
| Runbook S-06 (inválido) | — | Fora de autorização | — | — | **NOT RUN** |

### 12.4 Restauro

| Passo | Resultado |
|---|---|
| Reassign Playlist Padrão | PASS — manifest **15** |
| DELETE playlist TEST | PASS |
| DELETE 3 conteúdos TEST | PASS (200,200,200) |
| Playlists TEST residuais | **0** |
| Conteúdos órfãos TEST | **0** |
| coldplay intacto | PASS (Drive, size 3947493) |
| IMAGE intacta | PASS |
| Padrão version | **7** |
| Outro device | permanece em Padrão |
| `restorePass` | **true** |

### 12.5 Evidências fase 2

| Artefacto | Local |
|---|---|
| Screenshot TEXT fixture | `D:\\Vitrine360-Lab\\PILOT-OPS-2026-10-17\\ops-fixture-text-item.png` |
| CDP S-03/S-05/S-06* | Observações acima (dims, motion, status) |
| Restauro | Admin GET pós-DELETE |

### 12.6 Incidentes fase 2

Nenhum. Zero FAIL.

### 12.7 Contagem acumulada (fase 1 + 2) — testes materiais

| Estado | Itens |
|---|---|
| **PASS** | Fase 1 smokes + S-01/S-02/S-04/S-07/S-08/S-09 + **S-03 + S-05 + S-06* controlos** + restauro |
| **FAIL** | **0** |
| **BLOCKED** | **0** |
| **NOT RUN** | E-01…E-06; runbook S-06 (artefacto inválido) |

### 12.8 Decisão desta fase

```text
FIXTURE PASS — S-03 / S-05 / CONTROLOS PASS — RESTAURO PASS
```

Não constitui lançamento geral nem expansão do âmbito (TCL/4K/etc.). Prontidão: **APTO COM RESTRIÇÕES** mantém-se.

### 12.9 Git após fase 2

| Campo | Valor |
|---|---|
| HEAD | `9d4ee96` |
| WIP | **87** (preservado) |
| Commit / push / deploy / aliases | **Não** |
| Código funcional | **Não** alterado |

> Nota: a linha “NOT RUN E-01…E-06” em §12.7 é histórica da fase 2. A **reexecução** E-01…E-06 está na **secção 13**.

---

## 13. Regressão E-01…E-06 (2026-10-17 ~21:14+)

> Autorização: regressão controlada de recuperação no candidato `qorj3412l` / `dpl_38bmVUu…`.  
> Procedimentos conforme `PILOT-RUN-REPORT.md` §13 (histórico) — **reexecutados**, não inferidos.  
> Mecanismo: fixture TEMP TEXT→VIDEO(coldplay ref)→IMAGE + falha isolada via CDP (blob inválido / URL media inexistente). **Sem** mutar asset `coldplay` nem Playlist Padrão.

### 13.1 Preflight

| Item | Valor |
|---|---|
| Git | HEAD `9d4ee96`, WIP **87** |
| Health | Preview OK |
| Device antes | Padrão `0639ed33…`, manifest **15** |
| Padrão | version **7** |
| coldplay | Drive, size 3947493 — intacto |
| Fixture | `TEST-ERRREC-REG-…` (`92d9113e…`) + conteúdos `926e2d36…` / `04d70bd2…` / `c254504a…` |
| Device com fixture | manifest **16** |

### 13.2 Resultados (esta sessão)

| ID | Procedimento executado | Esperado (§13 histórico) | Observado | Evidência | Estado |
|---|---|---|---|---|---|
| E-01 | Em VIDEO: injectar blob `NOT_A_REAL_VIDEO` (2 strikes) | MediaError 4 + overlay + ERROR; retry; skip | ERROR overlay “Unsupported media format”; `videoErr=4`; LOADING retry; still idx 2 `PLAYING` | CDP compact E-01 | **PASS** |
| E-02 | Em VIDEO: `src` → `/api/device/media/00000000-…` persistente até skip | Falha entrega + reação player (não só HTTP) | Probe HTTP **401** JSON; UI ERROR→retry LOADING→ERROR→still `PLAYING` | CDP + fetch probe | **PASS** |
| E-03 | Continuação após 2.ª falha | `NEXT` → item seguinte (contrato recovery) | E-01 e E-02: skip para still idx 2 `PLAYING` | Compact E-01/E-02 | **PASS** |
| E-04 | Após recuperação, no still | Pause/Play/Next/Previous | Pause→`PAUSED`; Play→`PLAYING`; Next→TEXT; Previous→still | CDP | **PASS** |
| E-05 | Estado / LOADING | Sem LOADING permanente | `finalStatus=PLAYING`; sem stuck | CDP | **PASS** |
| E-06 | Isolamento + restauro | Device→Padrão; TEST removidos; coldplay/Padrão intactos | manifest **17**; playlistCount=1; testGone; coldplay size 3947493; Padrão v7; orphans=0 | Admin GET | **PASS** |

### 13.3 Distinções

| Tipo | Conteúdo |
|---|---|
| Histórico §13 (PRIOR) | Sessão ~20:35 — PASS E-01…E-06 |
| **Repetido nesta sessão** | E-01…E-06 acima — todos **PASS** |
| Não executado | Nenhum dos E-01…E-06 |
| Inferência | **Não** usada como PASS |

### 13.4 Notas

- HTTP 401 do asset inexistente foi registado **separadamente** da reação UI (ERROR/overlay/skip).  
- Classificação demuxer no elemento para corpo JSON 401 continua MediaError **4** / “Unsupported media format” (igual ao histórico).  
- coldplay **não** modificado; falhas só por override de `video.src` no browser.  
- Incidentes novos: **nenhum**. FAIL: **0**.

### 13.5 Contagem desta regressão

| Estado | N |
|---|---|
| PASS | **6** (E-01…E-06) |
| FAIL | **0** |
| BLOCKED | **0** |
| NOT RUN | **0** |

### 13.6 Recomendação operacional (pós-regressão)

```text
REGRESSÃO E-01…E-06 PASS — CONTINUAR PILOTO PC/CHROMIUM/PREVIEW
```

Âmbito e classificação de prontidão (**APTO COM RESTRIÇÕES**) **inalterados**. Sem lançamento geral.

### 13.7 Git após regressão

| Campo | Valor |
|---|---|
| HEAD | `9d4ee96` |
| WIP | **87** |
| Commit / push / deploy / aliases / Production | **Não** |
| Docs alterados | `docs/pilot/PILOT-OPERATIONAL-SESSION.md` (§13) |
