# Vitrine360 — Checklist de aceitação do piloto

**Versão do documento:** 2026-10-17  
**HEAD de referência:** `9d4ee96`  
**Candidato Preview isolado (referência remota):** `dpl_5WdTEeG9da9LUvkCsihVzkMxd8QZ` / `vitrine360-nf21vdv55-egaslemos-5751s-projects.vercel.app`  
**Ambiente local:** WIP preservado (81 ficheiros no início desta fase)  
**Estados:** `PASS` · `FAIL` · `NOT TESTED` · `BLOCKED` · `INCONCLUSIVE`

Só se marca `PASS` com evidência citada. Testes locais **não** provam automaticamente o mesmo comportamento em Production.

---

## A. Acesso e isolamento

| ID | Critério | Estado | Evidência |
|---|---|---|---|
| A-01 | Pedidos de media de device sem Bearer → 401 | PASS | `test:drive-mt-2-2` ROUTE-06; probe coldplay sem auth no Preview |
| A-02 | Isolamento cross-tenant em device media | PASS | `test:drive-mt-2-2` ROUTE-02 (mock); smoke multi-tenant prior |
| A-03 | OAuth Strategy B: Preview host não inicia login Google | PASS | `oauth-app-origin.test.ts` (22/22); allowlist sem `*.vercel.app` |
| A-04 | Autenticação admin / sessão | PASS (parcial) | Login `preview-admin` no candidato Preview (200); switch para Egas 403 (membership) |
| A-05 | Isolamento Production vs Preview (DB/R2) | PASS | `/api/health` candidato → `vitrine360-preview-elemos…` + bucket `vitrine360-preview` |
| A-06 | Autorização RBAC completa no piloto | NOT TESTED | Suites RBAC existem; não reexecutadas nesta fase de estabilização |

---

## B. Conteúdos e playlists

| ID | Critério | Estado | Evidência |
|---|---|---|---|
| B-01 | Criar/consultar conteúdos de teste isolados | PASS | `test:gif-3c`, `test:media-3a` (DB de teste local); sem mutação de conteúdos reais nesta fase |
| B-02 | Associar media a tipos compatíveis | PASS | `assertMediaCompatibleWithType` / gif-3c GIF-003/004 |
| B-03 | Ordem e transição entre itens | PASS | RP-03 playlist/generation; RP-05 timers |
| B-04 | Falha num item não bloqueia a playlist | PASS | RP-01 VIDEO error fallback; player-reliability REL-011; MEDIA-010/019 |
| B-05 | Conteúdos reais (ex. coldplay) não modificados pelos testes | PASS | Política observada: sem re-upload/migração do asset `1efa3e28…`; lab em `D:\Vitrine360-Lab\` |
| B-06 | Templates TEXT/NOTICE/EVENT/QR/CLOCK no registry | PASS | `test:content-templates-01` |
| B-07 | Paint visual live de QR/EVENT/NEWS no player | NOT TESTED | Ver `KNOWN-LIMITATIONS.md` |

---

## C. Reprodução e controlos

| ID | Critério | Estado | Evidência |
|---|---|---|---|
| C-01 | VIDEO play/pause/seek/volume/mute | PASS | RP-05 MEDIA-001…010; PRO-02 |
| C-02 | AUDIO play/pause/seek/volume | PASS | RP-05 MEDIA-011…019 |
| C-03 | IMAGE/GIF timer pause/resume | PASS | RP-05 MEDIA-020…029; gif-3c |
| C-04 | Controlos por tipo (sem seek/áudio em still/text) | PASS | MEDIA-044; control-availability |
| C-05 | EXPERIENCE: sem pause/stop local nem remoto aplicado | PASS | PRO-02a; PRO-02b A–W (funcional) |
| C-06 | Muted-first / autoplay rejection | PASS | MEDIA-054-*; PRO-02 |
| C-07 | JPEG/PNG/WebP/GIF no Chromium PC | PASS | Probe `D:\…\MULTI-MEDIA-VALIDATION-2026-10-17` 10/10 |
| C-08 | H.264 1080p30 (sem áudio) no Chromium PC | PASS | Mesmo probe (variante C1) |
| C-09 | H.264+AAC 540p no Chromium PC | PASS | `hw-sample-reference` / cópia lab |
| C-10 | MP4 inválido → MediaError 4 | PASS | `unsupported-fake.mp4` no probe |
| C-11 | Estabilidade SYNC / remount | PASS (código WIP) | Diffs controller no WIP; coberto parcialmente por RP-02 soft SYNC |
| C-12 | `/player/lab` no deployment Preview | BLOCKED | Resposta: “Playback lab is disabled in production.” |
| C-13 | PRO-02B scope-guard limpo | FAIL | Ver `PLAYER-PRO-02B-SCOPE-AUDIT.md` (WIP; não regressão A–W) |

---

## D. Armazenamento

| ID | Critério | Estado | Evidência |
|---|---|---|---|
| D-01 | Provider por `asset.storageProvider` (Drive ≠ R2 global) | PASS | `test:drive-mt-2-2` REGRESS-01; resolveMediaStorageForAsset WIP |
| D-02 | HTTP Range 206 / 416 | PASS | drive-mt-2-2 ROUTE-01/03; REL-008; coldplay Preview 206 |
| D-03 | Content-Type `video/mp4` na entrega real | PASS | coldplay no candidato `nf21vdv55` (Range head/tail) |
| D-04 | Tenant Drive flag Preview | PASS | `TENANT_DRIVE_ENABLED=true` confirmado (Preview only) |
| D-05 | Indisponibilidade Drive → erro controlado (não fallback R2) | PASS | contrato WIP + testes REGRESS; runtime antigo mostrava R2 502 |
| D-06 | Entrega Drive live (não mock) além de coldplay | NOT TESTED | Um asset; mocks cobrem isolamento genérico |
| D-07 | Migrações PoP/Drive aplicadas em todos os envs | NOT TESTED / N/A piloto Preview | Tabela `tenant_storage_configs` já existia no Preview; não migrar nesta fase |

---

## E. Compatibilidade e desempenho

| ID | Critério | Estado | Evidência |
|---|---|---|---|
| E-01 | Chromium PC | PASS | Probe localhost + suites |
| E-02 | Imagens binárias muito grandes (stress) | NOT TESTED | Só 1×1 + SVG |
| E-03 | H.264 1080p | PASS (30 fps Level 4.0) | C1 no browser |
| E-04 | H.264 1080p60 Level 4.2 | NOT TESTED | C2: ffprobe only |
| E-05 | 4K | BLOCKED | Sem fixture; E: ~0.09 GB livres |
| E-06 | HEVC | NOT TESTED | `canPlayType` HEVC vazio no PC probe |
| E-07 | Templates QR/EVENT/NEWS visual | NOT TESTED | Registry PASS; UI live pendente |
| E-08 | TV TCL física | NOT TESTED | Explicitamente adiada |

---

## Resumo executivo da checklist

| Área | Críticos PASS | Bloqueios / gaps |
|---|---|---|
| A Acesso | Isolamento media + OAuth B + Preview DB | RBAC profundo NOT TESTED |
| B Conteúdos | Contratos + erro isolado | Paint templates live |
| C Player | Tipos + controlos + PC codecs H.264 | Lab remoto BLOCKED; 02B-S FAIL (WIP) |
| D Storage | Range + Drive resolve + coldplay | Cobertura multi-asset limitada |
| E Compat | PC Chromium H.264 1080p30 | TCL, 4K, HEVC, 1080p60 play |

**Ver também:** `PILOT-EVIDENCE-MATRIX.md`, `KNOWN-LIMITATIONS.md`, `PLAYER-PRO-02B-SCOPE-AUDIT.md`.
