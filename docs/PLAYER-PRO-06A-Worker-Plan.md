# PLAYER-PRO-06A — Plano de Implementação do Worker FastStart

## 1. Contexto e Auditoria

Após o laboratório PLAYER-PRO-05, que provou que a normalização client-side (FFmpeg.wasm) sofre de fragilidades com políticas de origem e Web Workers no Next.js (resultando em falhas de inicialização sem COOP/COEP globais), a arquitectura requer uma abordagem isolada assíncrona.

O **Vitrine360** gere um volume esparso de vídeos mensais (10-50), com picos de 100-500MB por ficheiro.
A infraestrutura actual (Vercel para computação e S3/R2 para armazenamento) é inadequada para alojar o FFmpeg devido aos limites de duração, RAM e Payload de processos serverless. A auditoria confirmou que a entrega actual faz-se através de S3/R2 via `/api/media/[...key]` sem processamento intermédio.

## 2. Arquitectura Mínima (Worker Externo Drizzle/Turso)

A solução mais económica e robusta assenta num processo Node.js nativo contínuo, independente da Vercel, orquestrado pela base de dados Turso que já suporta a plataforma. Não será introduzido RabbitMQ ou SQS.

### Componentes de Processamento
1. **Fila de Trabalhos (Nova tabela `media_processing_tasks`):**
   - Regista os vídeos (MP4) recém inseridos no sistema.
   - Trata do *Lease* e do ciclo de vida atómico: `PENDING` -> `PROCESSING` -> `READY` / `FAILED`.
2. **Worker Nativo (Servidor Externo):**
   - Um script TS a correr em background num VPS.
   - Poll assíncrono via LibSQL sobre a tabela.
   - Executa o binário `ffmpeg` do Linux/Windows nativamente.

## 3. Fluxo de Processamento e Transações

1. **Upload Síncrono:** O ficheiro sobe normalmente via `/api/admin/media/route.ts` até S3/R2 e regista-se a row de `mediaAssets`. A transacção regista simultaneamente uma entrada em `media_processing_tasks`. O utilizador recebe a resposta 200 OK sem aguardar a recodificação.
2. **Descoberta:** O Worker faz poll (`WHERE status = 'PENDING' OR (status = 'PROCESSING' AND leaseExpiresAt < NOW())`). Bloqueia a tarefa por 5 minutos via `UPDATE`.
3. **Tratamento Seguro:**
   - O worker descarrega o original para a sua pasta temporária.
   - Invoca: `ffmpeg -v error -i input.mp4 -c copy -movflags +faststart output.mp4`.
   - O worker valida a existência e estrutura de `output.mp4`.
4. **Publicação Sem Colisões:** A variante é carregada para o R2 com nova key (ex: `tenantId/id-faststart.mp4`).
5. **Encerramento:** A `mediaAssets` ganha e preenche a coluna (nova) `faststartKey`. A tarefa torna-se `READY`. O Worker apaga localmente os ficheiros de disco.
6. **Delivery Fallback:** A rota `/api/media/[...key]` ou os *Players* testam se `faststartKey` está preenchido e servem preferencialmente esse; a Master inicial mantém-se intocável para recuperação futura ou download do administrador.

## 4. Segurança

- **Acesso Limitado:** O Worker utilizará uma API Key R2 segregada (com restrições de permissão ou CORS limitados apenas a read/write no prefixo dos Tenants).
- **Sem Input de Utilizador no Shell:** Os ficheiros temporários terão nomes restritos a gerar a partir de `crypto.randomUUID()`. Nunca passar o nome original ou comandos extra fornecidos pelo utilizador à *command line* do FFmpeg.
- **Tenancy:** Apenas ficheiros contidos num prefixo autenticado (o ID do tenant fornecido na DB) podem sofrer mutações. Falhas registam o erro estrito na BD limitadas a 3 `attempts`.

## 5. Avaliação Económica e Infraestrutura

O processamento com `-c copy -movflags +faststart` exige perto de zero CPU e pouquíssima RAM. Baseia-se integralmente em I/O (Download > Remux > Upload).

| Opção | Fornecedor e Configuração | Custo Mensal (aprox) | Vantagens | Desvantagens |
| :--- | :--- | :--- | :--- | :--- |
| **VPS Administrado** | **Hetzner Cloud (CX22)** – 2 vCPU, 4GB RAM, 40GB SSD | **4.50€** | Controlo total, RAM de sobra para 500MB em trânsito. Económico. | Manutenção periódica de updates e config do OS/Systemd. |
| **VPS Administrado** | **DigitalOcean Droplet** – 1 vCPU, 2GB RAM | **12.00$** | Fiabilidade de marca, boa rede interna, snapshots. | Ligeiramente mais caro. RAM justa se picos excederem limite. |
| **Worker Gerido (PaaS)** | **Render Background Worker** – 1 vCPU, 2GB RAM | **25.00$** | Zero gestão de servidor, push-to-deploy, auto-recover. | Custo desproporcional à escassez do uso (10-50 vídeos mensais). |

**Recomendação:** A Hetzner CX22 fornece a melhor elasticidade (4GB de RAM) contra eventuais corrupções ou bloqueios, sem arruinar o budget de projecto e não depende do free tier de serviços efêmeros inadequados a ficheiros multimédia longos.

## 6. Testes, Tolerância e Rollout

Para implementação, proceder à seguinte estratégia isolada:
1. Adicionar schema no Drizzle (`faststartKey` em `mediaAssets` e nova tabela `media_processing_tasks`).
2. Criar uma variável de ambiente ou *feature flag* `ENABLE_FASTSTART` para prevenir que os players em produção ou a Vercel chamem os ficheiros faststart.
3. **Casos de teste mandatórios:**
   - Terminar abruptamente o worker durante a conversão. O *Lease* da base de dados tem de garantir reaproveitamento.
   - Ficheiro MP4 gigante (> 1GB). Verificar timeout do processo.
   - Submeter ficheiro falso mascarado de `.mp4` (ex: PDF). Confirmar status `FAILED` isolado no Turso sem crash do Worker principal.
4. **Validação A/B Física:** Quando implementado o fallback no leitor PlayerAdapter, **é imperativo** realizar A/B testing num televisor Hisense físico do laboratório. O sucesso da criação do worker não autoriza a resolução prévia do Ticket `MEDIA_ERR_4` sem esta evidência.

## Conclusão de Auditoria

O estado actual (`mediaAssets`, upload síncrono para o R2) é compatível e maduro para acolher esta solução. 
**Nenhum ficheiro do projeto original foi modificado na preparação deste relatório.** Ficam identificados os objectivos e as restrições para possível acção futura de implementação.
