-- PRD Mestre v2.0 — Hybrid DOOH playlists, PoP event_uuid, device alerts, storage telemetry, operating hours & departmental RBAC.
ALTER TABLE `tenants` ADD COLUMN `sector` text DEFAULT 'GENERAL' NOT NULL;
--> statement-breakpoint
ALTER TABLE `tenants` ADD COLUMN `operating_hours_json` text;
--> statement-breakpoint
ALTER TABLE `memberships` ADD COLUMN `allowed_group_ids_json` text;
--> statement-breakpoint
ALTER TABLE `devices` ADD COLUMN `hardware_info` text;
--> statement-breakpoint
ALTER TABLE `devices` ADD COLUMN `storage_usage_bytes` integer;
--> statement-breakpoint
ALTER TABLE `devices` ADD COLUMN `storage_quota_bytes` integer;
--> statement-breakpoint
ALTER TABLE `contents` ADD COLUMN `category` text DEFAULT 'INSTITUTIONAL' NOT NULL;
--> statement-breakpoint
ALTER TABLE `contents` ADD COLUMN `advertiser_name` text;
--> statement-breakpoint
ALTER TABLE `contents` ADD COLUMN `approval_status` text DEFAULT 'APPROVED' NOT NULL;
--> statement-breakpoint
ALTER TABLE `contents` ADD COLUMN `uploaded_by_user_id` text REFERENCES `users`(`id`) ON DELETE set null;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `contents_category_idx` ON `contents` (`tenant_id`, `category`);
--> statement-breakpoint
ALTER TABLE `playlists` ADD COLUMN `playlist_type` text DEFAULT 'INSTITUTIONAL' NOT NULL;
--> statement-breakpoint
ALTER TABLE `schedules` ADD COLUMN `weight_ratio` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE `plans` ADD COLUMN `price_monthly_cents` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `plans` ADD COLUMN `currency` text DEFAULT 'MZN' NOT NULL;
--> statement-breakpoint
ALTER TABLE `proof_of_play_events` ADD COLUMN `event_uuid` text;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `pop_event_uuid_uidx` ON `proof_of_play_events` (`event_uuid`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `device_alerts` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`device_id` text NOT NULL,
	`alert_type` text NOT NULL,
	`status` text DEFAULT 'OPEN' NOT NULL,
	`message` text NOT NULL,
	`opened_at` text DEFAULT (datetime('now')) NOT NULL,
	`resolved_at` text,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `device_alerts_tenant_status_idx` ON `device_alerts` (`tenant_id`, `status`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `device_alerts_device_type_status_idx` ON `device_alerts` (`device_id`, `alert_type`, `status`);
