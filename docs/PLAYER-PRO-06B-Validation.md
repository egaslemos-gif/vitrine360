# PLAYER-PRO-06B — Validação e Preparação da Infraestrutura FastStart

## 1. Auditoria da Infraestrutura Actual

1. **Estado do Repositório:** Nenhuma alteração foi promovida para a aplicação (`src/app/api`, `src/services`, `src/db`). Os artefactos do laboratório anterior (`public/ffmpeg/`, `docs/PLAYER-PRO-06A-Worker-Plan.md`) mantêm-se isolados. O comando `git status` comprova um repositório limpo nos core files.
2. **Armazenamento de Media:** Confirmou-se em `src/services/media/index.ts` que o *Vitrine360* usa uma interface agnóstica (`MediaStorageProvider`), com suporte nativo para `R2`, `google_drive` e `local` (por omissão no ficheiro `.env.example`). O upload é realizado síncronamente via `uploadMediaAsset` em `/api/admin/media/route.ts` e a entrega ocorre pela rota `/api/media/[...key]/route.ts`.
3. **Base de Dados:** Utiliza Drizzle ORM sobre `libSQL` (`src/db/client.ts`). A base de dados opera por defeito de forma local em ficheiro, mas suporta URLs Turso (`TURSO_DATABASE_URL`). `libSQL` garante concorrência atómica através da cláusula `RETURNING` num único comando `UPDATE`, crucial para o *Lease* da fila de tarefas sem a necessidade de um *Message Broker*.
4. **Isolamento de Tenants:** O `tenantId` é propagado em todas as tabelas nucleares (ex: `mediaAssets`) e o `uploadMediaAsset` verifica integridade do *tenant* através da hash do ficheiro e da quota em `storageReservations`.

## 2. Arquitectura de Processamento

A normalização de FastStart será movida definitivamente para um Worker NodeJS autônomo (Background Worker).

1. O `/api/admin/media` invoca `uploadMediaAsset`.
2. Dentro do próprio método `uploadMediaAsset` (na mesma transação em que a Row do `mediaAssets` é criada), cria-se a tarefa em `media_processing_tasks` (Garantia Transacional forte, prevenindo dessincronização de filas).
3. O Worker consulta a BD num `setInterval` e bloqueia a tarefa. 
4. Descarrega via S3/R2 a Master file.
5. Invoca `ffmpeg` nativo com `spawn`. 
6. Faz upload da variante para `faststartKey`.
7. Actualiza as referências na base de dados.
8. As rotas de UI/Delivery entregam a `faststartKey` se existente (fallback imediato para Master caso contrário).

## 3. Esquema Drizzle (Proposta `media_processing_tasks`)

```typescript
export const mediaProcessingTasks = sqliteTable(
  "media_processing_tasks",
  {
    id: text("id").primaryKey(), // Gerado via crypto.randomUUID()
    mediaAssetId: text("media_asset_id").notNull().references(() => mediaAssets.id, { onDelete: 'cascade' }),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    status: text("status").notNull().default("PENDING"), // 'PENDING' | 'PROCESSING' | 'READY' | 'FAILED'
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    leaseOwner: text("lease_owner"), // Identificador do processo Worker
    leaseExpiresAt: integer("lease_expires_at"), // Epoch MS
    createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
    startedAt: text("started_at"),
    completedAt: text("completed_at"),
    variantKey: text("variant_key"), // Caminho de armazenamento da variante final no R2
    validationResult: text("validation_result")
  },
  (t) => [
    index("media_processing_tasks_status_idx").on(t.status),
    index("media_processing_tasks_tenant_idx").on(t.tenantId)
  ]
);

// Na tabela `mediaAssets`, adicionar:
// faststartKey: text("faststart_key")
```

## 4. Algoritmo de Aquisição Atómica e Recuperação

O LibSQL com Turso suporta transações locais. O algoritmo de *Lease* é implementado através de um único comando UPDATE que evita a *race condition* clássica:

```typescript
const leaseTimeoutMs = 5 * 60 * 1000; // 5 Minutos
const workerId = crypto.randomUUID();

const [acquiredTask] = await db.update(mediaProcessingTasks)
  .set({ 
    status: 'PROCESSING', 
    leaseOwner: workerId, 
    leaseExpiresAt: Date.now() + leaseTimeoutMs,
    attempts: sql`attempts + 1`,
    startedAt: sql`(datetime('now'))`
  })
  .where(
    and(
      // Evita o bloqueio infinito se a row atingiu MAX_ATTEMPTS
      lt(mediaProcessingTasks.attempts, 3), 
      or(
        eq(mediaProcessingTasks.status, 'PENDING'),
        and(
          eq(mediaProcessingTasks.status, 'PROCESSING'),
          lt(mediaProcessingTasks.leaseExpiresAt, Date.now()) // Timeout de segurança expirou
        )
      )
    )
  )
  .returning();
```
- **Conflitos de Inserção:** A tarefa nasce síncrona com o Asset na rota API. 
- **Tarefas Duplicadas:** Controladas pela integridade referencial `UNIQUE (media_asset_id, status)` parcial, ou confiando no `id` da `mediaAsset`.
- **Worker Crash/SIGKILL:** O *leaseExpiresAt* permite a retoma do Lease mal os 5 minutos passem e a Worker #2 consiga ler a Row.

## 5. Teste de Capacidade e Fiabilidade (Procedimento Reproduzível)

O script para aferir as capacidades será instanciado em Bash/Shell num ambiente Linux padrão para documentar os limites do Worker:

**A. Procedimento de Benchmark (100 MB e 500 MB)**
```bash
# Criar Dummies (Utilizar fallocate ou gerar vídeo via FFmpeg)
ffmpeg -f lavfi -i testsrc=duration=300:size=1920x1080:rate=30 -c:v libx264 -b:v 10M sample_100mb.mp4

# Benchmark Remux (Mede I/O, Memória RAM Max - RSS, e Tempo de Processamento)
/usr/bin/time -v ffmpeg -y -i sample_100mb.mp4 -c copy -movflags +faststart output.mp4
```
**B. Validação do Posicionamento `moov`**
```bash
# Prova irrefutável de que a optimização funcionou
ffprobe -v trace -i output.mp4 2>&1 | grep -E "type:'moov'|type:'mdat'"
# Resultado Válido: `moov` deverá aparecer ANTES de `mdat`.
```
**C. Teste de Falha e Limpeza Segura:**
1. Abortar `ffmpeg` através de `kill -9` a meio da transferência local.
2. Validar que o bloco de `catch{}` ou manipulador `process.on('exit')` executa um `fs.promises.unlink('/tmp/video-temp.mp4')`. 
3. No Storage de Cloud (S3/R2), como o upload é final e validado apenas no final, os bytes em trânsito serão destruídos, assegurando que orfãos são mínimos ou varridos pelo lifecycle.

## 6. Avaliação Económica de Worker Autónomo

Assumindo 10 a 50 ficheiros/mês de 100-500 MB (Tráfego total < 30GB/mês, Custo S3/R2 irrisório):

| Opção | Fornecedor | Especificações | Custo Estimado (s/ IVA) | Avaliação |
| :--- | :--- | :--- | :--- | :--- |
| **VPS Administrado** | Hetzner Cloud (CX22) | 2 vCPU, 4GB RAM, 40GB SSD NVMe, IPv4 Público, 20TB Tráfego | **4.50 € / mês** | Perfeito para operações FFMPEG e garante uma *baseline* de RAM para IO largo e seguro de NodeJS. Exige gestão via PM2 ou SystemD (Linux Debian/Ubuntu). |
| **VPS Administrado** | DigitalOcean (Droplet) | 1 vCPU, 2GB RAM, 50GB SSD, IPv4, 2TB Tráfego | **12.00 $ / mês** | Confiável, rede premium, MAS com apenas 2GB de RAM que limitam tarefas extra. Mais caro. |
| **Worker Gerido** | Render Background Worker (Standard) | 1 vCPU, 2GB RAM (Efémera partilhada) | **25.00 $ / mês** | Zero gestão de Servidor. O disco efémero, sendo não garantido e a custo elevado, torna a operação ineficiente. |

## 7. Critérios de Aceitação e Segurança (Isolamento)

1. **Sem Input no Shell:** `ffmpeg` será invocado com `spawn('ffmpeg', ['-i', localInputPath, ...])`. 
2. O `localInputPath` e `localOutputPath` serão UUIDs puros (ex: `/tmp/bb053f3e...mp4`). Nomes originais são proibidos para inibir command injection (`"video; rm -rf /" `).
3. **Isolamento de Tenants:** O Worker acede aos *mediaAssets* mas grava variantes APENAS usando a formatação estrita `tenantId/uuid.mp4`.
4. **Resgate:** Se o processamento for `FAILED`, o asset original em `storageKey` mantém-se activo e a plataforma prossegue (com degradação pontual em TVS não suportados) mas as webviews, Safari, Chrome e Firefox funcionarão perfeitos. 

## 8. Lista Exacta de Ficheiros a Alterar na Implementação

Nesta fase preparatória (06B) não foram editados ficheiros core. Na Fase 06C/Implementação:

1. `src/db/schema.ts` (Adicionar `mediaProcessingTasks` e alterar `mediaAssets`).
2. `src/db/migrations/*` (Gerar migração Drizzle Push/Generate).
3. `src/services/contents.ts` (Alterar `uploadMediaAsset` para criar a row da tarefa).
4. `src/app/api/media/[...key]/route.ts` (Servir a `faststartKey` em preferência à Master).
5. `src/features/contents/content-preview-types.ts` / `getContentForPreview` (Para reflectir a URL preferencial se aplicável).
6. **Novo Ficheiro:** `scripts/faststart-worker.ts` ou `worker/index.ts` (Código do daemon Background FFmpeg).
7. Modificar `.env.example` para referenciar o comando do worker.
