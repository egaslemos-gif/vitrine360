# PRD Mestre — Vitrine360

| Campo | Valor |
|-------|--------|
| **Produto** | Vitrine360 — Plataforma SaaS de Digital Signage & Mídia DOOH |
| **Versão do documento** | 1.0.0 |
| **Data** | 2026-10-16 |
| **Estado do produto** | Validação em campo (telas reais / hardware) + fundação SaaS Multi-Tenant |
| **Audiência** | Product, Engineering, Ops, Comercial, Parceiros de implantação |
| **Classificação** | Documento mestre — fonte de verdade de requisitos até release comercial |

---

## Índice

1. [Resumo Executivo & Visão do Produto SaaS](#1-resumo-executivo--visão-do-produto-saas)
2. [Casos de Uso & Perfis de Utilizador](#2-casos-de-uso--perfis-de-utilizador)
3. [Arquitetura do Player](#3-arquitetura-do-player)
4. [Painel de Gestão Web](#4-painel-de-gestão-web)
5. [Especificação do Esquema do Banco de Dados SQL](#5-especificação-do-esquema-do-banco-de-dados-sql)
6. [Contrato de APIs](#6-contrato-de-apis)
7. [Requisitos Não-Funcionais](#7-requisitos-não-funcionais)
8. [Roadmap de Implementação de Recursos SaaS](#8-roadmap-de-implementação-de-recursos-saas)
9. [Anexos](#9-anexos)

---

## 1. Resumo Executivo & Visão do Produto SaaS

### 1.1 Problema

Operadores de espaços comerciais, redes de retalho, clínicas, campus e redes DOOH precisam:

- Controlar dezenas a milhares de ecrãs a partir de um único painel.
- Manter **playback contínuo** mesmo com falhas de rede (sinalização não pode “ficar branca”).
- Garantir **isolamento multi-tenant** (agências, marcas, gestores de espaço).
- Provar exibição de anúncios (**Proof of Play**) para faturação e compliance.
- Operar hardware heterogéneo: Android TV Box → HDMI, Smart TVs (Sraf/NetRange), browsers kiosk.

### 1.2 Solução

**Vitrine360** é uma plataforma **SaaS Multi-Tenant** de Digital Signage / DOOH composta por:

| Camada | Função |
|--------|--------|
| **Painel Web (`/admin`)** | Gestão de conteúdos, playlists, agendamento, dispositivos, utilizadores, monitorização |
| **Player Runtime (`/player`, `/tv.html`)** | Appliance de playback Passive Offline-First (PWA) |
| **Device API** | Pareamento, sync incremental, heartbeat, comandos remotos |
| **Control Plane** | Tenants, memberships, platform assignments, planos/entitlements |
| **Media Plane** | Upload → object storage (R2/local) → checksum → distribuição via manifest |

### 1.3 Visão de produto (12–24 meses)

> Tornar-se a plataforma de referência para redes de ecrãs em mercados emergentes e mid-market, com **offline-first de classe industrial**, **multi-tenancy comercial**, **Proof of Play auditável** e **autosserviço de anúncios** para anunciantes.

**North Star Metrics (alvo comercial):**

| Métrica | Definição | Alvo inicial |
|---------|-----------|--------------|
| Screen Uptime | % tempo ONLINE + PLAYING vs janela operacional | ≥ 99% em rede piloto |
| Time-to-Pair | Minutos do unbox ao primeiro conteúdo | ≤ 10 min |
| Sync Lag | Tempo entre publish no admin e playback no ecrã (online) | ≤ 60 s (p95) |
| Offline Continuity | Playback após cold boot sem rede | Sem ecrã branco permanente |
| Tenant Isolation | IDOR / cross-tenant leaks | Zero incidentes |

### 1.4 Estado atual (honesto — Out 2026)

O produto encontra-se em **fase de testes com telas reais e hardware em campo**, com fundação de software **sólida** e gaps comerciais ainda abertos.

| Domínio | Estado | Notas |
|---------|--------|-------|
| Stack (Next.js + Turso + Drizzle + Vercel) | ✅ Produção | Deploy: `vitrine360-psi.vercel.app` |
| Multi-tenant + memberships + Google OAuth | ✅ Implementado | Validação produção parcial |
| Devices / pairing / heartbeat / presence | ✅ Implementado | Token Bearer no player |
| Conteúdos, media, playlists, schedules | ✅ Implementado | Tipos: IMAGE, VIDEO, AUDIO, TEXT, NOTICE, EVENT, NEWS, QR_CODE, CLOCK, EXPERIENCE |
| Offline-first (IDB + SW + atomic swap) | ✅ Software PASS | HDMI físico / soak longo: validação em curso |
| Passive Runtime | ✅ Implementado | Interactive Runtime: diferido |
| Entitlements / Plans schema | ✅ Schema + domínio | Enforcement progressivo; billing: não iniciado |
| Platform control plane (suspend/reactivate tenants) | ✅ Parcial | APIs `/api/platform/*` |
| Proof of Play | ❌ Não persistido | Telemetria observational no heartbeat; PoP formal no roadmap |
| Billing / Stripe | ❌ Fora de escopo atual | Horizon E |
| Autosserviço de anunciantes | ❌ Não iniciado | Requer papéis comerciais + campanhas |
| WebSocket tempo-real | ❌ Não | Comandos via HTTP poll (`device_command_inbox`) |
| FastStart MP4 Worker | 🔬 Lab validado | Bloqueado até A/B em Hisense (`MEDIA_ERR_4`) |

### 1.5 Princípios de arquitetura (não negociáveis)

1. **Offline-First no Player** — boot e playback nunca bloqueiam por rede.
2. **Tenant Isolation** — toda query org-scoped filtra por `tenant_id` / membership activa.
3. **RBAC ≠ Entitlements** — permissões de papel ≠ quotas/planos comerciais.
4. **Device tokens ≠ Admin sessions** — superfícies de API totalmente separadas.
5. **Atomic Sync** — activação de manifest só após download + checksum; falha → manter CURRENT.
6. **Observabilidade sem autoridade** — telemetry/heartbeat nunca autoriza comandos.
7. **Hardware honesty** — software PASS ≠ certificação HDMI; evidência física é gate.

### 1.6 Stack de referência (AS-IS)

```
┌─────────────────────────────────────────────────────────────┐
│  Admin (Browser)     Player (TV / Box / Kiosk Browser)       │
│  Session JWT         Device Bearer Token + IndexedDB         │
└──────────┬──────────────────────┬────────────────────────────┘
           │                      │
           ▼                      ▼
┌──────────────────┐    ┌──────────────────────┐
│  /api/admin/*    │    │  /api/device/*       │
│  /api/auth/*     │    │  bootstrap, sync,    │
│  /api/workspaces │    │  heartbeat, media,   │
│  /api/platform/* │    │  commands            │
└──────────┬───────┘    └──────────┬───────────┘
           │                       │
           └───────────┬───────────┘
                       ▼
           ┌───────────────────────┐
           │  Next.js App Router   │
           │  (Vercel Serverless)  │
           └───────────┬───────────┘
                       │
         ┌─────────────┼─────────────┐
         ▼             ▼             ▼
   ┌──────────┐  ┌──────────┐  ┌──────────┐
   │ Turso    │  │ R2 /     │  │ (futuro) │
   │ SQLite   │  │ Local FS │  │ Workers  │
   └──────────┘  └──────────┘  └──────────┘
```

---

## 2. Casos de Uso & Perfis de Utilizador

### 2.1 Personas comerciais (alvo SaaS)

O produto mapeia **três personas comerciais** sobre o modelo técnico de **Platform Assignments** + **Tenant Memberships**.

| Persona comercial | Quem é | Job-to-be-done | Mapeamento técnico |
|-------------------|--------|----------------|--------------------|
| **Super Admin (Platform)** | Operador Vitrine360 / MSP | Operar a plataforma, tenants, planos, suporte L2 | `platform_assignments` (control plane global) |
| **Gestor de Espaço (Tenant Admin)** | Donos de rede, facility managers, retalho | Parear ecrãs, publicar playlists, agendar, monitorizar uptime | Membership `ADMIN` / `SUPER_ADMIN` (tenant) ou `OPERATOR` para campo |
| **Anunciante (Advertiser)** | Marcas / agências que compram inventário | Submeter criativos, ver inventário, campanhas, Proof of Play | Papel futuro `ADVERTISER` (membership) + portal autosserviço |

> **Nota de transição:** Hoje os papéis tenant são `SUPER_ADMIN | ADMIN | EDITOR | OPERATOR | VIEWER`. O papel `ADVERTISER` e o portal de autosserviço estão no Roadmap (§8). Até lá, anunciantes operam via Gestor de Espaço / EDITOR.

### 2.2 Matriz RBAC actual (tenant)

| Permissão | SUPER_ADMIN | ADMIN | EDITOR | OPERATOR | VIEWER | ADVERTISER* |
|-----------|:-----------:|:-----:|:------:|:--------:|:------:|:-----------:|
| `manage_users` | ✓ | ✓ | — | — | — | — |
| `manage_devices` | ✓ | ✓ | — | ✓ | — | — |
| `manage_contents` | ✓ | ✓ | ✓ | — | — | ✓ (próprios) |
| `manage_playlists` | ✓ | ✓ | ✓ | ✓ | — | — |
| `manage_schedules` | ✓ | ✓ | ✓ | ✓ | — | — |
| `view_logs` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ (PoP) |
| `view_dashboard` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `manage_campaigns`* | — | ✓ | — | — | — | ✓ |
| `view_billing`* | ✓ | ✓ | — | — | — | ✓ |

\* = requisito **alvo**; ainda não no enum `PERMISSIONS`.

### 2.3 Casos de uso — Super Admin (Platform)

| ID | Caso de uso | Prioridade | Estado |
|----|-------------|------------|--------|
| SA-01 | Listar / inspeccionar tenants | P0 | ✅ API parcial |
| SA-02 | Suspender / reactivar tenant | P0 | ✅ `/suspend`, `/reactivate` |
| SA-03 | Atribuir plano (entitlement binding) | P0 | 🔶 Schema; UI/enforcement parcial |
| SA-04 | Impersonation / support session (auditada) | P1 | ❌ |
| SA-05 | Ver métricas cross-tenant (uptime, storage, screens) | P1 | ❌ |
| SA-06 | Gerir catálogo de Plans & EntitlementDefinitions | P1 | 🔶 Domínio |
| SA-07 | Feature flags por tenant / cohort | P2 | 🔶 Flags pontuais |

### 2.4 Casos de uso — Gestor de Espaço

| ID | Caso de uso | Prioridade | Estado |
|----|-------------|------------|--------|
| GS-01 | Login (password / Google) + workspace switch | P0 | ✅ |
| GS-02 | Parear ecrã (código de activação) | P0 | ✅ |
| GS-03 | Upload de media (IMAGE/VIDEO/AUDIO) com quota | P0 | ✅ upload; quota parcial |
| GS-04 | Criar conteúdos tipados + preview | P0 | ✅ |
| GS-05 | Montar playlist (ordem, duração, transição, fit) | P0 | ✅ |
| GS-06 | Agendar (dias/horas, prioridade NORMAL/HIGH/EMERGENCY) | P0 | ✅ |
| GS-07 | Atribuir playlist a device / grupo / ALL | P0 | ✅ `schedule_targets` |
| GS-08 | Monitorizar presença ONLINE/OFFLINE + last_seen | P0 | ✅ |
| GS-09 | Comando remoto (reload, sync, policy) | P1 | ✅ inbox HTTP |
| GS-10 | Grupos de dispositivos | P1 | ✅ |
| GS-11 | Auditoria de actividade | P1 | ✅ `activity_logs` |
| GS-12 | Convidar membros (INVITED → accept) | P1 | 🔶 status existe; UI accept ❌ |
| GS-13 | Ver Proof of Play por ecrã/período | P0 comercial | ❌ |
| GS-14 | Alertas (ecrã offline > N min) | P1 | ❌ |

### 2.5 Casos de uso — Anunciante

| ID | Caso de uso | Prioridade | Estado |
|----|-------------|------------|--------|
| AN-01 | Self-signup / convite para workspace de inventário | P1 | ❌ |
| AN-02 | Upload de criativos com guidelines (codec, ratio, duração) | P0 | ❌ (portal) |
| AN-03 | Submeter campanha a inventário (locais / slots) | P0 | ❌ |
| AN-04 | Aprovar / rejeitar (fluxo Gestor) | P0 | ❌ |
| AN-05 | Dashboard de impressões (PoP agregadas) | P0 | ❌ |
| AN-06 | Export CSV/PDF de Proof of Play | P1 | ❌ |
| AN-07 | Billing self-serve (créditos / CPM / flat) | P2 | ❌ |

### 2.6 Fluxos críticos end-to-end

#### Fluxo A — First screen online (DoD de campo)

```
1. Unbox Android TV Box → HDMI → TV
2. Abrir https://<prod>/player  (secure context obrigatório)
3. Player POST /api/device/bootstrap → activation_code (PENDING)
4. Admin /admin/devices → introduzir código → pair → ACTIVE + device_token
5. Player recebe token → IndexedDB → GET sync/manifest → cache assets
6. Playback inicia; heartbeat periódico
7. Desligar rede → cold reboot → SW + IDB → CONTINUA playback
```

#### Fluxo B — Publish & Sync

```
Admin edita playlist → version++ → device.manifest_version / effective_playback_key
Player heartbeat / poll sync → delta → download assets novos → checksum
Atomic: NEXT_MANIFEST → swap CURRENT → GC assets órfãos
```

#### Fluxo C — Emergência

```
Schedule priority=EMERGENCY → effective playback resolve EMERGENCY
Sync força refresh → player interrompe playlist corrente
```

---

## 3. Arquitetura do Player

### 3.1 Objectivos

| Objectivo | Requisito |
|----------|-----------|
| Continuidade | Nunca ecrã branco permanente |
| Offline-first | Boot → cache local → PLAY; rede é optimização |
| Heterogeneidade | React `/player` (moderno) + `/tv.html` (Smart TV frágil) |
| Passive | Autoplay sem interação do espectador |
| Observabilidade | Heartbeat + diagnostics + playback observation |
| Recuperação | Auto-recovery de media errors, sync parcial, SW wake |

### 3.2 Runtime model (ADR-006)

```
Vitrine360 Player Runtime
 ├── Passive Runtime     ← IMPLEMENTADO (default)
 └── Interactive Runtime ← DIFERIDO (touch / QR / hybrid)
```

Campos no device:

- `display_type`: `TV | TOUCH_DISPLAY | LED | KIOSK` (default `TV`)
- `interaction_mode`: `PASSIVE | TOUCH | QR | HYBRID` (default `PASSIVE`)

### 3.3 Camadas do Player

```
┌──────────────────────────────────────────────┐
│  Presentation: DisplayEngine / PlaybackChrome │
│  (transitions, fit modes, clock, text, media) │
├──────────────────────────────────────────────┤
│  Playback Controller (generation, cursor)     │
├──────────────────────────────────────────────┤
│  Sync Engine (poll, delta, atomic activate)   │
├──────────────────────────────────────────────┤
│  Cache: IndexedDB + Cache API + SW            │
│  CURRENT_MANIFEST / NEXT_MANIFEST / blobs     │
├──────────────────────────────────────────────┤
│  Device Session (token, pairing, config)      │
├──────────────────────────────────────────────┤
│  Heartbeat + Runtime Diagnostics              │
└──────────────────────────────────────────────┘
```

### 3.4 Offline-First & Caching

#### 3.4.1 Storage local

| Store | Conteúdo |
|-------|----------|
| **IndexedDB** | Manifest CURRENT/NEXT, metadata de assets, blobs (quando cabem), device token/session |
| **Cache API / SW** | Shell do player (`/_next` network-first), `/v360-offline.html`, boot script |
| **localStorage** | Config leve (orientação, preferências de runtime) — não secrets admin |

#### 3.4.2 Política de media

- Assets pequenos/médios: download + checksum SHA-256 → IDB.
- Assets grandes: **stream por URL** (evitar OOM em TV low-end); offline limitado.
- Deduplicação por checksum no tenant (server) + GC local de órfãos.

#### 3.4.3 Activação atómica

```
1. Download delta assets
2. Validate checksums
3. Persist NEXT_MANIFEST
4. Prepare renderers
5. Atomic swap: CURRENT ← NEXT
6. GC obsolete assets
```

**Regra de ouro:** falha em qualquer passo → **manter CURRENT_MANIFEST**. Nunca activação parcial.

#### 3.4.4 Empty / error UX

| Condição | UX |
|----------|-----|
| Sem manifest | Full-screen `NO CONTENT AVAILABLE` (nunca branco) |
| Media decode error | Skip item + log diagnostic; continuar playlist |
| SW ainda a acordar | Breve blank aceite (KNOWN LIMITATION); recovery < ~25s |
| Smart TV sem SW/IDB | Path `/tv.html` (static); offline cold não suportado |

### 3.5 Heartbeat

**Endpoint:** `POST /api/device/heartbeat`  
**Auth:** `Authorization: Bearer <device_token>`  
**Janela offline (default):** `heartbeat_offline_after_ms = 90_000`

#### Payload (contrato actual + extensões)

```json
{
  "timestamp": "2026-10-16T09:00:00.000Z",
  "playerVersion": "0.1.x",
  "playlistId": "…",
  "contentId": "…",
  "playerState": "PLAYING",
  "resolution": "1920x1080",
  "sessionId": "sess-…",
  "runtimeState": {
    "isPlaying": true,
    "currentContentId": "…",
    "currentManifestVersion": 42,
    "syncState": "IDLE",
    "networkState": "ONLINE",
    "orientationActual": "landscape",
    "fullscreenStatus": "ACTIVE"
  },
  "playback": {
    "status": "PLAYING",
    "contentId": "…",
    "contentType": "VIDEO",
    "playlistId": "…",
    "playlistItemId": "…",
    "generation": 7,
    "positionMs": 1200,
    "durationMs": 5055,
    "errorCode": null,
    "observedAt": "…"
  },
  "diagnostics": [
    { "code": "MEDIA_ERR_4", "severity": "ERROR", "message": "…" }
  ],
  "policy": {
    "policySource": "DEVICE",
    "resolved": {}
  }
}
```

**Efeitos server-side:**

- Actualiza `devices.last_seen_at`, `player_state`, resolução, software_version.
- Presença UI = `ONLINE` se `now - last_seen_at < window`.
- Telemetria é **observational** — nunca concede autoridade de comando.

### 3.6 Auto-Recovery

| Falha | Estratégia |
|-------|------------|
| Rede intermitente | Continuar CURRENT; retry sync com backoff |
| Sync parcial | Abortar NEXT; manter CURRENT |
| Media error (incl. Hisense `MEDIA_ERR_4`) | Skip + diagnostic; FastStart worker (lab) como mitigação futura |
| Token expirado | Re-pair / bootstrap controlado; não loop infinito |
| SW kill / Chrome force-stop | Offline boot via SW + IDB |
| Comando remoto stuck | Lease TTL no `device_command_inbox`; reclaim |
| Manifest órfão / item inválido | Filtrar items; nunca crashar DisplayEngine |

### 3.7 Pareamento (Device Lifecycle)

```
PENDING ──pair──► ACTIVE ──admin──► DISABLED
                      │
                      └── heartbeat window ──► derived ONLINE | OFFLINE
```

1. Player `POST /api/device/bootstrap` (ou pair/start) → código curto + expiração.
2. Admin `POST` pair com nome/localização → `ACTIVE` + `device_token` (hash armazenado).
3. Player guarda token em IndexedDB — **nunca** credenciais admin.

### 3.8 Comandos remotos (AS-IS: HTTP poll)

Tabela `device_command_inbox`: estados `QUEUED → CLAIMED → ACK/FAILED`, com lease e idempotência por `commandId`.

**Alvo futuro:** canal WebSocket / SSE opcional para latência < 5s, mantendo poll como fallback offline-friendly.

### 3.9 Paths de runtime por hardware

| Hardware | Path recomendado | Offline SW/IDB | Notas |
|----------|------------------|----------------|-------|
| Android TV Box + Chrome/kiosk | `/player` | ✅ | Path principal |
| Smart TV Sraf / NetRange | `/tv.html` | ❌ | Static; hang known em React |
| Emulador / lab | `/player` + `adb reverse` | ✅ | Secure context |

---

## 4. Painel de Gestão Web

### 4.1 Superfície

Base: `/admin/*` com shell desktop + mobile drawer, RBAC na navegação (APIs são autoridade).

| Área | Rota | Função |
|------|------|--------|
| Dashboard | `/admin` | Stats de devices, conteúdos, presença |
| Dispositivos | `/admin/devices` | Lista, pair, detalhe, comandos, assign |
| Grupos | `/admin/device-groups` | Bulk targeting |
| Conteúdos | `/admin/contents` | CRUD tipado + preview |
| Media Library | `/admin/media` | Upload, dedupe, storage |
| Playlists | `/admin/playlists` | Itens, ordem, preview fiel |
| Agendamento | `/admin/schedules` | Janelas + prioridades + targets |
| Utilizadores | `/admin/users` | Memberships do workspace |
| Logs | `/admin/logs` | Activity audit |
| Settings / Workspace | `/admin/settings` | Preferências tenant |
| Login | `/admin/login` | Password + Google |

### 4.2 Playlists

**Requisitos funcionais:**

- CRUD com `version` incremental em mudanças estruturais.
- Items: `content_id`, `position`, `duration_override_ms`, `active`, `transition` (`fade|slide-left|zoom|cut`), `fit_mode`.
- Preview temporal fiel (TEXT/IMAGE/VIDEO) no admin.
- Atribuição via schedules/targets (device, group, ALL) — `device_assignments` marcado deprecated.

**Regras:**

- Playlist vazia não deve crashar player → empty state.
- Item com content INACTIVE / expirado (`valid_from`/`valid_to`) filtrado no manifest builder.

### 4.3 Agendamento

| Campo | Semântica |
|-------|-----------|
| `start_at` / `end_at` | Janela absoluta |
| `days_of_week` | Array 0–6 |
| `start_time` / `end_time` | Relógio local do device/tenant timezone |
| `priority` | `NORMAL \| HIGH \| EMERGENCY` |
| `schedule_targets` | `ALL \| GROUP \| DEVICE` |

**Resolução de effective playback:**

1. EMERGENCY activo no target → preempt.
2. HIGH > NORMAL por overlap.
3. Fallback: `devices.current_playlist_id` / default playlist.
4. Mudança wall-clock reflectida via `effective_playback_key` (sem bump manual).

### 4.4 Monitorização de Telas

**AS-IS:**

- Lista de devices com status persistido + presença derivada.
- `last_seen_at`, `player_state`, resolução, software_version.
- Heartbeat com `runtimeState` / `playback` / `diagnostics` para detalhe.

**TO-BE (SaaS comercial):**

| Capacidade | Descrição | Prioridade |
|------------|-----------|------------|
| Live map / grid | Cards ONLINE/PLAYING/OFFLINE com thumbnail last frame (opcional) | P1 |
| Alertas | Webhook/email se OFFLINE > N minutos | P1 |
| PoP timeline | Impressões por content/device | P0 |
| Health score | Sync lag, error rate, storage pressure | P2 |
| Remote screenshot | Opt-in, privacy-gated | P2 |

### 4.5 Autenticação & Workspaces

- Cookie HttpOnly `v360_session` (HS256, 12h).
- Claims: `sub`, `email`, `role`, `tenantId` = `activeTenantId`.
- Google OAuth PKCE + state + nonce.
- `GET /api/workspaces` + `POST /api/workspaces/switch`.
- Memberships `ACTIVE|INVITED|SUSPENDED` — só ACTIVE entra.

---

## 5. Especificação do Esquema do Banco de Dados SQL

Motor: **SQLite (Turso)** via **Drizzle ORM**. IDs: UUID texto. Timestamps: ISO text (preferido).

### 5.1 Diagrama lógico Multi-Tenant

```
tenants ─┬─ memberships ── users ── user_identities
         │                    └── platform_assignments (GLOBAL)
         ├─ devices ── device_group_members ── device_groups
         │      └── device_command_inbox
         ├─ media_assets ── content_assets ── contents
         ├─ playlists ── playlist_items
         ├─ schedules ── schedule_targets
         ├─ activity_logs
         ├─ tenant_plans ── plans ── plan_entitlements ── entitlement_definitions
         ├─ storage_reservations
         └─ proof_of_play_events          ← TO-BE
```

### 5.2 Tabelas AS-IS (resumo canónico)

#### Control plane / Identity

```sql
-- tenants
id, name, slug UNIQUE, timezone DEFAULT 'UTC', status DEFAULT 'ACTIVE',
created_at, updated_at

-- users (tenantId LEGACY / transitional)
id, email, name, password_hash, role, tenant_id, created_at, updated_at
UNIQUE(tenant_id, email)

-- memberships (source of truth RBAC)
id, user_id, tenant_id, role, status DEFAULT 'ACTIVE', created_at, updated_at
UNIQUE(user_id, tenant_id)

-- user_identities
id, user_id, provider, provider_account_id, email, created_at, updated_at
UNIQUE(provider, provider_account_id)

-- platform_assignments (GLOBAL — sem tenant_id)
id, user_id, role, status, created_by_user_id, created_at, updated_at
UNIQUE(user_id, role)
```

#### Screens / Devices

```sql
-- devices
id, device_code, name, location, description,
status DEFAULT 'PENDING',          -- PENDING|ACTIVE|OFFLINE|DISABLED
activation_code, activation_expires_at,
pairing_client_id, pairing_secret_hash,
device_token_hash, device_token_expires_at,
current_playlist_id, software_version, screen_resolution,
orientation DEFAULT 'landscape',
display_type DEFAULT 'TV',
interaction_mode DEFAULT 'PASSIVE',
timezone, last_seen_at,
manifest_version INT DEFAULT 0,
effective_playback_key,
player_state,                      -- JSON text
tenant_id → tenants,
created_at, updated_at
UNIQUE(tenant_id, device_code)

-- device_groups / device_group_members
-- device_command_inbox (comandos remotos com lease)
```

#### Media & Contents

```sql
-- media_assets
id, file_name, mime_type, file_size,
storage_provider, storage_key, url,
width, height, duration_ms, checksum,
tenant_id, created_at
UNIQUE(tenant_id, checksum)

-- contents
id, type, title, description, status,
payload JSON, duration_ms, version,
valid_from, valid_to, tenant_id, created_at, updated_at

-- content_assets (content_id, media_asset_id, role)
```

#### Playlists & Schedules

```sql
-- playlists
id, name, description, version, status, tenant_id, created_at, updated_at

-- playlist_items
id, playlist_id, content_id, position,
duration_override_ms, active, transition, fit_mode

-- schedules
id, name, playlist_id?, content_id?,
start_at, end_at, days_of_week, start_time, end_time,
priority DEFAULT 'NORMAL', active, tenant_id, …

-- schedule_targets
id, schedule_id, target_type,  -- ALL|GROUP|DEVICE
target_id?, created_at
```

#### Commercial foundation (sem billing)

```sql
entitlement_definitions (key, value_type, enforcement_type, …)
plans (key, name, …)
plan_entitlements (plan_id, entitlement_definition_id, value)
tenant_plans (tenant_id, plan_id, status, starts_at, ends_at)
storage_reservations (tenant_id, operation_id, expected_bytes, status, …)
```

#### Audit / Settings

```sql
activity_logs (user_id?, tenant_id?, action, resource, resource_id?, ip?, metadata, created_at)
system_settings (key PK, value JSON, updated_at)  -- ainda global
```

### 5.3 TO-BE — Proof of Play (obrigatório para SaaS DOOH)

Nova tabela (migração dedicada):

```sql
CREATE TABLE proof_of_play_events (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  device_id     TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  content_id    TEXT REFERENCES contents(id) ON DELETE SET NULL,
  playlist_id   TEXT REFERENCES playlists(id) ON DELETE SET NULL,
  playlist_item_id TEXT,
  schedule_id   TEXT,
  campaign_id   TEXT,                    -- futuro
  media_asset_id TEXT,
  started_at    TEXT NOT NULL,            -- ISO
  ended_at      TEXT,                    -- ISO; null se incompleto
  duration_ms   INTEGER,
  expected_duration_ms INTEGER,
  completion_ratio REAL,                 -- 0..1
  status        TEXT NOT NULL,           -- PLAYED|PARTIAL|SKIPPED|ERROR
  error_code    TEXT,
  manifest_version INTEGER,
  player_version TEXT,
  session_id    TEXT,
  checksum      TEXT,                    -- integridade do evento
  raw_observation TEXT DEFAULT '{}',     -- JSON compacto
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX pop_tenant_started_idx ON proof_of_play_events(tenant_id, started_at);
CREATE INDEX pop_device_started_idx ON proof_of_play_events(device_id, started_at);
CREATE INDEX pop_content_started_idx ON proof_of_play_events(content_id, started_at);
CREATE INDEX pop_campaign_idx ON proof_of_play_events(campaign_id);
```

**Regras PoP:**

1. Player emite eventos em batch (`POST /api/device/pop`) com retry offline (fila IDB).
2. Server valida device token + tenant do device; rejeita spoof cross-tenant.
3. Deduplicação por `(device_id, session_id, playlist_item_id, started_at)`.
4. Agregações diárias (materializadas) para dashboards/billing — tabela `proof_of_play_daily` (fase 2).

### 5.4 TO-BE — Extensões comerciais

| Tabela | Propósito |
|--------|-----------|
| `campaigns` | Planeamento de distribuição (≠ rename de playlist) |
| `campaign_creatives` | Ligação anunciante → contents |
| `inventory_slots` | Inventário vendável (device/group × time window) |
| `advertiser_accounts` | Perfil comercial ligado a membership |
| `invoices` / `subscription_items` | Billing (Stripe refs) — Horizon E |
| `tenant_entitlement_overrides` | Overrides pontuais (já previsto nos ADRs) |

### 5.5 Regras de isolamento

1. Toda entidade org-scoped **exige** `tenant_id NOT NULL`.
2. Device API resolve tenant **pelo device autenticado**, nunca por body.
3. Admin API usa `session.activeTenantId` validado contra membership ACTIVE.
4. Platform APIs exigem `platform_assignments` — não membership tenant.
5. Testes de isolamento tenant A ≠ B são gate de regressão (`npm test`).

---

## 6. Contrato de APIs

Duas superfícies. **Device tokens nunca acedem rotas admin.**

### 6.1 Auth & Workspaces

| Método | Endpoint | Auth | Descrição |
|--------|----------|------|-----------|
| POST | `/api/auth/login` | — | Password → `v360_session` |
| DELETE | `/api/auth/login` | Session | Logout |
| GET | `/api/auth/google` | — | Inicia OAuth PKCE |
| GET | `/api/auth/google/callback` | — | Callback Google |
| GET | `/api/workspaces` | Session | Memberships ACTIVE |
| POST | `/api/workspaces/switch` | Session | Troca `activeTenantId` |

### 6.2 Admin REST (`/api/admin/*`)

Auth: cookie session + `requireSession(permission?)`.

| Área | Endpoints | Notas |
|------|-----------|-------|
| Devices | `GET/POST /devices`, `GET/PATCH /devices/:id`, `POST …/pair`, `POST …/assign`, `GET …/presence`, `POST …/commands` | Pairing admin |
| Device groups | `GET/POST /device-groups` | Membros |
| Contents | `GET/POST /contents`, `GET/PATCH/DELETE /contents/:id`, `POST …/duplicate` | Validação Zod por tipo |
| Media | `GET/POST /media`, `POST /media/prepare`, `POST /media/complete`, `DELETE /media/:id`, `POST /media/deduplicate` | Upload multipart / R2 |
| Playlists | `GET/POST /playlists`, `GET/PATCH/DELETE /playlists/:id` | Version bump |
| Schedules | `GET/POST /schedules`, `PATCH/DELETE /schedules/:id` | Targets embutidos |
| Dashboard | `GET /dashboard` | Stats |
| Users | `GET/POST /users` | Membership-scoped |
| Workspace | `GET/PATCH /workspace` | Settings tenant |
| Logs | via services / página | `activity_logs` |

### 6.3 Device REST (`/api/device/*`)

Auth: `Authorization: Bearer <device_token>` (excepto bootstrap inicial).

| Método | Endpoint | Descrição |
|--------|----------|-----------|
| POST | `/bootstrap` | Registo / troca activation_code → token |
| POST | `/heartbeat` | Presença + telemetria |
| GET | `/manifest` | Manifest corrente (+ version) |
| GET | `/sync?version=N` | Delta incremental |
| GET | `/media/:assetId` | Proxy/autorização de media |
| GET | `/commands` | Poll inbox |
| POST | `/commands/:commandId/ack` | ACK resultado |
| POST | `/experience/admit` | Admissão sandbox Experience |

#### Sync response (shape conceptual)

```json
{
  "manifestVersion": 42,
  "changed": true,
  "playlist": { "id": "…", "version": 7, "items": [/* … */] },
  "assets": [
    {
      "id": "asset-1",
      "checksum": "sha256:…",
      "url": "https://…",
      "mimeType": "video/mp4",
      "byteSize": 1128375
    }
  ],
  "schedules": [],
  "effectivePlaybackKey": "schedule|pl-…|sched-…||HIGH"
}
```

Cliente com `version == server` → payload mínimo / 304 semantics.

#### Rate limits (AS-IS: in-memory)

| Rota | Limite típico |
|------|---------------|
| login | restritivo |
| bootstrap | restritivo |
| sync | ~120 / 60s |
| media | por IP/device |

**TO-BE:** rate limit distribuído (Redis/Upstash) antes de exposição pública massiva.

### 6.4 Platform API (`/api/platform/*`)

| Método | Endpoint | Descrição |
|--------|----------|-----------|
| GET | `/tenants` | Lista tenants |
| GET/PATCH | `/tenants/:tenantId` | Detalhe / update |
| POST | `/tenants/:tenantId/suspend` | Suspender |
| POST | `/tenants/:tenantId/reactivate` | Reactivar |

### 6.5 WebSocket / Realtime (TO-BE)

**Estado actual:** sem WebSocket; comandos via HTTP poll.

**Contrato alvo:**

```
URL: wss://<host>/api/device/ws
Auth: Bearer device_token (query ou first message)
```

| Evento (server→device) | Payload | Semântica |
|------------------------|---------|-----------|
| `manifest.invalidate` | `{ version }` | Forçar sync |
| `command.push` | `{ commandId, type, payload, expiresAt }` | Entrega low-latency |
| `policy.update` | `{ policy }` | Runtime policy |
| `ping` | `{ t }` | Keepalive |

| Evento (device→server) | Payload |
|------------------------|---------|
| `heartbeat` | subset do body REST |
| `command.ack` | `{ commandId, status, reason }` |
| `pop.batch` | `{ events: ProofOfPlay[] }` |
| `pong` | `{ t }` |

**Requisitos:**

- Fallback automático para REST poll se WS falhar.
- Idempotência de comandos (`commandId`).
- Sem fan-out cross-tenant; room = `tenantId:deviceId`.
- Em Vercel: preferir solução compatível (ex.: PartyKit / Cloudflare Durable Objects / serviço WS dedicado) — **não** assumir WS longo em serverless puro sem adapter.

### 6.6 Proof of Play API (TO-BE)

| Método | Endpoint | Auth | Descrição |
|--------|----------|------|-----------|
| POST | `/api/device/pop` | Device | Batch de eventos (max N, gzip) |
| GET | `/api/admin/pop` | Session | Query filtrada (device, content, range) |
| GET | `/api/admin/pop/export` | Session | CSV/PDF |
| GET | `/api/advertiser/pop` | Session ADVERTISER | Só campanhas próprias |

### 6.7 Media access

- Player obtém media via URLs autorizadas / proxy `/api/device/media/:assetId` ou `/api/media/[...key]` com checks de ownership.
- MIME allowlist + size limits server-side.
- Storage prefix obrigatório por `tenant_id`.

---

## 7. Requisitos Não-Funcionais

### 7.1 Segurança

| ID | Requisito | Prioridade | Estado |
|----|-----------|------------|--------|
| SEC-01 | Separação Admin session vs Device token | P0 | ✅ |
| SEC-02 | Isolamento tenant em todas as queries | P0 | ✅ + testes |
| SEC-03 | Cookies HttpOnly, Secure, SameSite=Lax | P0 | ✅ |
| SEC-04 | OAuth PKCE + state + nonce; `email_verified` | P0 | ✅ |
| SEC-05 | Password bcrypt; sem secrets no client | P0 | ✅ |
| SEC-06 | Rate limit pairing/login/sync | P0 | ✅ in-memory |
| SEC-07 | Upload MIME allowlist + size + checksum | P0 | ✅ |
| SEC-08 | Experience sandbox / admit gates | P1 | 🔶 |
| SEC-09 | Rate limit distribuído multi-instance | P0 pré-GA | ❌ |
| SEC-10 | Page-level authz alinhada com API | P1 | 🔶 nav only |
| SEC-11 | Audit log imutável para PoP e billing | P0 comercial | ❌ |
| SEC-12 | Secrets nunca em logs de worker | P0 | ✅ política |

### 7.2 Latência

| Fluxo | SLO alvo (online) |
|-------|-------------------|
| Admin page TTFB (p95) | ≤ 800 ms |
| Pairing round-trip | ≤ 3 s |
| Sync delta vazio (304) | ≤ 300 ms |
| Sync com 1 asset < 5 MB | ≤ 15 s (rede típica) |
| Heartbeat ACK | ≤ 500 ms |
| Comando remoto (poll) | ≤ 30 s (intervalo poll) |
| Comando remoto (WS futuro) | ≤ 5 s |

### 7.3 Resiliência

| Cenário | Comportamento exigido |
|---------|----------------------|
| Queda de rede durante playback | Continuar CURRENT sem interrupção |
| Cold boot offline | SW + IDB → play; sem dependência de DNS cloud |
| Turso/API down | Player continua; admin degrada com erro claro |
| R2 parcial | Sync falha atomicamente; sem manifest corrupto |
| Deploy rolling | Devices toleram 401 transitório + retry |
| Media decode fail | Skip + PoP ERROR; playlist segue |
| Worker crash (FastStart) | Lease expiry + retry ≤ MAX_ATTEMPTS |

### 7.4 Escalabilidade

| Dimensão | Estratégia |
|----------|------------|
| Tenants | Shared DB + `tenant_id` (row-level). Shard futuro se > escala Turso |
| Devices | Heartbeat interval configurável; agregação de presence |
| Media | Object storage (R2); CDN; FastStart variantes |
| Sync | Incremental por `manifest_version`; ETag/304 |
| PoP | Append-only + agregações diárias; retenção configurável |
| Compute | Serverless Vercel para API; Workers externos para FFmpeg |
| Rate limits | Migrar para store partilhado (Upstash Redis) |

**Capacidades alvo piloto → GA:**

| Fase | Screens | Tenants | Concurrent heartbeats |
|------|---------|---------|----------------------|
| Piloto campo | 10–50 | 1–5 | dezenas |
| Early GA | 500 | 50 | centenas |
| Scale | 10k+ | 500+ | milhares (WS + batching) |

### 7.5 Observabilidade

- Activity logs (admin actions).
- Heartbeat diagnostics (`MEDIA_ERR_*`, orientation, fullscreen).
- Health endpoint `/api/health`.
- **TO-BE:** métricas Prometheus/OTel, alerting, tenant usage dashboards.

### 7.6 Compatibilidade de media

| Tipo | Requisitos |
|------|------------|
| IMAGE | JPEG/PNG/WebP; GIF suportado com auditoria |
| VIDEO | H.264 (avc1) + AAC em MP4; moov early (FastStart) recomendado |
| AUDIO | Formatos allowlisted; renderer dedicado |
| Resolução alvo | 1920×1080 landscape primeiro; portrait via `orientation` |

### 7.7 Compliance & privacidade

- PoP e screenshots: retenção e base legal documentadas por tenant.
- Sem PII no player além de device identifiers.
- Google scopes mínimos: `openid email profile`.

---

## 8. Roadmap de Implementação de Recursos SaaS

### 8.1 Princípio de sequência

```
Segurança & tenancy intactos
  → Distribuição & Player estáveis em hardware real
      → Proof of Play auditável
          → Entitlements enforcement + Plans UX
              → Billing
                  → Autosserviço de Anúncios / Campanhas
```

### 8.2 Fases

#### Fase 0 — Field Soft-Launch (agora)

**Objectivo:** fechar DoD de hardware e estabilidade de playback.

| Entrega | Critério de saída |
|---------|-------------------|
| Pairing + playback HDMI em Box real | Evidência em `docs/evidence/hw-pending/` |
| Offline cold reboot físico | PASS documentado |
| Matriz vídeo H.264 1080p | Sem ecrã branco / MEDIA_ERR sistemático |
| Decisão FastStart Hisense A/B | Go / No-Go worker produção |
| Rate limit plan para multi-instance | Design aprovado |

#### Fase 1 — SaaS Hardening (P0)

| Entrega | Detalhe |
|---------|---------|
| Invite accept UI | Membership `INVITED` → `ACTIVE` |
| Page-level authz | Alinhar rotas admin com API |
| Entitlement enforcement | Quotas devices/storage/members (flag ON) |
| Platform console mínima | Plans assign, suspend, usage snapshot |
| Distributed rate limit | Upstash / equivalente |
| Remover legado `users.tenantId` | Após migração leitores |

#### Fase 2 — Proof of Play & Reporting (P0 comercial)

| Entrega | Detalhe |
|---------|---------|
| Tabela `proof_of_play_events` | Schema §5.3 |
| Player batch queue IDB | Offline-tolerant |
| Admin PoP views + export | Por device/content/período |
| Agregações diárias | Performance de dashboard |
| API anunciante (read-only) | Preparar portal |

#### Fase 3 — Billing & Plans (P1)

| Entrega | Detalhe |
|---------|---------|
| Stripe Customer + Subscription | Por tenant |
| Plan catalogue comercial | Free / Pro / Network (nomes TBC) |
| Metering | Screens activas, storage bytes, PoP volume |
| Invoices + dunning | Suspend on non-payment (reusa SA-02) |
| Customer portal | Upgrade / payment method |

**Regra:** Billing **não** substitui Entitlements — fatura consome meters; entitlements aplicam limites.

#### Fase 4 — Autosserviço de Anúncios (P1)

| Entrega | Detalhe |
|---------|---------|
| Papel `ADVERTISER` + portal `/ads` | Separado do `/admin` ops |
| Campanhas + inventário | Entidade `campaigns` ≠ playlists |
| Workflow de aprovação | Gestor aprova criativos |
| Guidelines de criativo | Codec, duração, safe margins |
| Dashboard PoP do anunciante | Só dados próprios |
| (Opcional) crédito CPM / package buys | Ligado a Billing |

#### Fase 5 — Scale & Realtime (P2)

| Entrega | Detalhe |
|---------|---------|
| WebSocket / SSE command channel | Contrato §6.5 |
| Alertas proactivos | Offline, storage, error spikes |
| CDN edge para media | Cache-Control + signed URLs |
| Multi-region read replicas | Se Turso/limites o exigirem |
| Interactive Runtime | Touch/QR (ADR-006) |
| Live media plane | HLS/LiveSession — nunca como MediaAsset ficheiro |

### 8.3 Out of scope explícito (até gate dedicado)

- WebRTC produto, câmaras/microfones em Experiences.
- Vigilância / sensores.
- Firmware/APK root / MDM completo (kiosk depende de terceiros).
- Marketplace de data sources.
- Nested agency hierarchies complexas (só após Billing estável).

### 8.4 Gates de release comercial (GA)

| Gate | Obrigatório |
|------|-------------|
| G1 Hardware | Box→HDMI offline reboot PASS |
| G2 Security | Isolamento tenant + rate limit distribuído + pen-test leve |
| G3 PoP | Eventos persistidos e exportáveis |
| G4 Entitlements | Quotas enforced com flag ON em produção |
| G5 Billing | Checkout → plan → enforce → suspend cycle |
| G6 Ops | Runbook de suporte + platform console |
| G7 Legal | ToS, DPA, retenção PoP |

---

## 9. Anexos

### 9.1 Documentos de referência (repo)

| Documento | Uso |
|-----------|-----|
| `docs/architecture/*` | ADRs e desenho de domínio |
| `docs/SAAS-FOUNDATION-IMPLEMENTATION-PHASE1.md` | Memberships + Google OAuth |
| `docs/HARDWARE-VALIDATION-REPORT.md` | Estado honestidade hardware |
| `docs/PLAYER-PRO-11-Integration-Contract.md` | Worker FastStart |
| `docs/evidence/architecture-future-01/ROADMAP.md` | Horizontes A–E |
| `docs/PLATFORM-IDENTITY-10B-ENTITLEMENTS-DOMAIN.md` | Plans ≠ RBAC |
| `src/db/schema.ts` | Schema vivo |

### 9.2 Glossário

| Termo | Definição |
|-------|-----------|
| **Tenant / Workspace** | Unidade de isolamento comercial e de dados |
| **Manifest** | Pacote versionado de playlist + assets para um device |
| **Effective Playback** | Resolução runtime do que deve tocar agora (schedule/priority) |
| **Proof of Play (PoP)** | Registo auditável de que um conteúdo foi exibido |
| **Entitlement** | Direito comercial (quota/feature), distinto de RBAC |
| **Passive Runtime** | Player sem interação do espectador |
| **Device Token** | Credencial de longo prazo do ecrã (hash no servidor) |

### 9.3 Decisões abertas (ADRs a abrir)

1. Provider WS (PartyKit vs CF DO vs serviço dedicado).
2. Modelo de preço (por ecrã vs por impressão vs híbrido).
3. Retenção default de PoP (90 vs 365 dias).
4. FastStart em produção pós A/B Hisense.
5. Hierarquia Agency → Client → Tenant (sim/não no GA).

### 9.4 Controlo de versões deste PRD

| Versão | Data | Autor | Notas |
|--------|------|-------|-------|
| 1.0.0 | 2026-10-16 | Lead PM / Arquitectura | Baseline mestre a partir do estado de campo |

---

*Fim do PRD Mestre Vitrine360 v1.0.0*
