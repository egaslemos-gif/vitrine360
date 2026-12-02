# PLAYER-PRO-11 — Integration Contract & Production Readiness

## A. Modelo da Tarefa (Worker Lifecycle)
Para garantir o processamento assíncrono perfeitamente despojado da thread de resposta da API principal, o sistema utilizará uma tabela independente (e.g. `faststart_tasks`) mapeada de 1-para-1 ao `mediaAsset.id`.
- **Estados Válidos:** `PENDING` -> `PROCESSING` -> `READY` / `FAILED`.
- **Idempotência:** Apenas ficheiros com estado `PENDING` ou `PROCESSING` (cujo `lease_expires_at` esteja no passado) podem ser reclamados.
- **Lease e Identidade:** Cada nó do Background Worker atribui-se um UUID de sessão (`lease_owner`) aquando de um `UPDATE ... RETURNING *`. O Lease expira passado o `Timeout` máximo estipulado.
- **Retries:** Cada re-tentativa (expiração ou Crash) incrementa um campo `attempts`. Após exceder `MAX_ATTEMPTS` (ex. 3), transita permanentemente para `FAILED`.
- **Recuperação de Abandonos:** Tarefas presas em `PROCESSING` por workers interrompidos (e.g., reboots na Cloud) são automaticamente resgatadas pelo Polling seguinte quando `lease_expires_at < now()`.

## B. Contrato do Asset (Armazenamento)
O contrato Cloud (S3/R2) proíbe rigorosamente o Worker de apagar, anular ou sobrescrever a Payload original para evitar a perda irrecuperável do Media original:
- **Chave da Variante:** A variante FastStart será guardada sob o formato `[tenantId]/faststart_[mediaAsset.id].mp4`.
- **Regras de Publicação e Validação:** A assinatura `faststart_key` só entra na Base de Dados se (1) a conversão devolver Exit `0` do FFmpeg, e (2) uma sondagem final `ffprobe -v trace` garantir que o átomo `moov` sobrepõe o `mdat`.
- **Compatibilidade Retroativa:** Media antigos que não possuam chave de variante manterão o comportamento atual sem perturbação da lógica.

## C. Consistência Distribuída (Reconciliação de Falhas)
1. **Falha entre Upload S3 e Escrita de DB da Tarefa Inicial:** Se o Asset é inserido mas o Job falha na submissão à Base de Dados pelo Backend, a experiência atual mantém-se (fallback ao original puro).
2. **Crash no Worker (Durante Download/Remux/Upload):** A transacção falha localmente. A Lease caduca. O próximo Polling de um Worker resgata a tarefa, limpa a Cache velha se presente, e tenta de novo.
3. **Falha na Escrita Final de DB após Upload da Variante ao S3:** O Worker grava a variante no R2 mas não consegue alterar a DB para `READY`.
   *Reconciliação Atómica:* O S3 retém a Payload Orfã. Como a tarefa permanece em *Processing/Pending*, ela voltará a ser executada, e uma nova variante será gerada e substituída (sobreposição da mesma chave no S3), retificando a inconsistência na ronda final.
4. **Proteção Anti-Orfãos:** O R2 deve aplicar uma *Object Lifecycle Rule* para apagar a chave baseada numa idade de "24h sem registo oficial".

## D. Segurança Multi-Tenant
- A *Query* transacional de consumo de fila nunca atravessa os limites geográficos/direcionais dos ficheiros além dos dados que recebeu.
- O Worker não exige *Keys* abertas: apenas necessita de chaves de serviço S3 circunscritas a R/W restrito de prefixos validados e acesso condicionado à DB. O Tenant ID rege sempre o Path prefix no S3 (`/tenant_id/...`).
- Logs de Worker operam em `DEBUG`, ofuscando sempre credenciais ou chaves diretas ao Tenant, focando-se meramente no UUID do Job.

## E. Contrato do Player (Client-Side)
- O manifest.json ou serviço do Player Vitrine360 testará a condicional: `if (asset.faststartKey && task.status === 'READY') use faststartKey else use originalKey`.
- O *Fallback* é sempre determinístico (o `url` da linha base de `mediaAssets`).
- **Alerta Físico Pendente (Hisense):** O Player não assumirá que o *FastStart* perdoa as limitações físicas de memória ou Cross-Origin do player nativo do Hisense. A validação A/B real determinará o Roll-out deste serviço.

## F. Operação (Recursos Node.js)
- **Timeout e CPU:** A conversão `c copy` obriga o sistema a atuar num ambiente de baixo custo, focado em I/O (Networking e Disk Writing). Cada worker Node pode processar até N instâncias concorrentes.
- **Limpeza de Boot:** Ao iniciar, o Worker invoca um Garbage Collector local (`rm -rf` aos conteúdos órfãos da diretoria Temp) para manter o disco saudável após crashes por `SIGKILL`.

## 3. Matriz de Prontidão

| Requisito / Risco | Evidência Laboratorial | Estado | Risco Residual / Próximo Teste |
| :--- | :--- | :--- | :--- |
| **Worker I/O & Speed** | PLAYER-PRO-07 / 08 / 10 | **VALIDADO** | Limitado apenas ao Network Download (AWS SDK) não verificado nos laboratórios. |
| **Concorrência Atómica** | Teste 1 / Teste 2 / Teste 3 (PLAYER-PRO-10) | **VALIDADO** | Nenhum risco detetado (Drizzle + `RETURNING`). |
| **Estrutura Validada MP4** | Teste 4 (PLAYER-PRO-10), Log FFprobe `moov` | **VALIDADO** | Risco residual de falsos positivos na formatação JSON/String do `ffprobe`. Tratado via regex rigorosa na box atómica. |
| **Integração S3/Turso (Produção Cloud)** | Ausente | **NÃO VALIDADO** | Teste em VPS real a orquestrar tráfego remoto na base de dados de Produção Turso e R2. |
| **Hisense `MEDIA_ERR_4` Mitigation** | Ausente | **NÃO VALIDADO** | Teste de Hardware no escritório perante uma smartTV alvo. Sem este, o FastStart é irrelevante do ponto de vista do problema de origem. |

## 4. Decisão de Saída

**DECISÃO: APTO COM CONDIÇÕES**

O pacote assíncrono para reestruturar metadados das variantes cumpre maravilhosamente bem todas as condições técnicas de resiliência e concorrência propostas (isolamento por Lease, atomicidade garantida, processamento FastStart local e *Zero-Overwrite*). 

No entanto, a **Integração na Aplicação Core** está expressa e irrevogavelmente bloqueada pelo facto primário da tese: *O laboratório aprova que a mecânica FastStart funciona estruturalmente. Mas nenhum laboratório de software substitui o Teste Físico do Equipamento final Hisense para atestar que o FastStart encerra de facto a anomalia MEDIA_ERR_4.*

**Condição de Bloqueio (Passo Seguinte Impositivo):** Levar a variante `real100.mp4` gerada nos laboratórios, ou similar, ao hardware e atestar com sucesso perante um A/B Test. Assim que aprovado pelo televisor, os *Migrations* sugeridos no Contrato A podem ser efetuados ao *Vitrine360*, ativando-se um nó (Worker) real.
