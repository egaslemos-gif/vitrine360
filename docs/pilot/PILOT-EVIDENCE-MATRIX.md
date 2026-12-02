# Vitrine360 — Matriz de evidências do piloto

**Data:** 2026-10-17  
**HEAD:** `9d4ee96`  
**Nota:** Evidência local ≠ prova automática em Production. Candidato Preview citado quando a prova foi remota.

Legenda de estado: `PASS` · `FAIL` · `NOT TESTED` · `BLOCKED` · `INCONCLUSIVE`

---

## Como ler

Cada linha é um teste ou prova rastreável. “Evidência” aponta para suite, ficheiro lab ou deployment — sem copiar dumps grandes.

Artefactos lab PC: `D:\Vitrine360-Lab\MULTI-MEDIA-VALIDATION-2026-10-17\`  
Relatórios codec prévios: `D:\Vitrine360-Lab\PLAYER-DIAG-0{3,4,5}\`  
Auditoria 02B: `docs/pilot/PLAYER-PRO-02B-SCOPE-AUDIT.md`

---

## Matriz

| ID | Objetivo | Ambiente / candidato | Pré-condições | Procedimento | Esperado | Observado | Evidência | Estado | Limitações |
|---|---|---|---|---|---|---|---|---|---|
| EV-RP05 | Tipos media + controlos + muted-first | Local WIP | `npm run test:runtime-playback-05` | Suite MEDIA-001…054 | 61 PASS | 61/61 | script + consola 2026-10-17 | PASS | Unitário; sem decode real de ficheiros |
| EV-RP04 | Controlos UI / a11y / layout | Local WIP | `test:runtime-playback-04` | CONTROL-* | 41 PASS | 41/41 | consola | PASS | — |
| EV-RP01 | Controller core + erros | Local WIP | `test:runtime-playback-01` | 36 casos | PASS | 36/36 | consola | PASS | — |
| EV-RP02 | DisplayEngine / SYNC soft | Local WIP | `test:runtime-playback-02` | 33 casos | PASS | 33/33 | consola | PASS | — |
| EV-RP03 | Playlist / generation / timers | Local WIP | `test:runtime-playback-03` | 43 casos | PASS | 43/43 | consola | PASS | — |
| EV-RP06 | Observabilidade / segurança UI | Local WIP | `test:runtime-playback-06` | 51 casos | PASS | 51/51 | consola | PASS | — |
| EV-RP07 | Command lab / mapping | Local WIP | `test:runtime-playback-07` | 66 casos | PASS | 66/66 | consola | PASS | Lab desligado em Preview |
| EV-RP09 | Command inbox / poll | Local WIP | `test:runtime-playback-09` | 112 casos | PASS | 112/112 | consola; actualizou `docs/evidence/runtime-playback-09/TEST-REPORT.md` | PASS | Side-effect: +1 ficheiro M no WIP |
| EV-PRO02 | Player pro muted/error/repeat | Local WIP | `test:player-pro-02` | 15 casos | PASS | 15/15 | consola | PASS | — |
| EV-PRO02A | EXPERIENCE UI disable PAUSE/STOP | Local WIP | `test:player-pro-02a` | 6 casos | PASS | 6/6 | consola | PASS | — |
| EV-PRO02B-FN | EXPERIENCE remote PAUSE/STOP | Local WIP | `test:player-pro-02b` A–W | REJECTED/NOT_SUPPORTED; media APPLIED | A–W PASS na mesma run | consola AssertionError só em S | PASS (funcional) | Scope S separado |
| EV-PRO02B-S | Árvore limpa em paths protegidos | Local WIP dirty | PRO02B-S regex vs porcelain | `touched=[]` | 7 paths dirty | audit doc | FAIL | Esperável com WIP Drive/PoP/player |
| EV-REL | Range proxy + tv.js contracts | Local WIP | `test:player-reliability` | 14 casos | PASS | 14/14 | consola | PASS | — |
| EV-GIF | GIF = IMAGE+mime | Local test DB | `test:gif-3c` | upload/create/reject | PASS | PASS | consola | PASS | DB de teste, não Preview |
| EV-TPL | Registry templates + CLOCK | Local WIP | `test:content-templates-01` | registry + source contracts | PASS | PASS | consola | PASS | Sem screenshot UI |
| EV-MIME | Inferência MIME por extensão | Local WIP | `tsx --test src/domain/media-mime.test.ts` | 3 testes | PASS | 3/3 | consola | PASS | — |
| EV-MT22 | Drive MT isolate/Range/no R2 steal | Local mocks | `test:drive-mt-2-2` | 25 casos | PASS | 25/25 | consola | PASS | HTTP Google mockado |
| EV-MT | Crypto/OAuth Drive unit | Local | `test:drive-mt` | 15 casos | PASS (fase anterior) | 15/15 | sessão Preview Drive | PASS | Não reexecutado nesta fase de docs |
| EV-OAUTH | Allowlist OAuth | Local | `oauth-app-origin.test.ts` | 22 casos | PASS (fase anterior) | 22/22 | sessão anterior | PASS | Não reexecutado nesta fase |
| EV-SEC | Security audit script | Local | `test:security` | suite | PASS (fase anterior) | OK | sessão anterior | PASS | Não reexecutado nesta fase |
| EV-BR-IMG | Imagens PNG/JPEG/WebP/GIF/SVG | PC Chromium + lab D: | Servir probe.html; carregar fixtures | naturalWidth>0 | 6/6 PASS | `__PROBE_RESULTS__` | PASS | Fixtures minúsculas + SVG; não stress MP |
| EV-BR-VID | H.264 PC decode/play | PC Chromium + lab D: | probe videos C1/AAC/small + fake | play muted; fake→MediaError 4 | 4/4 PASS | mesmo probe | PASS | Não é TV; C2 60fps não no browser |
| EV-FFPROBE | Codecs lab H.264 levels | D: PLAYER-DIAG | Ler JSON ffprobe existentes | metadados | C1 L4.0 1080p30; C2 L4.2 1080p60; AAC 540p | JSON lab | PASS (metadados) | Não implica play TV |
| EV-COLDPLAY | Entrega MP4 Drive no Preview | Preview `nf21vdv55` | Bearer device Egas; Range | 206 video/mp4 ftyp | 206 + ftyp + 401 sem auth | sessão ops Preview | PASS | Um asset; TCL não validada |
| EV-HEALTH | Health Preview DB/R2 | Preview `nf21vdv55` | GET `/api/health` | preview host + preview bucket | OK | JSON health | PASS | — |
| EV-FLAG | TENANT_DRIVE_ENABLED Preview | Vercel Preview env | env pull confirm | literal `true` | true | ops session | PASS | Só Preview |
| EV-LAB-REMOTE | Player lab no Preview | Preview deploy | abrir `/player/lab` | lab útil | “disabled in production” | CDP body text | BLOCKED | Dev-only |
| EV-TCL | Reprodução física TCL | TV + alias | sessão física | play coldplay/playlist | — | não executado | NOT TESTED | Adiado de propósito |
| EV-4K | Vídeo 4K | — | — | — | — | sem fixture; disco E: cheio | BLOCKED | — |
| EV-HEVC | HEVC decode | PC probe | canPlayType hvc1 | probably/maybe | string vazia | probe JSON | NOT TESTED | TV pode diferir |
| EV-C2-PLAY | Play 1080p60 L4.2 no browser | PC | carregar C2 no probe | playing | não corrido | só ffprobe | NOT TESTED | Opcional |

---

## Referências cruzadas (não duplicar)

| Tema | Onde está a evidência detalhada |
|---|---|
| Runtime playback reports | `docs/evidence/runtime-playback-0*/TEST-REPORT.md` |
| Drive multi-tenant | `docs/DRIVE-MULTI-TENANT-*.md`, `scripts/test-drive-mt*.ts` |
| Diagnóstico MEDIA_ERR_4 / codecs | `docs/PLAYER-DIAG-01-MEDIA-ERR-4.md`, `D:\Vitrine360-Lab\PLAYER-DIAG-*` |
| Coldplay / Preview ops | sessão 2026-10-17 (candidato `dpl_5WdTEeG9da9LUvkCsihVzkMxd8QZ`) |
| Multimédia PC | `D:\Vitrine360-Lab\MULTI-MEDIA-VALIDATION-2026-10-17\EVIDENCE-REPORT.json` |

---

## Actualização desta matriz

Actualizar linhas quando houver nova prova (TCL, C2 browser, stress imagens). Não marcar PASS por inferência a partir de outro ambiente.
