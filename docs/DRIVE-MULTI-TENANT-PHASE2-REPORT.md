# Google Drive Multi-Tenant — Fase 2 Report

**Date:** 2026-10-16  
**Scope:** Local isolated implementation only  
**Deploy / Turso production migrate:** **NOT EXECUTED** (by design)

Companion docs:

- [DRIVE-MULTI-TENANT-PHASE2-PLAN.md](./DRIVE-MULTI-TENANT-PHASE2-PLAN.md) — reconciled inventário + decisões
- [DRIVE-MULTI-TENANT-PHASE2-CACHE.md](./DRIVE-MULTI-TENANT-PHASE2-CACHE.md) — cache / Hisense strategy
- Migration proposed: `drizzle/0011_tenant_storage_configs.sql` (**not applied to prod**)

---

## 1. Repository protection

| Action | Status |
|--------|--------|
| `git status` at start | Preserved WIP (PoP, PRD, ffmpeg lab, docs) |
| Commit / push / deploy | **Not performed** |
| Production DB migrate | **Not performed** |
| Existing local/R2 storage | Remains default when Drive not connected |

---

## 2. Reconciled `getMediaStorage()` count

| Category | Count |
|----------|-------|
| Definition | 1 (`src/services/media/index.ts`) |
| App invocations (pre-change) | 10 |
| Scripts | 2 |
| **Total call sites** | **12** (+ definition) |

**Fix delivered:** asset/tenant-aware resolvers:

- `resolveMediaStorageForAsset(asset)` — reads by `storage_provider` (no migration)
- `resolveMediaStorageForUpload(tenantId)` — Drive if CONNECTED+folder, else platform

Device proxy (`/api/device/media/[assetId]`) now uses **asset provider**, not the global singleton.

---

## 3. What was implemented (local)

| Area | Artefacts |
|------|-----------|
| Schema | `tenant_storage_configs` in `schema.ts` + `0011_*.sql` + `ensureSchema` |
| Crypto | `src/lib/drive-token-crypto.ts` (AES-256-GCM) |
| OAuth | `src/lib/google-drive-oauth.ts` — PKCE, `drive.file`, cookie CSRF |
| Tenant service | `src/services/tenant-storage.ts` |
| Provider | `google-drive-tenant-provider.ts` + Range/head; legacy SA hardened |
| Admin APIs | `/api/admin/storage/drive/{connect,callback,disconnect,folder,status}` |
| Admin UI | `DriveConnectPanel` on `/admin/settings` |
| Media proxy | `/api/media/[...key]` supports `drive/<fileId>` with session/device auth |
| Flag | `TENANT_DRIVE_ENABLED` (default off) |

**Not done (explicit):** migrate existing assets; Google Picker JS embed (folder ID paste for pilot); production Turso apply; Hisense certification.

---

## 4. Security summary

| Control | Implementation |
|---------|----------------|
| Scope | `drive.file` only |
| CSRF | Signed HttpOnly `v360_drive_oauth` + `state` |
| Tokens | Refresh encrypted at rest; access token memory-only |
| Browser/device | Never receive Google tokens |
| Files | Private — no `anyone` ACL (legacy public only if `GOOGLE_DRIVE_PUBLIC_ACCESS=true`) |
| Cross-tenant | Device media query `eq(tenantId)`; Drive provider bound to tenant row |
| Folder access | Documented: Picker required for existing folders under `drive.file` |

---

## 5. Environment variables (no secrets)

| Variable | Purpose |
|----------|---------|
| `TENANT_DRIVE_ENABLED` | Feature flag (`true` to enable connect APIs) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Shared OAuth client (add Drive callback URI) |
| `APP_URL` | Redirect base |
| `DRIVE_TOKEN_ENCRYPTION_KEY` | Optional base64 32-byte AES key; else HKDF(`AUTH_SECRET`) |
| `AUTH_SECRET` | Session + OAuth cookies + HKDF fallback |
| `MEDIA_STORAGE_PROVIDER` | Platform default (`local` \| `r2` \| `google_drive` legacy SA) |

Register redirect: `{APP_URL}/api/admin/storage/drive/callback`

---

## 6. Test results (real runs — 2026-10-16)

| Suite | Result |
|-------|--------|
| `npx tsc --noEmit` | **PASS** |
| `npm run build` | **PASS** (routes include drive APIs) |
| `npx tsx scripts/test-drive-multi-tenant.ts` | **PASS 15/15** |
| `npx tsx scripts/test-google-drive-provider.ts` | **PASS** |
| `npm run test:domain` | **PASS** |
| `npm run test:tenant` | **PASS** |
| `npx tsx scripts/smoke-proof-of-play.ts` | **PASS** |
| ESLint (new Drive paths) | **PASS** |
| Hisense / VIDAA / Sraf manual | **NOT RUN** — do not claim TV compatibility |

### Drive MT cases covered

- Crypto roundtrip + tamper
- OAuth state cookie + `drive.file` authorize URL
- Connect stores encrypted refresh
- Folder reject (403) / accept
- Upload resolves Drive for connected tenant A; local for tenant B
- Isolation: device B cannot select tenant A asset by tenant filter
- Range read + `Content-Range` helpers
- Existing local assets still resolve `local`
- Disconnect revokes + platform fallback
- Flag off → no tenant Drive provider

---

## 7. Risks & limitations

1. **Hisense not certified** — IDB/SW fragile; proxy Range path is the intended delivery.
2. **Folder Picker** — paste `folderId` is pilot-only; production UX needs Google Picker.
3. **`drive.file`** — cannot browse arbitrary Drive trees without Picker grant.
4. **Token rotation** — changing `AUTH_SECRET` / `DRIVE_TOKEN_ENCRYPTION_KEY` requires reconnect.
5. **Direct R2 upload** — when tenant Drive is connected, `prepare`/`createUploadUrl` is unavailable (buffer `put` path); expected.
6. **ensureSchema** creates table locally; **do not** treat that as production migration approval.
7. Rate limits remain in-memory (pre-existing).

---

## 8. Staging pilot instructions (review before promote)

1. Review this report + plan; **no prod migrate yet**.
2. Preview/staging env only:
   - `TENANT_DRIVE_ENABLED=true`
   - Google OAuth client: add staging callback URI
   - Optional `DRIVE_TOKEN_ENCRYPTION_KEY`
3. Apply `0011_tenant_storage_configs.sql` **only** to the staging DB (operator approval).
4. Admin → Definições → Ligar Google Drive → Picker/folderId → upload one small MP4.
5. Pair a lab device → confirm `/api/device/media/:id` returns 206 with Range.
6. Confirm second tenant cannot fetch first tenant’s asset (401/404).
7. Disconnect Drive → confirm new uploads fall back to platform; old Drive rows still play while token valid / or fail gracefully if revoked.
8. **Then** schedule Hisense manual checklist (separate gate).

---

## 9. Conclusion / readiness

| Criterion | Status |
|-----------|--------|
| Automated tests pass | **Yes** (suites above) |
| Multi-tenant isolation demonstrated | **Yes** (automated) |
| Existing assets compatible (no migration) | **Yes** |
| Ready for **staging** pilot after review | **Conditionally yes** |
| Ready for **production** | **No** — needs staging evidence + Hisense manual + explicit migrate approval |

**Do not deploy or migrate production until this report is reviewed and staging pilot is signed off.**
