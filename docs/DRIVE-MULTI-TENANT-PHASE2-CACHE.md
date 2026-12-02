# Player cache strategy — Drive Multi-Tenant (Fase 2)

## Inspection summary (`src/player/cache/indexed-db.ts`)

| Store | Keys | Notes |
|-------|------|-------|
| `meta` | CURRENT/NEXT manifest, config | Config also mirrored in `localStorage` |
| `assets` | assetId → `{ checksum, size }` | Invalidation by checksum |
| `blobs` | assetId → Blob | Large videos often skip IDB (stream URL) |

Fragile Smart TV (`isFragileSmartTvBrowser` / Sraf / Hisense / VIDAA):

- IndexedDB **skipped** (open can freeze the event loop).
- Service Worker often unavailable.
- Offline cold boot via SW+IDB is **not** claimed for these browsers.

## Strategy adopted (no breaking rewrite)

1. **Primary playback path for Drive:** same-origin `/api/device/media/:assetId` with Bearer device token + `tenant_id` filter (already enforced).
2. **HTTP Range** served by proxy (`Content-Range`, `Content-Length`, `Accept-Ranges`) — required for MP4 on TVs.
3. **Do not** assume IDB or SW on Hisense. Streaming + optional Cache API where capable.
4. **Invalidation:** unchanged checksum match in `hasAsset` / GC `cleanStaleAssets`.
5. **Interrupted downloads:** media element Range resume; sync engine keeps CURRENT on incomplete NEXT.
6. **Tenant separation:** device auth scopes every fetch; asset UUIDs are global. Optional future key prefix `tenantId:assetId` deferred (not required for this phase).
7. **Hisense manual gate:** automated tests do **not** certify TV playback. Operator must run A/B on device before staging declaration of TV compatibility.
