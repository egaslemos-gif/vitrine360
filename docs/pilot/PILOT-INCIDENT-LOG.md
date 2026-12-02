# Vitrine360 — Registo de incidentes do piloto

**Versão do modelo:** 2026-10-17  
**Regra:** acrescentar entradas; **não** apagar evidências nem relatórios anteriores.  
**Proibido:** tokens, passwords, refresh tokens, PII desnecessária.

Estados de incidente: `aberto` · `em investigação` · `resolvido` · `não reproduzido`

Gravidade sugerida:

- **crítica** — isolamento entre tenants, acesso não autorizado, perda de dados, alteração de Production  
- **alta** — player inutilizável na onda, entrega sistematicamente errada  
- **média** — funcionalidade da onda degradada com workaround  
- **baixa** — cosmético / fora do âmbito da onda  

---

## Modelo de entrada (copiar por incidente)

```markdown
### INC-YYYYMMDD-NNN

| Campo | Valor |
|---|---|
| Data / hora | |
| Ambiente | Preview (URL/ID) |
| Navegador | Chromium … |
| Dispositivo | PC … |
| Passos para reproduzir | 1. … 2. … |
| Esperado | |
| Observado | |
| Gravidade | crítica / alta / média / baixa |
| Impacto | |
| Evidência | path screenshot / secção do run report / ID de rede (sem tokens) |
| Estado | aberto / em investigação / resolvido / não reproduzido |
| Próxima ação | |
| Responsável | |

Notas livres:
```

---

## Incidentes registados

### INC-20261017-001

| Campo | Valor |
|---|---|
| Data / hora | 2026-10-17 ~19:30 +0200 |
| Ambiente | Preview `vitrine360-nf21vdv55-…` / `dpl_5WdTEeG9da9LUvkCsihVzkMxd8QZ` |
| Navegador | Chromium (Cursor IDE browser) |
| Dispositivo | PC Windows |
| Passos para reproduzir | 1. Abrir player do device de teste com playlist de **1 item TEXT**. 2. Iniciar Play. 3. Premir **Next**. |
| Esperado | Loop no único item, ou Next no-op sem perder estado reproduzível |
| Observado | HUD ficou em estado **LOADING** (`A carregar…` / pause:false) sem avanço automático. **Stop** seguido de **Play** restaurou TEXT · 1 of 1 com timer `00:01`/`00:10` |
| Gravidade | média |
| Impacto | Transição Next em playlist de 1 item degrada UX até workaround; **não** bloqueio permanente; não afecta isolamento |
| Evidência | `PILOT-RUN-REPORT.md` passos 5/7 e S-05; avaliação CDP Runtime no player Preview |
| Estado | resolvido (workaround Stop→Play); causa de raiz **não** corrigida nesta sessão (código fora de âmbito) |
| Próxima ação | Onda seguinte / autorização de fix: investigar transição Next com `items.length === 1` e estado MEDIA_LOADING |
| Responsável | Equipa player (pós-piloto) |

Notas livres: Não houve indício de cross-tenant, 401 incorrecto, nem alteração de dados. Sessão continuou após recuperação.

#### Follow-up 2026-10-17 (investigação + correção dirigida — sem redeploy)

| Campo | Valor |
|---|---|
| Causa demonstrada | `next()` com `repeatMode=PLAYLIST` num único item chama `selectIndex(0)` → `applyItemAt` → **LOADING** + `generation++`. O chrome mostra “A carregar…” até `MEDIA_READY`. Em slides de timer (TEXT/IMAGE) o remount via LOADING pode deixar a UI parcada se READY atrasar/falhar; Stop→Play força novo LOADING→READY e recupera. |
| Contrato | Wrap PLAYLIST no mesmo item deve reiniciar a apresentação, não terminar; multi-item NEXT continua a ir a LOADING. |
| Correção | Soft-restart no `PlaybackController`: mesmo índice + PLAYING/PAUSED + slide de timer → manter **PLAYING**, `positionMs=0`, `generation++`. AV nativo (`usesNativeMediaEnded`) mantém LOADING. |
| Ficheiros | `src/player/playback/playback-controller.ts`; regressão em `scripts/test-runtime-playback-0{1,2,3}.ts`, `scripts/test-pilot-inc-20261017.ts` |
| Testes | pilot-inc 6/6; RP-01 36/36; RP-02 33/33; RP-03 48/48 (incl. PLAYLIST-044…048) |
| Evidência antes | Sessão piloto: Next → LOADING persistente; Stop→Play recupera |
| Evidência depois | Fixtures isoladas: Next 1×TEXT → `status=PLAYING`, `positionMs=0`; multi-item NEXT → LOADING; VIDEO natural wrap → LOADING |
| Runtime Preview | **NOT TESTED** (Preview `nf21vdv55` / `dpl_5WdTEeG9…` **não** redeployado — autorização pendente) |
| Estado final | **corrigido em código local (WIP)**; validação runtime Preview pendente de deploy autorizado |

#### Follow-up 2026-10-17 (validação Preview isolado `qorj3412l`)

| Campo | Valor |
|---|---|
| Candidato | `dpl_38bmVUuNaDpmztfzPTE9dGo8XSrx` · `vitrine360-qorj3412l-…` (READY, sem alias) |
| Preview antigo | `dpl_5WdTEeG9…` / `nf21vdv55` permanece READY — **não** alterado |
| Antes (piloto) | Next → LOADING + “A carregar…” até Stop→Play |
| Depois (runtime) | Next → `PLAYING`, generation++, timer `00:00`, sem “A carregar” (`softRestartOk=true`) |
| Testes locais | pilot-inc 6/6; RP-01/02/03 PASS; MT/OAuth/typecheck/build PASS |
| Estado final | **resolvido e validado no Preview isolado** (código WIP + candidato novo) |

### INC-20261017-002

| Campo | Valor |
|---|---|
| Data / hora | 2026-10-17 (sessão onda 1) |
| Ambiente | Preview `nf21vdv55` |
| Navegador | Chromium |
| Dispositivo | PC |
| Passos para reproduzir | 1. Reproduzir item TEXT com controlos chrome. 2. Observar área de canvas/display. |
| Esperado | Canvas alinhado com item actual (TEXT) |
| Observado | Chrome mostra TEXT · 1 of 1 em reprodução; canvas pode ainda apresentar mensagem tipo “Associe conteúdo” |
| Gravidade | baixa |
| Impacto | Cosmético / inconsistência visual; controlos e timer funcionaram |
| Evidência | Snapshot player na sessão; `PILOT-RUN-REPORT.md` R-03 |
| Estado | aberto (baixa; aceite na onda com restrição) |
| Próxima ação | Rever binding display-engine vs chrome em onda de polish |
| Responsável | Equipa player |

Notas livres: Não bloqueou S-01/S-04.

#### Follow-up 2026-10-17 (investigação + correção dirigida — sem redeploy)

| Campo | Valor |
|---|---|
| Causa demonstrada | **Não** é divergência de estado entre canvas e chrome. O chrome usa `currentContentType` + `itemTitle` (`items[index].title`). O canvas TEXT renderiza `payload.body`. O texto “Associe conteúdo para iniciar a apresentação.” é o **body** do conteúdo TEXT por omissão criado em `getOrCreateDefaultPlaylistId` (`src/services/devices.ts`). Durante INC-001 (LOADING stuck) o canvas ainda mostrava esse body — reforçava a impressão de “ecrã vazio”. |
| Correção | (1) Identidade do slide TEXT: `data-media-kind="text"`, `data-content-title/body/id`, eyebrow `VITRINE360 · TEXTO`. (2) Novo copy por omissão para playlists **futuras** (sem mutar DB Preview existente). |
| Ficheiros | `src/player/playback/playback-renderer-adapter.tsx`; `src/services/devices.ts` |
| Testes | INC002-01…03 + PLAYLIST-048 PASS |
| Evidência antes | Canvas body “Associe conteúdo…” + chrome `TEXT · 1 of 1` |
| Evidência depois | Contrato de marcadores + copy novo no código; conteúdo já persistido no Preview **mantém** o body antigo até edição manual/autorizada |
| Runtime Preview | **NOT TESTED** (sem redeploy; DB Preview não alterada) |
| Estado final | **causa esclarecida**; polish de UX em WIP; body legado no Preview permanece até conteúdo ser editado |

#### Follow-up 2026-10-17 (validação Preview isolado `qorj3412l`)

| Campo | Valor |
|---|---|
| Candidato | `dpl_38bmVUuNaDpmztfzPTE9dGo8XSrx` · `vitrine360-qorj3412l-…` |
| Observado | Eyebrow `VITRINE360 · TEXTO` + title `Vitrine360 pronta` + chrome `TEXT · 1 of 1` + `data-media-kind=text` — identidade coerente |
| Body | Continua “Associe conteúdo…” (payload DB legado; mutação de conteúdo **não** autorizada) |
| Estado final | **identidade validada**; copy legado permanece no asset TEXT existente; novo copy só para conteúdos futuros |

### INC-20261017-003

| Campo | Valor |
|---|---|
| Data / hora | 2026-10-17 ~20:15 +0200 |
| Ambiente | Tentativa no candidato `qorj3412l` / `dpl_38bmVUu…` (sem redeploy) |
| Passos | 1. Inventariar fixture isolada TEXT→VIDEO(coldplay)→IMAGE. 2. Tentar credenciais Preview DB/admin. |
| Esperado | Playlist de teste isolada + runtime multi-tipo no candidato |
| Observado | Token Preview DB expirado (401); `env pull`/`env run` devolvem secrets sensíveis com **len=0**; staging admin não usado (fora de âmbito); zero mutações |
| Gravidade | média (bloqueia evidência de onda, não é regressão de código) |
| Impacto | Cenários multi-tipo e coldplay-as-playlist-item permanecem BLOCKED |
| Evidência | `PILOT-RUN-REPORT.md` §11; script `data/staging-pilot/mixed-playlist-preflight.mjs` |
| Estado | **resolvido** (follow-up abaixo) — bloqueio inicial por secrets Preview len=0 |
| Próxima ação | Nenhuma operacional; decisão piloto permanece APROVADO COM RESTRIÇÕES (sem promote) |
| Responsável | Ops Preview |

Notas livres: Não é falha do soft-restart INC-001 (já validado). Não usar Playlist Padrão nem dados de cliente como substituto.

#### Follow-up 2026-10-17 (desbloqueio via admin TV — mesma Preview DB)

| Campo | Valor |
|---|---|
| Via | Admin APIs em `vitrine360-tv.vercel.app` (allowlisted; **não** staging; **não** PSI/Production) |
| Fixture | `TEST-MIXED-INC003-…` TEXT→VIDEO(coldplay `1efa3e28…`)→IMAGE(`85fc22dd…`) no device lab |
| Runtime | Candidato `qorj3412l`: TEXT PASS; coldplay VIDEO 1092×614 playing PASS; IMAGE PASS; Pause/Play PASS; sem LOADING stuck |
| Restauro | Device → Playlist Padrão; playlist+conteúdos TEST eliminados; assets históricos intactos; Padrão version 7 |
| Estado final | **resolvido** — validação integrada concluída; INC-003 fechado operacionalmente |

#### Follow-up 2026-10-17 (recuperação erro de media E-01…E-06)

| Campo | Valor |
|---|---|
| Âmbito | Candidato `qorj3412l` — fixture `TEST-ERRREC-E06-…` via admin TV; sem mutar `coldplay` / Padrão |
| Resultado | E-01…E-06 **PASS** (ver `PILOT-RUN-REPORT.md` §13) |
| Incidentes novos | **nenhum** |
| Restauro | Device → Padrão manifest 13; recursos TEST removidos; assets históricos intactos |

<!-- Acrescentar novas secções ### INC-… abaixo desta linha. -->
---

## Referências pré-piloto (não são incidentes da onda 1)

Estas notas documentam contexto já auditado; **não** contam como incidentes abertos da sessão até serem reencontrados em runtime:

| Ref | Tema | Onde |
|---|---|---|
| CTX-02B-S | Scope-guard PRO02B-S FAIL por WIP (7 paths) | `PLAYER-PRO-02B-SCOPE-AUDIT.md` |
| CTX-LAB | `/player/lab` desactivado no Preview | `KNOWN-LIMITATIONS.md` L-07 |
| CTX-TCL | TV TCL sem validação física | `KNOWN-LIMITATIONS.md` L-01 |

Se durante a sessão algum CTX se manifestar como falha operacional da onda, abrir um **INC-…** formal.

**Sessão onda 1:** CTX-02B-S e CTX-LAB confirmados como contexto (WIP 82; lab não usado). Nenhum CTX elevado a incidente crítico.
