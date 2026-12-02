# PLAYER-PRO-02B — Auditoria do scope-guard

**Data:** 2026-10-17  
**Repositório:** `E:/PROJECTOS IA/UNILICUNGO/PROJECTOS FCT2026/Vitrine360`  
**HEAD:** `9d4ee96`  
**WIP no início desta auditoria:** 81 ficheiros (`git status --porcelain`)  
**Método:** leitura do teste + reprodução do filtro contra `git status --porcelain` (sem editar o teste nem limpar WIP)

---

## 1. O que o teste verifica

Em `scripts/test-player-pro-02b.ts`, o caso **PRO02B-S** executa:

1. `git status --porcelain`
2. Extrai caminhos alterados
3. Filtra com regex de “ficheiros protegidos”:

```text
experience|sandbox|bridge|admission|runtime/|public/tv\.|
command-mapping|command-poller|command-authorize|
playback-controller|playback-state|prisma|drizzle|migrations|schema
```

4. Exclui apenas:
   - `docs/evidence/**`
   - `scripts/(test|live)-*`
5. Exige `touched === []`

Os casos **funcionais** PRO02B-A…W (dispatcher, controller, poller, ACK `NOT_SUPPORTED` para EXPERIENCE, PAUSE/STOP em VIDEO/AUDIO/IMAGE/TEXT/CLOCK) **passaram** na execução de 2026-10-17. A falha reportada foi **apenas** PRO02B-S.

---

## 2. Ficheiros que provocaram a falha

Reprodução read-only em 2026-10-17 (mesmo filtro do teste):

| Ficheiro | Estado Git | Token da regex | Diff vs HEAD (resumo) |
|---|---|---|---|
| `drizzle/meta/_journal.json` | `M` (tracked) | `drizzle` | +14 linhas (entradas de journal) |
| `drizzle/0010_proof_of_play_events.sql` | `??` (untracked) | `drizzle` | migração PoP (não em HEAD) |
| `drizzle/0011_tenant_storage_configs.sql` | `??` (untracked) | `drizzle` | migração Drive multi-tenant (não em HEAD) |
| `src/db/schema.ts` | `M` | `schema` | +98: tabelas `tenant_storage_configs`, `proof_of_play_events` |
| `src/domain/command-mapping.ts` | `M` | `command-mapping` | +3: caso `FORCE_SYNC` → erro não-playback |
| `src/domain/playback-state.ts` | `M` | `playback-state` | duração: sanitização `Number.isFinite` |
| `src/player/playback/playback-controller.ts` | `M` | `playback-controller` | SYNC sem remount; ignore `MEDIA_LOADING` espúrio em PLAYING/PAUSED |

**Total:** 7 caminhos. Coincide com a mensagem de AssertionError da execução anterior.

---

## 3. Classificação

| Categoria | Aplicável? | Evidência |
|---|---|---|
| WIP preexistente e legitimamente protegido | **Sim** | Estes 7 caminhos já apareciam no WIP ~80 ficheiros **antes** da fase de validação multimédia e do deploy Preview isolado (estado preservado ao longo das sessões; HEAD inalterado `9d4ee96`). |
| Alterações esperadas da implementação multimédia (fase PC probe) | **Não** | A fase multimédia usou fixtures em `D:\Vitrine360-Lab\…` e suites de teste; não tinha como objectivo editar schema/drizzle/controller. |
| Alterações inesperadas da fase de validação | **Não nestes 7** | O único artefacto Git novo/alterado nessa fase foi sobretudo `docs/evidence/runtime-playback-09/TEST-REPORT.md` (excluído pelo filtro `docs/evidence/`). `runtime-playback-01/TEST-REPORT.md` já estava `M` antes. |
| Falso positivo do teste | **Parcial / by design** | O scope-guard é **intencionalmente amplo**: qualquer dirty tree que toque `schema`/`drizzle`/`playback-controller` falha PRO02B-S, mesmo quando os casos A–W passam. Não prova regressão EXPERIENCE↔PAUSE/STOP; prova “working tree não está limpa relativamente a caminhos sensíveis ao contrato 02B”. |

### Natureza do WIP (não é “ruído aleatório”)

- **Drive multi-tenant / PoP:** `schema.ts`, `0010_*`, `0011_*`, `_journal.json` — trabalho paralelo documentado em `docs/DRIVE-MULTI-TENANT-*` e rotas storage (ainda untracked no WIP).
- **Player estabilidade / sync:** `playback-controller.ts`, `playback-state.ts` — alinhado com melhorias muted-first / SYNC já no WIP de player.
- **Comandos:** `FORCE_SYNC` em `command-mapping.ts` — extensão de mapeamento, fora do núcleo EXPERIENCE reject de 02B.

Nenhum destes diffs foi introduzido para “contornar” PRO-02B; o teste simplesmente **não permite WIP nestes paths**.

---

## 4. Conclusão

| Questão | Resposta |
|---|---|
| Há evidência suficiente para atribuir a falha **exclusivamente** ao WIP? | **Sim.** |
| A falha indica regressão funcional de PAUSE/STOP em EXPERIENCE? | **Não demonstrado.** Casos A–W passaram na mesma execução. |
| Classificação formal | **PASS funcional (A–W) + FAIL scope-guard (S) por WIP preexistente** |
| INCONCLUSIVO? | **Não** — causa do scope-guard está demonstrada por reprodução do filtro + estado Git. |

### Implicações para o piloto

- Não editar o teste nem alargar exclusões só para obter PASS enquanto o WIP permanecer.
- PASS de PRO02B-S só é esperável com working tree limpa nesses paths **ou** após commit/rebase consciente do WIP (fora do âmbito desta fase).
- Para aceitação piloto, tratar PRO-02B como: **comportamento remoto EXPERIENCE comprovado por A–W; gate de árvore limpa ainda vermelho por WIP paralelo.**

---

## 5. O que não foi feito

- Não se alterou `scripts/test-player-pro-02b.ts`.
- Não se fez stash/reset/clean.
- Não se removeu ficheiros da regex de protecção.
