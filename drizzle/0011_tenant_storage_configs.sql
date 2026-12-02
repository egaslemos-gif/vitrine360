-- DRIVE-MT Fase 2 — Per-tenant Google Drive OAuth config.
-- PROPOSED ONLY. Do NOT apply to production Turso in this phase.
-- Local/dev: ensureSchema() or isolated smoke DB migrations.

CREATE TABLE IF NOT EXISTS `tenant_storage_configs` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`provider` text DEFAULT 'platform' NOT NULL,
	`google_refresh_token_enc` text,
	`google_folder_id` text,
	`google_account_email` text,
	`status` text DEFAULT 'DISCONNECTED' NOT NULL,
	`last_error` text,
	`connected_at` text,
	`disconnected_at` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `tenant_storage_configs_tenant_uidx` ON `tenant_storage_configs` (`tenant_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `tenant_storage_configs_status_idx` ON `tenant_storage_configs` (`status`);
