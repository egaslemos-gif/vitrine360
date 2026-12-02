# Vitrine360 — Runbook do piloto controlado (onda 1)

**Versão:** 2026-10-17  
**Estado do protocolo:** PRONTO PARA EXECUÇÃO (a sessão operacional ainda não foi corrida — ver `PILOT-RUN-REPORT.md`)  
**HEAD de referência na preparação:** `9d4ee96`  
**Candidato Preview de referência:**  
`https://vitrine360-nf21vdv55-egaslemos-5751s-projects.vercel.app`  
(`dpl_5WdTEeG9da9LUvkCsihVzkMxd8QZ`)

Documentos relacionados:

- `PILOT-ACCEPTANCE.md` — checklist de aceitação  
- `PILOT-EVIDENCE-MATRIX.md` — evidências pré-sessão  
- `KNOWN-LIMITATIONS.md` — limitações aceites nesta onda  
- `PLAYER-PRO-02B-SCOPE-AUDIT.md` — FAIL de scope-guard vs PASS funcional  
- `PILOT-INCIDENT-LOG.md` — registo de incidentes  
- `PILOT-RUN-REPORT.md` — decisão de encerramento da sessão  

---

## 1. Âmbito da primeira onda

| Dimensão | Incluído |
|---|---|
| Plataforma | **PC** (desktop) |
| Navegador | **Chromium** (Chrome / Edge Chromium / Cursor browser Chromium) |
| Ambiente | **Deployment Preview já existente** (candidato acima, ou outro Preview READY explícito no relatório da sessão) |
| Vídeo | **H.264** até **1080p30**, preferência Level ≤ 4.0, `yuv420p`; com ou sem AAC conforme o ficheiro de teste |
| Imagens | **JPEG, PNG, WebP, GIF** (respeitar L-04: sem stress multi‑MP nesta onda) |
| Outros tipos | Apenas os **já demonstrados** em evidência: IMAGE/GIF path, AUDIO (se item de teste existir), TEXT/CLOCK se já estiverem na playlist de teste **sem** depender de paint QR/EVENT/NEWS |
| Storage | Provider correcto por asset (incl. Google Drive quando registado); Range HTTP para vídeo |

### Explicitamente fora desta onda

- TV TCL e qualquer dispositivo físico não validado (L-01)  
- Vídeo **4K**, **HEVC**, bitrate elevado não validado (L-02, L-03)  
- Vídeo **1080p60** / Level 4.2 sem prova de play no browser (L-06)  
- Templates **QR / EVENT / NEWS** em renderização visual live (L-05)  
- Rota **`/player/lab`** (BLOCKED no deployment — L-07)  
- Production, staging aliases, alteração de env, migrações, dados reais de clientes  
- Declarar compatibilidade universal ou prontidão de lançamento geral  

Esta onda corresponde à recomendação técnica **APTO COM LIMITAÇÕES** em `KNOWN-LIMITATIONS.md` para cenário **PC/Preview + H.264 ≤ 1080p30** — **não** autoriza lançamento público.

---

## 2. Pré-condições (antes de tocar no player)

Completar e assinalar no `PILOT-RUN-REPORT.md` (secção Pré-voo).

| # | Verificação | Como (sem credenciais no runbook) |
|---|---|---|
| P1 | Candidato Preview **disponível** (HTTP 200 nas rotas públicas esperadas) | Abrir URL do deployment; anotar ID/URL no relatório |
| P2 | `/api/health` indica **Preview** | Confirmar `environmentHint` / host DB / bucket R2 de preview — **não** Production |
| P3 | Conta / device de **teste** autorizados | Usar apenas identidades e devices de teste do tenant de laboratório; sem partilhar tokens no Git |
| P4 | Playlist / conteúdos de **teste isolados** | Preferir playlist criada para o piloto; **não** editar playlists de produção/cliente |
| P5 | Artefactos no âmbito | Vídeo H.264 ≤ 1080p30; imagens JPEG/PNG/WebP/GIF; sem 4K/HEVC/1080p60 como requisito |
| P6 | Limitações conhecidas revistas | Operador leu L-01…L-10 e aceita exclusões da onda |
| P7 | WIP / código | Não é obrigatório limpar WIP; PRO02B-S pode estar FAIL — não bloqueia a onda PC se A–W forem aceites (ver auditoria) |

**Proibido:** colar passwords, Bearer tokens, refresh tokens ou PII desnecessária neste runbook ou no incident log.

---

## 3. Plano de execução (sequência reproduzível)

Registar cada passo no `PILOT-RUN-REPORT.md` com estado `PASS` / `FAIL` / `NOT TESTED` / `BLOCKED` / `INCONCLUSIVE`.

### Passo 0 — Cabeçalho da sessão

1. Data e hora (fuso)  
2. URL e ID do deployment  
3. Navegador + versão aproximada  
4. SO / máquina (ex.: Windows PC)  
5. Operador (nome ou iniciais)  
6. Tenant / device / playlist de teste (IDs truncados se sensível)  

### Passo 1 — Acesso e carregamento

1. Abrir a URL do player no Chromium (pairing / device de teste conforme fluxo existente).  
2. Confirmar que o player carrega **sem erro impeditivo** (ecrã preto permanente, crash, loop de erro).  
3. Se o host for Preview único: lembrar Strategy B — OAuth Google admin pode estar bloqueado nesse host; usar fluxo de device já autorizado.

**Crítico:** falha aqui → interromper → incident log → possível **REPROVADO**.

### Passo 2 — Playlist e ordem

1. Confirmar que a playlist de teste lista os itens esperados.  
2. Confirmar a **ordem** acordada (vídeo → imagem → …).  
3. Não reordenar playlists reais de clientes.

### Passo 3 — Vídeo H.264 aprovado

1. Reproduzir um item VIDEO de teste (H.264 ≤ 1080p30).  
2. Observar imagem em movimento.  
3. Se o ficheiro tiver áudio: confirmar som **após** gesto/unmuted conforme UX muted-first (não falhar só por começar muted).  
4. Opcional técnico: DevTools Network — `/api/device/media/…` com **206** / `video/mp4` em Range (não alterar assets).

### Passo 4 — Controlos aplicáveis

Para VIDEO (quando duration conhecida): play/pause, stop/restart se aplicável, seek se visível, mute/volume.  
Para IMAGE/GIF: play/pause da apresentação, next/prev se aplicável — **sem** exigir seek/volume.

### Passo 5 — Transições

1. Avançar de VIDEO → IMAGE (ou GIF).  
2. Avançar para outro tipo já validado (AUDIO ou TEXT/CLOCK **só se** estiver na playlist de teste).  
3. Confirmar que o player **não** fica permanentemente bloqueado (sem controlos, sem avanço, erro fatal).

### Passo 6 — Progressão automática e artefacto inválido

1. Deixar um item com duração de apresentação terminar sozinho (imagem/timer ou vídeo com ended).  
2. Incluir ou seleccionar um artefacto de teste **inválido** isolado (ex. bytes não-MP4 rotulados como vídeo **na playlist de teste**).  
3. Confirmar tratamento **controlado** (erro no item, avanço/recuperação) **sem** destruir a sessão da playlist.

### Passo 7 — Disponibilidade pós-sequência

1. Voltar a um item válido anterior (restart / previous / loop).  
2. Confirmar que continua a reproduzir.  

### Passo 8 — Isolamento e provider (amostra)

1. Pedido sem auth a media de device → esperar **401** (smoke).  
2. Se o asset de teste for `google_drive`: confirmar entrega MP4 real (não JSON de erro R2) — alinhado a D-01…D-05.  
3. **Não** testar cross-tenant com dados de clientes reais.

### Passo 9 — Evidências

1. Notas no run report.  
2. Screenshots opcionais em `D:\Vitrine360-Lab\` (não em E: se o disco estiver cheio).  
3. Incidentes → `PILOT-INCIDENT-LOG.md`.  

### Passo 10 — Paragem de emergência

Interromper a sessão e abrir incidente **crítico** se houver:

- Indício de acesso cross-tenant  
- Acesso não autorizado a media  
- Perda / alteração de dados reais  
- Qualquer mudança em Production / staging / aliases / env  

---

## 4. Critérios de aceitação da sessão (onda 1)

Estados: `PASS` · `FAIL` · `NOT TESTED` · `BLOCKED` · `INCONCLUSIVE`.

| ID | Critério (crítico salvo indicação) | Notas |
|---|---|---|
| S-01 | Player carrega sem erros impeditivos | Crítico |
| S-02 | Playlist mostra itens e ordem esperados | Crítico |
| S-03 | Vídeo H.264 suportado reproduz imagem; som se existir (após unmute se muted-first) | Crítico |
| S-04 | Controlos aplicáveis ao tipo funcionam | Crítico |
| S-05 | Transições não deixam o player permanentemente bloqueado | Crítico |
| S-06 | Artefacto inválido tratado de forma controlada | Crítico |
| S-07 | Sem evidência de acesso indevido entre tenants | Crítico |
| S-08 | Entrega usa provider correcto (amostra da sessão) | Crítico |
| S-09 | Sem perda / alteração não autorizada de dados | Crítico |
| S-10 | Limitações L-01…L-10 ainda visíveis no relatório final | Obrigatório documentar (não é “PASS de feature”) |

**Aprovação da onda:** todos os S-01…S-09 em **PASS**, nenhum incidente crítico aberto, limitações conhecidas listadas no run report.

`PASS` só com observação efectiva + evidência rastreável nesta sessão (não copiar PASS de suites unitárias como substituto, excepto como suporte).

---

## 5. Recursos de teste sugeridos (isolados)

| Uso | Localização sugerida |
|---|---|
| Fixtures PC já usadas | `D:\Vitrine360-Lab\MULTI-MEDIA-VALIDATION-2026-10-17\` |
| Variantes H.264 documentadas | `D:\Vitrine360-Lab\PLAYER-DIAG-05\` (C1 1080p30) |
| Evidência multimédia prévia | `EVIDENCE-REPORT.json` na pasta MULTI-MEDIA-… |

Preferir **playlist/device de laboratório**. Não modificar o asset real `coldplay` nem playlists de cliente só para cumprir este runbook. Se for necessário um item inválido, criar conteúdo de teste descartável — **com autorização** se tocar na DB Preview.

---

## 6. Mapa de consistência documental

| Tema | Fonte canónica |
|---|---|
| O que já foi provado antes da sessão | `PILOT-EVIDENCE-MATRIX.md` |
| O que a onda exige observar ao vivo | Secção 4 deste runbook |
| O que fica de fora | Secção 1 + `KNOWN-LIMITATIONS.md` |
| Como registar falhas | `PILOT-INCIDENT-LOG.md` |
| Decisão da sessão | `PILOT-RUN-REPORT.md` |
