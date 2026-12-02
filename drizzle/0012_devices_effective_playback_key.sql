-- SCHEMA-0012 — devices.effective_playback_key (drift documentado em
-- docs/diagnostics/SCHEMA-0012-ATOMICITY-REVIEW.md).
-- A coluna existe no schema.ts e é escrita por bumpPlaylistVersion/manifest sync,
-- mas nunca foi coberta por migração versionada; ambientes actuais convergiram
-- via db:push + ensureSchema(). Aditiva; não reescreve migrações históricas.
-- Reconciliação em ambientes onde ensureSchema() já criou a coluna:
-- scripts/migrate-0012-reconcile.ts (verifica definição antes de marcar).
ALTER TABLE `devices` ADD `effective_playback_key` text;
