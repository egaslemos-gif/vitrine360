# Google Drive Multi-Tenant — Fase 2 Plan (Reconciled)

Date: 2026-10-16  
Status: **LOCAL IMPLEMENTATION** — no Turso/prod migration, no deploy  
Prerequisite: Fase 1 audit reviewed

---

## 0. Repository protection

| Check | Result |
|-------|--------|
| `git status` at start | `main...origin/main` with prior WIP (PoP, ffmpeg lab, PRD, docs) **preserved** |
| Commits / push / deploy | **Forbidden** this phase |
| Production Turso migrate | **Forbidden** |
| Existing storage | Remains default via `MEDIA_STORAGE_PROVIDER` |

---

## 1. Reconciled `getMediaStorage()` inventory

### Definition (1)

| File | Role |
|------|------|
| `src/services/media/index.ts` | Singleton factory from `MEDIA_STORAGE_PROVIDER` |

### Application call sites (10 invocations)

| # | File | Line (approx) | Usage |
|---|------|---------------|--------|
| 1 | `src/app/api/device/media/[assetId]/route.ts` | 110 | Device proxy byte serve — **must resolve by asset** |
| 2 | `src/services/manifest.ts` | 96 | `freshPlaybackUrl` |
| 3–10 | `src/services/contents.ts` | 404, 451, 566, 737, 901, 1013, 1566, 1604 | Preview URL, upload, prepare, complete, delete, dedupe |

### Scripts (2)

| # | File | Usage |
|---|------|--------|
| 11 | `scripts/diagnose-device-media-502.ts` | Diagnostics |
| 12 | `scripts/inspect-media-asset.ts` | Inspection |

**Total:** 1 definition + **12 call sites** (10 app + 2 scripts).

### Critical gap (AS-IS)

`media_assets.storage_provider` is **stored** but **ignored** at read time: the device proxy always uses the global singleton. Mixed tenants/providers would break. Fase 2 introduces `resolveMediaStorageForAsset()`.

---

## 2. Provider interfaces (confirmed)

`MediaStorageProvider` (`src/services/media/types.ts`):

| Method | Local | R2 | Drive (legacy SA) | Drive (tenant OAuth) |
|--------|-------|----|-------------------|----------------------|
| `put` | ✓ | ✓ | ✓ | ✓ |
| `getUrl` | ✓ | signed | public uc (unsafe) | **same-origin proxy only** |
| `getObject` | ✓ | ✓ | ✓ | ✓ |
| `delete` | ✓ | ✓ | ✓ | ✓ |
| `createUploadUrl` | — | ✓ | — | — |
| `headObject` | optional | ✓ | **add** | ✓ |
| `getObjectRange` | optional | ✓ | **add** | ✓ |

**Asset selection rule:**

1. **Existing assets** → always use `asset.storageProvider` + `asset.storageKey` (never rewrite).
2. **New uploads** → if tenant has Drive `CONNECTED` + folder → `google_drive`; else platform default (`getMediaStorage()`).
3. **Tenants without Drive** → unchanged behaviour (local/R2).

---

## 3. OAuth & token security

| Topic | Decision |
|-------|----------|
| Grant | Authorization Code + PKCE |
| Scopes | `https://www.googleapis.com/auth/drive.file` **only** (minimal) |
| CSRF | Signed HttpOnly cookie `v360_drive_oauth` with `state` + PKCE verifier + `tenantId` |
| Redirect | `{APP_URL}/api/admin/storage/drive/callback` |
| Token storage | Refresh token **AES-256-GCM** encrypted at rest (`DRIVE_TOKEN_ENCRYPTION_KEY` or HKDF from `AUTH_SECRET`) |
| Access token | Memory/process cache only; never DB; never browser/device |
| Revocation | Disconnect → Google revoke + wipe ciphertext + status `REVOKED`/`DISCONNECTED` |
| Public files | **Forbidden** — no `anyone` permissions |
| Device access | Bytes only via `/api/device/media/:id` after `authenticateDevice` + `tenant_id` match |

### Existing folder selection (`drive.file` limitation)

`drive.file` does **not** grant indiscriminate access to arbitrary folders. To use an existing folder:

1. User completes OAuth (`drive.file`).
2. Admin opens **Google Picker** (Drive folder) — Picker grants the app access to the selected folder under `drive.file`.
3. Client POSTs `folderId` to `/api/admin/storage/drive/folder` (server verifies access with Drive API `files.get`).
4. Alternatively create an app-owned folder under My Drive (no Picker).

Documented in admin UI; Picker JS is optional in this phase (folder ID can be pasted after Picker in staging).

---

## 4. Player cache strategy (pre-change inspection)

### Current (`src/player/cache/indexed-db.ts`)

- DB `vitrine360-player` v1: stores `meta`, `assets`, `blobs` keyed by **assetId**.
- Fragile TV (`Sraf`/Hisense/VIDAA): **skips IndexedDB**; config in `localStorage`.
- Timeouts 4s; SW offline boot separate path.

### Hisense / VIDAA / Sraf reality

| Capability | Expectation |
|------------|-------------|
| IndexedDB | Often broken / freezes event loop |
| Service Worker | Often unsupported |
| Offline blob cache | Unreliable — stream via same-origin proxy |
| HTTP Range | Required for MP4; proxy already implements |

### Strategy (this phase)

- **Do not** assume IDB/SW on Hisense.
- Keep serving Drive bytes through device proxy (Range + Content-Length/Content-Range).
- Player continues using `offlineUrl` = `/api/device/media/:assetId`.
- Cache invalidation remains checksum-based (`hasAsset` / GC).
- Tenant separation: asset IDs are UUIDs globally unique; device token scopes all fetches — no cross-tenant IDB bleed in practice. Optional future: prefix keys `tenantId:assetId` (not required for GA of this phase).
- Interrupted downloads: existing atomic NEXT/CURRENT; Range resume via HTTP (browser/media element).
- **Hisense manual test** required before claiming compatibility — automated tests do not certify TV.

---

## 5. Schema (proposed — local / ensureSchema only)

`tenant_storage_configs` — see migration `drizzle/0011_tenant_storage_configs.sql`.  
**Not applied to production Turso in this phase.**

---

## 6. Feature flag

`TENANT_DRIVE_ENABLED=true` required for connect APIs. Default off → zero behaviour change.
