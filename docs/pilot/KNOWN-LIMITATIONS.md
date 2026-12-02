# Vitrine360 — Limitações conhecidas (piloto)

**Data:** 2026-10-17  
**HEAD:** `9d4ee96`  
**Âmbito:** limitações com evidência ou bloqueio material; sem datas inventadas nem severidade sem fundamento.

Prioridade relativa (ordem de impacto no piloto controlado):

- **P0** — pode invalidar o piloto se o cenário for obrigatório  
- **P1** — aceitável com mitigação explícita  
- **P2** — melhoria / cobertura futura  

---

## Limitações

### L-01 — TV TCL física não validada

| Campo | Valor |
|---|---|
| Impacto | Reprodução, controlos nativos Chromium TV, áudio e Range na TV real não estão provados |
| Evidência | Critério adiado; NOT TESTED em checklist E-08 |
| Prioridade | **P0** se o piloto exigir ecrã TCL; **P1** se o piloto for só PC/navegador Edge |
| Condição de resolução | Sessão física autorizada no dispositivo + playlist de teste isolada; registo PASS/FAIL com captura |

### L-02 — Vídeo 4K e bitrate elevado sem validação

| Campo | Valor |
|---|---|
| Impacto | Desconhecido em PC e TV; risco de MEDIA_ERR / stutter |
| Evidência | Sem fixture 4K; E: ~0.09 GB livres (BLOCKED geração local) |
| Prioridade | **P1** (piloto típico 1080p) |
| Condição de resolução | Fixture 4K em `D:\Vitrine360-Lab\` + probe browser e, se aplicável, TV |

### L-03 — HEVC sem validação suficiente

| Campo | Valor |
|---|---|
| Impacto | Assets HEVC podem falhar onde só H.264 é suportado |
| Evidência | PC probe: `canPlayType('…hvc1')` vazio; allowlist app é sobretudo MP4 container, não garante codec |
| Prioridade | **P1** |
| Condição de resolução | Amostra HEVC + teste decode no alvo (PC e/ou TV); política de ingestão H.264 se HEVC for rejeitado |

### L-04 — Imagens binárias de grandes dimensões sem stress

| Campo | Valor |
|---|---|
| Impacto | Memória / tempo de decode / enquadramento em ecrãs grandes |
| Evidência | Probe usou 1×1 PNG/JPEG/WebP/GIF + SVG; MEDIA-053 fitMode é unitário |
| Prioridade | **P2** |
| Condição de resolução | Fixtures multi‑MP em D: + medição tempo/memória no player |

### L-05 — Paint visual live de templates QR / EVENT / NEWS

| Campo | Valor |
|---|---|
| Impacto | Layout/legibilidade em ecrã real não comprovados |
| Evidência | `test:content-templates-01` PASS (registry/contratos); UI live NOT TESTED |
| Prioridade | **P1** |
| Condição de resolução | Playlist isolada com um item de cada template + screenshot PC (e TV se no âmbito) |

### L-06 — H.264 1080p60 (Level 4.2) sem prova de play no browser

| Campo | Valor |
|---|---|
| Impacto | Fluidez 60 fps / level 4.2 em TV de entrada pode falhar (histórico DIAG-05 Hisense) |
| Evidência | C2 ffprobe OK; play browser NOT TESTED; C1 1080p30 PASS no PC |
| Prioridade | **P1** |
| Condição de resolução | Incluir C2 no probe PC; teste físico TV com C1 vs C2 |

### L-07 — `/player/lab` desactivado no deployment

| Campo | Valor |
|---|---|
| Impacto | Não há lab remoto para demos de comando no Preview |
| Evidência | Preview: “Playback lab is disabled in production.” |
| Prioridade | **P2** (lab é ferramenta de desenvolvimento) |
| Condição de resolução | Usar lab só em `next dev`; ou flag explícita autorizada (fora desta fase) |

### L-08 — Scope-guard `player-pro-02b` a vermelho

| Campo | Valor |
|---|---|
| Impacto | Gate CI/árvore limpa falha; **não** invalida por si os casos funcionais A–W |
| Evidência | `docs/pilot/PLAYER-PRO-02B-SCOPE-AUDIT.md` — 7 ficheiros WIP (Drive/PoP/player) |
| Prioridade | **P1** para merge limpo; **P2** para piloto funcional se A–W forem aceites |
| Condição de resolução | Working tree limpa nesses paths **ou** decisão explícita de aceitar WIP até commit do pacote Drive/player |

### L-09 — Disco E: quase cheio

| Campo | Valor |
|---|---|
| Impacto | Builds/turbopack/fixtures grandes no repo arriscados |
| Evidência | Free ~0.09 GB em E:; lab e temporários em D: (~22 GB livres na altura da validação) |
| Prioridade | **P1** operacional |
| Condição de resolução | Libertar espaço em E: ou continuar artefactos só em D: |

### L-10 — Cobertura Drive live limitada a um asset piloto

| Campo | Valor |
|---|---|
| Impacto | Outros tenants/codecs Drive menos provados em runtime |
| Evidência | coldplay PASS no Preview; restantes casos Drive sobretudo mocks (`test:drive-mt-2-2`) |
| Prioridade | **P1** |
| Condição de resolução | Segundo asset de teste isolado (não produção) no Preview |

---

## Critérios de decisão do piloto (proposta)

### APTO

Requisitos críticos comprovados **e** sem bloqueios P0 no cenário escolhido. Exige, no mínimo: isolamento/auth media, entrega correta, reprodução dos tipos previstos no cenário, e (se o cenário incluir TV) validação física TCL.

### APTO COM LIMITAÇÕES

Funcionalidades essenciais demonstradas; limitações **listadas e aceites** com mitigação (ex.: só H.264 1080p30, só Chromium PC, TCL noutro marco; aceitar PRO02B-S vermelho enquanto WIP Drive não for integrado).

### NÃO APTO

Falha crítica de isolamento, perda/corrupção de dados, ou comportamento essencial do cenário **sem** evidência / com FAIL funcional.

---

## Recomendação (não é autorização oficial)

Com base na checklist e limitações acima, para um **piloto controlado em Chromium PC / Preview**, com conteúdos H.264 (preferência 1080p30 / AAC quando necessário), **sem** exigir TCL nem 4K/HEVC nesta onda:

### → **APTO COM LIMITAÇÕES**

**Fundamento:**

- Essenciais demonstrados: isolation media, Range, resolve Drive≠R2, player types/controls, PC H.264/imagens, coldplay no Preview.
- Limitações explícitas a aceitar: L-01 (TCL), L-02/L-03 (4K/HEVC), L-05 (paint templates), L-06 (1080p60), L-08 (scope 02B WIP), L-09 (disco).

**Não declarar o piloto oficialmente autorizado** — falta aprovação humana e definição do cenário (PC-only vs TCL).

Se o cenário mínimo **obrigar** TCL nesta onda → classificação desce para **NÃO APTO** até L-01 ser resolvido (não por falha conhecida, mas por **ausência de prova** do requisito crítico).
