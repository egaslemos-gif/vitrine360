# PLAYER-PRO-06C — Revisão Técnica Final e Preparação do Piloto

## 1. Resumo Executivo

Este documento consubstancia a auditoria rigorosa das propostas documentadas nas fases 06A e 06B, garantindo a viabilidade de um piloto controlado para o Worker Externo de normalização FFmpeg (FastStart). O objectivo é atestar que as fundações conceptuais resistem ao modelo transaccional do Turso e à orquestração de sistema requerida para vídeos pesados, estabelecendo a matriz final de risco, segurança e custos. A decisão determina que o piloto é tecnicamente viável se balizado em rigorosos critérios atómicos.

## 2. Matriz de Evidências e Incertezas (Auditoria a 06B)

Avaliámos as suposições e inferências relativas ao ecossistema do Vitrine360:

- **Atomicidade no Drizzle/LibSQL:** **CONFIRMADA.** O motor SQLite (usado pelo Turso) suporta efectivamente a cláusula `RETURNING` nas queries `UPDATE`. Contudo, para obter exclusividade sob alta concorrência numa fila usando SQLite puro, é estritamente necessário aliar `UPDATE` com uma subquery `LIMIT 1` para garantir que apenas uma row é mutada e devolvida a um único nó/worker.
- **Isolamento e Segurança (Sem Shell Injection):** **CONFIRMADA.** A API `child_process.spawn` do Node.js, sem a opção `shell: true`, não invoca o *bash* intermediário e previne a expansão de comandos, garantindo total isolamento dos inputs (desde que os próprios inputs sejam gerados via UUID locais).
- **Tempo Instantâneo de `-c copy`:** **PARCIALMENTE CONFIRMADA.** Embora cópia de streams consuma mínima CPU, um ficheiro de 500MB depende directamente da banda-larga (*throughput*) de I/O entre o Worker e o S3/R2 para download e upload, o que constitui o principal factor de latência, não a recodificação propriamente dita.
- **Risco de Fuga de Storage (Zombies):** **NÃO CONFIRMADA (antes desta revisão).** Faltava delinear explicitamente como um worker que recupere de uma *lease* atrasada descarta o upload tardio de um worker Zombie, garantindo que o `mediaAssets` não fica com um apontador obsoleto.

## 3. Especificação da Fila Transaccional

Para sanar a incerteza dos "workers zombies", o esquema exige a validação do *token* da *lease*.

### Estados Necessários
- `PENDING`: Aguarda recolha por um Worker.
- `PROCESSING`: Ficheiro em transferência ou FFmpeg a operar.
- `READY`: Convertido, submetido e referenciado no Asset com sucesso.
- `FAILED`: Esgotou tentativas (ex: MP4 corrompido ou erro fatal de R2).
- `UNSUPPORTED`: Validado como impossível de processar (ex: Content-Type não compatível para recodificação FastStart).
- *(Omitimos o `NOT_REQUIRED` porque só o ffprobe conseguiria ditar se o ficheiro já tinha FastStart, o que implicaria download de qualquer forma. Na dúvida, aplica-se sempre `-movflags +faststart`).*

### Algoritmo Atómico e Token de Lease (SQL Drizzle-compatible)

**Passo 1: Aquisição (Lock)**
O worker gera um UUID único para a iteração (o `lease_token`).
```sql
UPDATE media_processing_tasks
SET status = 'PROCESSING',
    lease_owner = ?, -- uuid gerado no NodeJS
    lease_expires_at = ?, -- Agora + 5 Minutos (Epoch ms)
    attempts = attempts + 1,
    started_at = datetime('now')
WHERE id = (
    SELECT id FROM media_processing_tasks
    WHERE status = 'PENDING'
       OR (status = 'PROCESSING' AND lease_expires_at < ?)
    ORDER BY created_at ASC
    LIMIT 1
)
RETURNING *;
```
*Teste com concorrência:* Se Worker A e B lançarem este comando no exato milissegundo, a DB SQLite serializa os commits. O Worker A recebe a row com o seu ID. O Worker B recebe a segunda row disponível, ou vazio, **garantindo bloqueio mútuo**.

**Passo 2: Publicação (Commit Segura)**
Se o Worker demorar 6 minutos, perde o lock e outro Worker assume a tarefa. Quando tentar publicar, protegeremos a base de dados:
```sql
UPDATE media_processing_tasks
SET status = 'READY', completed_at = datetime('now'), variant_key = ?
WHERE id = ? AND lease_owner = ?; -- Token Validation
```
*Se as affected_rows = 0*, o Worker reconhece que o seu *lease* caducou. Abandona a transação silenciosamente e destrói o possível objecto orfão inserido no R2 (opcional, pode ser limpo por *Lifecycle rule* no R2).

## 4. Ciclo de Vida do Vídeo e Prevenção de Falhas

O *Vitrine360* gere uploads através do `uploadMediaAsset`, que aplica isolamento por prefixo e limites de quota.

1. **Recepção Original:** Upload para S3/R2 (via *URL* direta ou stream servidor).
2. **Commit Inicial:** Criação conjunta do `mediaAssets` e da row `PENDING` na fila (Transação Drizzle). *Risco residual*: Se o Turso falhar mas o R2 for bem-sucedido, o S3 fica com ficheiro fantasma. *Mitigação actual*: A infraestrutura de Quotas actual liberta as pré-reservas e assume o orfão em caso de quebra transaccional.
3. **Remuxing (Worker):** Faz download e aplica `ffmpeg -i input.mp4 -c copy -movflags +faststart output.mp4`.
4. **Publicação (Worker):** Confirma a validação local, submete ao S3, aplica Update à DB com condição do `lease_owner`.
5. **Fallback Progressivo:** Durante a totalidade deste fluxo (do ponto 1 ao 5), o utilizador vê o asset activo e, se reproduzir no Browser, lê a `storageKey` da *Master*. Ao tentar num *Smart TV* (Hisense), poderá falhar (com `MEDIA_ERR_4`) se invocado antes de ficar `READY`. Para um volume esparso, o risco de reprodução simultânea num Hisense no momento zero é aceitável na versão Piloto.

## 5. Limites Operacionais e Segurança a Implementar no Worker

1. **Validação Explícita:** `ffprobe` no ficheiro temporário para validar Content-Type e existência de streams (V/A) *antes* da execução do FastStart.
2. **Sem Comandos Shell:**
   ```javascript
   // Estrito: Sem uso de shell=true.
   spawn('ffmpeg', ['-y', '-v', 'error', '-i', localIn, '-c', 'copy', '-movflags', '+faststart', localOut]);
   ```
3. **Limites do Processo:**
   - O Node.js irá monitorizar (timeout) se o `ffmpeg` ou a ligação HTTP encravarem (max: 60s a 120s para I/O).
   - Espaço temporário (/tmp) será monitorizado, purgando `/tmp/*.mp4` em caso de encerramento abrupto (via PM2 ou handler `SIGINT`/`uncaughtException`).
4. **Isolamento de Credenciais:** O Worker terá uma sub-token Turso (`DATABASE_AUTH_TOKEN`) sem acesso global, dependendo da flexibilidade da Cloud, ou JWT local. No armazenamento, a API R2 pode ser restrita, embora a partilha de credencial exija confiança na firewall da VPS.

## 6. Plano de Testes Laboratoriais Reproduzíveis

| Cenário de Teste | Critério de Aprovação |
| :--- | :--- |
| Ficheiros Dummies (100MB e 500MB) gerados localmente. | Confirmação dos tempos separados: I/O Rede vs Execução Local. RSS Memory < 150MB para FFmpeg em modo `copy`. |
| Falha Simulada de Rede (Modo Avião no Worker) | O FFmpeg ou o SDK do Storage lançam excepção em < 60s; o processo local é limpo. |
| Crash Simulado (Process Kill -9) | Outro worker reiniciado levanta a tarefa pendente (lease expirado) e completa sem duplicação no R2. |
| Teste atómico FFprobe | Correr `ffprobe -v trace output.mp4` confirma `moov` impresso **antes** do átomo `mdat`. |
| Concorrência de Workers | Duas sessões Node disparam em `/tmp` na mesma pool. Só um captura o PENDING via SQL; o outro recebe `undefined`. |

## 7. Análise de Custos de Cloud (Actualizada/Referência: Outubro 2026)

*Comparação focada em fornecimento contínuo de recursos computacionais I/O-bound (excluindo tráfego inter-S3 que frequentemente é taxado em AWS, mas zero-rate em Cloudflare R2 / Outbound).*

| Modelo | Fornecedor e Instância | RAM | Storage / IPv4 | Custo Base/Mês | Obs |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **VPS (Administrado)** | **Hetzner (CX22)** (Europa) | 4 GB | 40GB NVMe + IPv4 inc. | **€ 4.51 / ~ $ 5.00** | Económico, performance bruta massiva. Necessário gerir Debian/Linux e `pm2`. |
| **VPS (Administrado)** | **DigitalOcean (Droplet Basic)** | 1 GB | 25GB SSD + IPv4 inc. | **$ 6.00** | Seguro, fácil de configurar via User-Data script, escalabilidade simples. RAM escassa. |
| **Worker (Gerido)** | **Render Background Worker** | 2 GB | Efémero | **$ 25.00** | Zero DevOps, push to deploy. Custo base desajustado ao uso residual da plataforma actual. |

**Seleção Estimada para Piloto:** Uma Droplet de 6$ (DO) ou Hetzner (5$) providencia a infraestrutura autónoma perfeita para o binário nativo.

## 8. Ficheiros Planeados para Alteração na Implementação (Fase Futura)

1. `src/db/schema.ts` — Criação da `mediaProcessingTasks` e adição de `faststartKey` a `mediaAssets`.
2. `src/services/contents.ts` — Adaptar `uploadMediaAsset` para injetar a tarefa no Turso durante o transaction block.
3. `src/app/api/media/[...key]/route.ts` — Alterar a Query para extrair também a `faststartKey` e reencaminhar o read de S3 se existente.
4. `worker/package.json` & `worker/index.ts` — (Novo projecto acoplado ou repo isolado) O código do worker.

## 9. Parecer e Decisão Final

**Decisão: GO COM CONDIÇÕES.**

**Justificação:**
As falhas do modelo de normalização do cliente (05F) justificam arquitecturalmente a externalização da tarefa num nó de computação barato (VPS $5) usando binários do sistema que não sofrem os bloqueios do WASM/Next.js. O algoritmo SQL sugerido no LibSQL protege atomicamente contra concorrência e ficheiros fantasma (Orphaned Storage).
A infraestrutura actual está isolada desta componente. 

*As condições obrigatórias para o Piloto são:*
- O esquema Drizzle só deverá avançar após migração testada numa Base de Dados de Staging.
- O sucesso arquitectural reportado na base de dados não invalida a exigência de um teste final do MP4 originado nestas condições directamente numa televisão Hisense de laboratório, de forma a fechar inequivocamente o Ticket `MEDIA_ERR_4`.

---
*Relatório de Revisão Técnica concluído com sucesso. Nenhum código de produção foi modificado e nenhuma migração de DB foi promovida.*
