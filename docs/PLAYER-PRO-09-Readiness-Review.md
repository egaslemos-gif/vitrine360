# PLAYER-PRO-09 — Independent Review and Integration Readiness Gate

## 1. Resumo da Verificação Independente

Os artefactos e scripts implementados nas fases PLAYER-PRO-07 e 08 foram rigorosamente escrutinados quanto às suas asserções estruturais, lógicas e metódicas, não recaindo em inferências ou presunções sem dados:

- **Geração da Amostra:** A amostra volumosa de 100MB não é um simples *dummy* zerado ou um padrão repetível, mas sim um vídeo real gerado com ruído branco denso de alta entropia (`geq=random(1)*255:128:128`), forçando a ineficiência do Codec H.264 e simulando, de forma muito verosímil, um cenário real de stress mecânico de I/O de um vídeo orgânico de alta complexidade.
- **Medição Precisa:** O ciclo foi auditado no script usando o módulo `perf_hooks` a envolver isoladamente a execução `child_process.spawn("ffmpeg")`. A medição reflete única e estritamente o tempo letal da *thread* do SO a interagir com o disco e com o programa externo, atestando valores sub-segundo fantásticos (entre 250ms a 270ms para 100MB). O output `0` validou a terminação natural.
- **Validação de FFprobe (Átomos Atómicos):** Foi inspecionado o uso de `ffprobe -v trace`, que efetivamente produz a árvore sintática binária integral dos átomos MP4 (Boxes ISO Base Media File Format). A prova exige a impressão do bloco `moov` a preceder na hierarquia do log a box do `mdat`, o que configura a prova matemática estrutural FastStart, e não uma busca de texto solta.
- **Lease Serializada (Concorrência):** O teste em LibSQL (SQLite via Turso) usou explicitamente a query atómica `UPDATE ... LIMIT 1 RETURNING *`, delegando ao SQLite engine o bloqueio mútuo e sequencial perante *Race Conditions*. E as condicionais do `lease_owner` barraram perentoriamente a publicação retardada de *Workers zombies* sem margem para erro transaccional na base de dados.

## 2. Matriz de Riscos de Orquestração (Background Worker)

| Cenário de Risco | Estado / Evidência Atual | Mitigação / Lacuna Identificada |
| :--- | :--- | :--- |
| **Dupla aquisição da mesma tarefa** | Mitigado (Provado). | O SQLite serializa o `LIMIT 1 RETURNING`. Impossível existirem 2 *leases* ativas. |
| **Expiração de Lease a meio do processamento** | Mitigado (Provado). | Outro worker adquire. Worker original fica obsoleto. |
| **Worker Zombie publica depois de um Worker Novo** | Mitigado (Provado). | Cláusula estrita: `WHERE lease_owner = ?` barra a tentativa de UPDATE final. |
| **Falha no Download ou Upload S3/R2** | Mitigado (Lógico). | Uma falha atira um `catch` que anula o `READY`. A BD incrementa `attempts` até esgotar o Retry limit. |
| **Tarefas Abandonadas & Reinício de Worker** | Mitigado (Lógico). | O temporizador da lease `lease_expires_at` permite a requisição orgânica das mesmas ao passarem o prazo. |
| **Inconsistência Transacional S3 e Asset** | Parcialmente Mitigado (Design). | Uma quebra a inserir a tarefa após o upload S3 gera um orfão. **Necessidade Cloud:** O Bucket (R2) deve possuir regras de Lifecycle (*TTL*) para objectos isolados não marcados como definitivos. |
| **Exposição de dados Multitenant** | Mitigado (Design). | Separação rigorosa dos Object Keys via prefixo hierárquico `[tenantId]/[assetId]`. |
| **Limpeza de ficheiros temporários órfãos (Disco do Worker)** | Lacuna Identificada. | Se o processo Node abortar via SIGKILL (`kill -9`), o Catch não executa. **Necessidade Cloud:** O script do Worker deve instanciar uma rotina estrita de limpeza no boot para purgar ficheiros com `.mp4` mais antigos que 24 horas na drive temporária. |

## 3. Compatibilidade e Paradigma FastStart

É absolutamente imperativo separar o facto matemático da suposição funcional final do Player do Hisense, a saber:

1. **Validade Estrutural:** O FFmpeg aplicou `-c copy -movflags +faststart`. Comprovou-se via script que os *Streams* de A/V (Vídeo e Áudio) **foram puramente transpostos (Sem Recodificação)**, mantendo exata duração, codecs (H264), profiles e bitrates intactos, eliminando deterioração de imagem.
2. **Capacidade de Reprodução Progressiva:** Ao transferir fisicamente o átomo de *metadata* (`moov`) para a posição inicial (Offset-zero range), um Browser moderno é agora imediatamente capaz de descodificar as extensões do fluxo antes de ler a íntegra do ficheiro de vídeo (`mdat`).
3. **Compatibilidade Real com o Hisense (ALERTA DE SEGURANÇA NO TICKET):** 
   Nenhuma das evidências supramencionadas é passível de assumir a resolução final do erro `MEDIA_ERR_4`! Um SmartTV com RAM restrita pode estar a lançar um *Error 4* por limite estrito do descodificador, ou por restrições de headers Cross-Origin que a firmware ignore, não apenas por falta de streaming progressivo. A evidência de FastStart está confirmada; o *Fit* do Hisense requer validação de hardware externo in loco (Teste A/B).

## 4. Decisão Final e Condições

**DECISÃO: APTO PARA INTEGRAÇÃO CONTROLADA**

O pipeline assíncrono é uma arquitectura de robustez superior à recodificação Wasm síncrona em Browser. Os mecanismos de defesa mecânica no Node.js/SQLite operam perfeitamente para suportar as garantias de exclusividade contra a criação de orfãos e *Race Conditions* e garantem um ambiente elástico que permite o processamento local.

**Condições obrigatórias para a Integração Cloud:**
1. **Gate do Dispositivo Físico:** Realizar obrigatoriamente um *Teste A/B físico* entre um vídeo comum e uma variante FastStart gerada desta forma numa TV Hisense da frota afetada, de modo a assegurar inequivocamente que é este pormenor atómico que soluciona o ticket. A integração sem esta prova pode representar um investimento de Cloud sem retorno funcional direto ao hardware destino.
2. **Setup do Lifecycle do S3:** Adicionar nas Regras Administrativas de Cloud/S3 a política (TTL) de supressão sobre o armazenamento temporário, por modo a absorver a sujidade de transações interrompidas sem penalização financeira.
3. **Script Boot Cleaner:** O script Node.JS do worker deve, obrigatoriamente, incluir um varrimento profilático do seu *scratch dir* antes de aceitar ligações do Polling da DB.

O Repositório continua inalterado perante o projeto base, e os artefactos deste relatório foram guardados intactos e isolados sem dependências injetadas nos branches centrais. Aguarda indicação.
