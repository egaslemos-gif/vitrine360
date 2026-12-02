-- PRD Mestre §5.3 — Proof of Play events (append-only).
-- Additive only. tenant_id NOT NULL + FK cascade. Device API forces tenant from token.

CREATE TABLE IF NOT EXISTS `proof_of_play_events` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`device_id` text NOT NULL,
	`content_id` text,
	`playlist_id` text,
	`playlist_item_id` text,
	`schedule_id` text,
	`campaign_id` text,
	`media_asset_id` text,
	`started_at` text NOT NULL,
	`ended_at` text,
	`duration_ms` integer,
	`expected_duration_ms` integer,
	`completion_ratio` real,
	`status` text NOT NULL,
	`error_code` text,
	`manifest_version` integer,
	`player_version` text,
	`session_id` text,
	`checksum` text,
	`raw_observation` text DEFAULT '{}' NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade,
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON DELETE cascade,
	FOREIGN KEY (`content_id`) REFERENCES `contents`(`id`) ON DELETE set null,
	FOREIGN KEY (`playlist_id`) REFERENCES `playlists`(`id`) ON DELETE set null,
	FOREIGN KEY (`schedule_id`) REFERENCES `schedules`(`id`) ON DELETE set null,
	FOREIGN KEY (`media_asset_id`) REFERENCES `media_assets`(`id`) ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `pop_dedupe_uidx` ON `proof_of_play_events` (`device_id`, `session_id`, `playlist_item_id`, `started_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `pop_tenant_started_idx` ON `proof_of_play_events` (`tenant_id`, `started_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `pop_device_started_idx` ON `proof_of_play_events` (`device_id`, `started_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `pop_content_started_idx` ON `proof_of_play_events` (`content_id`, `started_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `pop_campaign_idx` ON `proof_of_play_events` (`campaign_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `pop_tenant_device_idx` ON `proof_of_play_events` (`tenant_id`, `device_id`);
