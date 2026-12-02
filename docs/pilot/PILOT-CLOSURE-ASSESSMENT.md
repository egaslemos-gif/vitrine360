# Vitrine360 — Avaliação formal de encerramento do piloto PC/Chromium/Preview

**Documento:** avaliação documental de fecho (sem novos testes)  
**Data da avaliação:** 2026-10-17  
**Método:** consolidação de evidências já registadas nos documentos de piloto; **sem** execução de testes, **sem** alteração de código, dados, env, aliases, deployments, commit ou push.

> Esta avaliação **não** autoriza lançamento geral, promoção de aliases nem expansão automática para TCL / 4K / HEVC / Production.

---

## 1. Resumo executivo

No âmbito **delimitado** PC + Chromium + Preview + H.264 até 1080p30 (conteúdos/codecs testados), os critérios **obrigatórios da onda controlada** dispõem de evidência runtime documentada no candidato `qorj3412l` / `dpl_38bmVUu…`, incluindo:

- isolamento amostral e entrega Drive (Range 206);
- vídeo como item real de playlist (S-03);
- sequência TEXT → VIDEO → IMAGE (S-05);
- controlos (S-04 e S-06* da fixture);
- regressão E-01…E-06 com restauro (E-06).

As limitações L-01…L-10 permanecem **aceites** como exclusões ou riscos residuais; **não** foram resolvidas nesta onda.

| Dimensão | Decisão formal |
|---|---|
| **A.** Conclusão do piloto controlado PC/Chromium/Preview | **CONCLUÍDO NO ÂMBITO AVALIADO** |
| **B.** Continuidade operacional no mesmo âmbito | **CONTINUAR COM RESTRIÇÕES** |
| **C.** Expansão (TCL / outros formatos) | **NÃO CONCLUÍDO — TESTES PENDENTES** |
| **D.** Lançamento geral | **NÃO CONCLUÍDO — TESTES PENDENTES** |

---

## 2. Âmbito avaliado e exclusões

### Incluído

| Dimensão | Âmbito |
|---|---|
| Cliente | PC desktop |
| Navegador | Chromium |
| Ambiente | Vercel Preview (candidato abaixo) |
| Vídeo | H.264 ≤ 1080p30 (condições testadas) |
| Tipos | TEXT, VIDEO, IMAGE (e controlos associados) |
| Storage | Google Drive por asset + Range HTTP (amostra) |

### Explicitamente excluído desta conclusão

| Exclusão | Base documental |
|---|---|
| TV TCL e dispositivos físicos | L-01; acceptance E-08 NOT TESTED |
| 4K / bitrate elevado | L-02; E-05 BLOCKED |
| HEVC | L-03; E-06 NOT TESTED |
| H.264 1080p60 play browser | L-06; E-04 NOT TESTED |
| Stress imagens multi‑MP | L-04 |
| Paint live QR / EVENT / NEWS | L-05; B-07 NOT TESTED |
| `/player/lab` no Preview | L-07; C-12 BLOCKED |
| Production / aliases / promote | Política de preservação; D sem evidência de prontidão |

---

## 3. Identificação do candidato e versões verificadas

| Campo | Valor | Confirmação nesta avaliação |
|---|---|---|
| Deployment | `dpl_38bmVUuNaDpmztfzPTE9dGo8XSrx` | Documentado em `PILOT-OPERATIONAL-SESSION.md`, readiness, run report §§10–13 |
| URL | `https://vitrine360-qorj3412l-egaslemos-5751s-projects.vercel.app` | Idem |
| HEAD Git (agora) | `9d4ee96` (`9d4ee96e64d7e1d0859269f2ad9398132b21dde0`) | **Verificado** via `git rev-parse` nesta tarefa |
| WIP (agora) | **87** linhas `git status --short` | **Verificado** nesta tarefa |
| Branch | `main...origin/main [ahead 1]` | **Verificado** |
| Decisão de prontidão prévia | `APTO COM RESTRIÇÕES` | Documentada em `FINAL-PILOT-READINESS-REVIEW.md` |
| Preview anterior preservado | `dpl_5WdTEe…` / `nf21vdv55` | Declarado nos relatórios; **não** re-inspeccionado nesta tarefa documental |

**Nota:** `PILOT-ACCEPTANCE.md` / `PILOT-EVIDENCE-MATRIX.md` ainda citam sobretudo `nf21vdv55` em várias linhas EV-*; a evidência operacional mais recente de multi-tipo / E-* está em `PILOT-OPERATIONAL-SESSION.md` §§12–13 e `PILOT-RUN-REPORT.md` §§12–13.

---

## 4. Fontes de evidência

| Fonte | Uso |
|---|---|
| `FINAL-PILOT-READINESS-REVIEW.md` | Prontidão APTO COM RESTRIÇÕES; matriz crítica |
| `PILOT-ACCEPTANCE.md` | Checklist A–E (estados mistos de data) |
| `PILOT-EVIDENCE-MATRIX.md` | EV-* locais / pré-sessão |
| `KNOWN-LIMITATIONS.md` | L-01…L-10 |
| `PILOT-RUNBOOK.md` | S-01…S-10; âmbito onda 1 |
| `PILOT-INCIDENT-LOG.md` | INC-001/002/003 (resolvidos / baixa) |
| `PILOT-RUN-REPORT.md` | Sessão + §§10–13 |
| `PILOT-OPERATIONAL-SESSION.md` | Fases 1–3 (S-03/S-05/S-06*/E-01…E-06) |
| `PLAYER-PRO-02B-SCOPE-AUDIT.md` | A–W PASS; PRO02B-S FAIL WIP |
| `git status` nesta tarefa | HEAD/WIP actuais |

Legenda de tipos de facto usada abaixo:

- **Verificado agora** — confirmado nesta tarefa (só Git/docs).  
- **Documentado (runtime)** — resultado de sessão operacional registada.  
- **Documentado (unitário/mock)** — suites locais; não prova sozinho o Preview.  
- **Histórico / desactualizado parcial** — documento antigo pode não reflectir §§12–13.  
- **Recomendação** — juízo desta avaliação.

---

## 5. Matriz de aceitação final

Significado dos estados nesta matriz:

| Estado | Significado |
|---|---|
| **PASS** | Evidência suficiente no âmbito; sem limitação material remanescente para esse requisito |
| **PASS COM LIMITAÇÕES** | Evidência suficiente para o âmbito, com restrição explícita aceite |
| **NOT RUN** | Não executado (fora de autorização ou fora de âmbito) |
| **BLOCKED** | Impedido por fixture/ambiente/política |
| **NÃO CONFIRMADO** | Declarado noutro documento sem reconfirmação nesta tarefa |

| Requisito ou cenário | Evidência disponível | Estado | Limitação remanescente | Consequência para a decisão |
|---|---|---|---|---|
| 1. Autenticação e isolamento | Media sem auth → 401 (ops §5 S-07; acceptance A-01); health Preview≠Production (ops P2); OAuth B unitário; cross-tenant sobretudo mock (A-02) | **PASS COM LIMITAÇÕES** | A-06 RBAC profundo NOT TESTED; cross-tenant live com dados reais não feito | Não bloqueia fecho PC; não autoriza Production |
| 2. Google Drive + HTTP Range | coldplay 206 `video/mp4` + ftyp (ops S-08; run report); REGRESS-01 Drive≠R2 (unit/mock) | **PASS COM LIMITAÇÕES** | L-10 / D-06: amostra ~1 asset live | Aceite no âmbito; expansão Drive exige mais assets |
| 3. Vídeo como item de playlist | Ops §12 S-03: VIDEO coldplay 1092×614, motion 0.22→1.74 s | **PASS** | — | Fecha gap da sessão inicial (só API) |
| 4. TEXT → VIDEO → IMAGE | Ops §12 S-05: sequência + wrap TEXT; sem LOADING stuck | **PASS** | — | Critério multi-tipo da onda satisfeito |
| 5. Controlos de reprodução | Ops S-04 TEXT; §12 S-06* Pause/Play VIDEO/still; §13 E-04 pós-erro | **PASS** | Distinguir S-06* (controlos fixture) ≠ runbook S-06 (artefacto inválido) | OK no âmbito |
| 6. Recuperação E-01…E-06 | Ops §13: 6/6 PASS (reexecução); PRIOR run report §13 | **PASS** | Classificação MediaError 4 para corpo 401 JSON (nota conhecida) | Critério de recovery satisfeito |
| 7. Ausência de LOADING permanente | Ops S-05/E-05; soft-restart INC-001 validado em Preview | **PASS** | — | OK |
| 8. Restauro e integridade | Ops §12.4 e §13 E-06: Padrão v7; coldplay intacto; TEST removidos; outro device OK | **PASS** | Fixtures usaram admin TV (mesma Preview DB) — documentado | OK |
| 9. Git e WIP | HEAD `9d4ee96`, WIP **87** **verificados agora**; sem commit/push/deploy reportados nas sessões | **PASS COM LIMITAÇÕES** | WIP sujo; PRO02B-S vermelho (L-08) | Não bloqueia fecho funcional PC; bloqueia “árvore limpa” / merge gate |
| 10. Testes físicos TCL | Acceptance E-08; L-01; EV-TCL | **NOT RUN** | Fora do âmbito PC | Bloqueia expansão TV; **não** o fecho PC |
| 11. 4K / HEVC / alto bitrate / 1080p60 | L-02/L-03/L-06; acceptance E-04/E-05/E-06 | **NOT RUN** / **BLOCKED** (4K) | Fora do âmbito | Bloqueia expansão de formatos |
| 12. QR / EVENT / NEWS visual + outros | B-07; L-05; C-12 lab BLOCKED | **NOT RUN** / **BLOCKED** | Fora / ferramenta | Não obrigatório na onda PC definida |
| 13. `player-pro-02b` | A–W PASS; PRO02B-S FAIL (7 paths WIP) — audit doc | **PASS COM LIMITAÇÕES** | Gate S vermelho por WIP | Aceite para piloto funcional; não para CI limpo |
| 14. Amostra Drive | L-10; D-06 NOT TESTED além de coldplay | **PASS COM LIMITAÇÕES** | Um asset piloto | Aceite; risco residual |
| 15. Runbook S-06 (artefacto inválido como ID) | Ops fase 1/2: NOT RUN sob esse ID; coberto por **E-01** na regressão §13 | **PASS COM LIMITAÇÕES** | ID runbook S-06 não reexecutado com esse rótulo; evidência equivalente em E-01 | Não reabre onda se E-01 aceite como cobertura |
| 15b. RBAC profundo / Production parity | A-06 NOT TESTED; D-07 N/A Preview | **NOT RUN** | Fora da estabilização | Não fecha lançamento geral |

---

## 6. Incidentes e limitações

### Incidentes (documentados)

| INC | Gravidade | Estado documental |
|---|---|---|
| INC-20261017-001 | média | **resolvido** + validado Preview `qorj3412l` |
| INC-20261017-002 | baixa | identidade validada; body TEXT legado cosmético |
| INC-20261017-003 | média | **resolvido** (fixture + runtime + restauro) |
| Críticos abertos | — | **0** (conforme incident log) |

### Limitações aceites no âmbito PC (L-*)

| ID | Tema | Aceite para fecho PC? |
|---|---|---|
| L-01 | TCL | Sim (fora) |
| L-02 / L-03 | 4K / HEVC | Sim (fora) |
| L-04 | Stress imagens | Sim (fora) |
| L-05 | Paint QR/EVENT/NEWS | Sim (fora) |
| L-06 | 1080p60 | Sim (fora) |
| L-07 | `/player/lab` | Sim (fora) |
| L-08 | PRO02B-S / WIP | Sim (residual) |
| L-09 | Disco E: | Sim (ops) |
| L-10 | Amostra Drive | Sim (residual) |

---

## 7. Decisão por dimensão

### A. Conclusão do piloto controlado PC/Chromium/Preview

```text
CONCLUÍDO NO ÂMBITO AVALIADO
```

**Fundamento:** Os critérios obrigatórios da onda 1 (runbook S-01…S-09 no sentido operacional PC) têm evidência **documentada (runtime)** no candidato autorizado, após fases 1–3 de `PILOT-OPERATIONAL-SESSION.md`. As limitações remanescentes são **exclusões aceites** ou riscos residuais (L-08, L-10, A-06), não falhas críticas abertas dentro do âmbito.

**Não significa:** aprovação global, Production, TCL, nem remoção das restrições L-*.

### B. Continuidade do piloto

```text
CONTINUAR COM RESTRIÇÕES
```

**Condições:** manter PC/Chromium/Preview; H.264 ≤ 1080p30; sem mutate dados reais; sem promote/aliases; interrupção se isolamento/restauro falhar ou houver dúvida de ambiente.

### C. Expansão para outros dispositivos ou cenários

```text
NÃO CONCLUÍDO — TESTES PENDENTES
```

Requer plano da secção 8 (TCL, formatos, templates, segundo asset Drive, etc.).

### D. Lançamento geral

```text
NÃO CONCLUÍDO — TESTES PENDENTES
```

Lacunas conhecidas: Production parity, RBAC profundo, TCL, codecs avançados, WIP/PRO02B-S, amostra Drive. **Esta tarefa não autoriza lançamento.**

---

## 8. Lacunas e plano de fecho priorizado

| # | Prioridade | Risco a reduzir | Teste / evidência necessária | Pré-condições | Critério de aceitação | Autorização separada? | Dependências |
|---|---|---|---|---|---|---|---|
| 1 | P0 (se TV for obrigatória) | Reprodução real em ecrã físico | Sessão TCL com playlist teste isolada | Device TCL + fixture + restauro | PASS play + controlos + Range na TV | **Sim** | Hardware TCL |
| 2 | P1 | Generalização Drive | 2.º asset Drive live (não Production) | Fixture isolada + restauro | 206/play em ≥2 assets | **Sim** | Tenant lab Drive |
| 3 | P1 | Merge / CI limpo | Working tree limpa nos paths PRO02B-S **ou** commit consciente do WIP | Autorização de commit/integração | PRO02B-S PASS ou decisão formal de isenção | **Sim** (commit) | Pacote Drive/PoP/player |
| 4 | P1 | Fluidez 60 fps | Play C2 1080p60 no Chromium (e TV se aplicável) | Fixture C2 em D: | playing sem MEDIA_ERR | **Sim** se mutar dados | Lab D: |
| 5 | P1 | Legibilidade templates | Paint live QR/EVENT/NEWS | Playlist teste + screenshots | Screenshot PASS por template | **Sim** | Fixture templates |
| 6 | P1 | Codec policy | HEVC sample decode no alvo | Amostra HEVC | canPlay/play ou rejeição controlada | **Sim** | Fixture HEVC |
| 7 | P1 | Capacidade 4K | Fixture 4K + play | Espaço disco / lab | PASS ou FAIL documentado | **Sim** | Storage lab |
| 8 | P2 | Stress imagens | Fixtures multi‑MP | Lab D: | tempo/memória aceites | **Sim** | Lab |
| 9 | P2 | RBAC profundo | Reexecução suites RBAC no Preview | Credenciais Preview seguras | Suite PASS | **Sim** | Secrets Preview |
| 10 | P2 | Lab remoto | Flag `/player/lab` (se desejado) | Autorização de config | Lab útil em Preview | **Sim** (env/código) | Fora do fecho PC |

**Não** se recomenda repetir S-03/S-05/E-01…E-06 sem motivo concreto (regressão de código, novo deployment, ou mudança de ambiente).

---

## 9. Recomendação operacional

1. **Declarar a onda controlada PC/Chromium/Preview como concluída no âmbito avaliado**, com restrições L-01…L-10 explicitamente mantidas.  
2. **Permitir continuidade operacional** nesse âmbito (Preview, conteúdos H.264 ≤ 1080p30, devices de laboratório), sem promote.  
3. **Não** expandir para TCL/4K/HEVC/1080p60/templates live sem autorização e evidência da secção 8.  
4. **Não** lançar geral enquanto D permanecer “testes pendentes”.  
5. Tratar WIP/PRO02B-S como dívida de engenharia (P1 merge), não como reabertura automática do piloto PC.

---

## 10. Histórico de decisões e data

| Data | Documento / marco | Decisão |
|---|---|---|
| 2026-10-17 | `KNOWN-LIMITATIONS.md` | APTO COM LIMITAÇÕES (PC) |
| 2026-10-17 | `PILOT-RUN-REPORT.md` §7 | APROVADO COM RESTRIÇÕES |
| 2026-10-17 | `FINAL-PILOT-READINESS-REVIEW.md` | APTO COM RESTRIÇÕES |
| 2026-10-17 | `PILOT-OPERATIONAL-SESSION.md` fases 1–3 | S-03/S-05/S-06*/E-01…E-06 PASS + restauro |
| **2026-10-17** | **Este documento** | **A CONCLUÍDO NO ÂMBITO**; **B CONTINUAR COM RESTRIÇÕES**; **C/D NÃO CONCLUÍDO — TESTES PENDENTES** |

---

## 11. Verificação Git desta tarefa

| Momento | HEAD | WIP | Notas |
|---|---|---|---|
| Antes | `9d4ee96` | 87 | Confirmado |
| Depois | (mesmo esperado) | 87 + este ficheiro sob `docs/pilot/` | Só documental; sem commit/push/deploy |

**Alterações operacionais:** nenhuma (código, dados, env, aliases, Production).  
**Artefacto criado:** `docs/pilot/PILOT-CLOSURE-ASSESSMENT.md`.
