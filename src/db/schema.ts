import { sql } from "drizzle-orm";
import {
  sqliteTable,
  text,
  integer,
  real,
  index,
  primaryKey,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const tenants = sqliteTable(
  "tenants",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    sector: text("sector").notNull().default("GENERAL"),
    timezone: text("timezone").notNull().default("UTC"),
    operatingHoursJson: text("operating_hours_json"),
    status: text("status").notNull().default("ACTIVE"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [uniqueIndex("tenants_slug_uidx").on(t.slug)],
);

export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull(),
    role: text("role").notNull().default("ADMIN"),
    /**
     * LEGACY / TRANSITIONAL. Original home tenant kept so existing rows and
     * seeds stay valid. Authorization uses memberships, not this column.
     */
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    uniqueIndex("users_tenant_email_uidx").on(t.tenantId, t.email),
    index("users_tenant_idx").on(t.tenantId),
  ],
);

/** Source of truth for which workspace a user may enter, and with which role. */
export const memberships = sqliteTable(
  "memberships",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    /** Optional JSON array of device_group IDs (restricts INSTITUTIONAL_EDITOR). */
    allowedGroupIdsJson: text("allowed_group_ids_json"),
    status: text("status").notNull().default("ACTIVE"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    uniqueIndex("memberships_user_tenant_uidx").on(t.userId, t.tenantId),
    index("memberships_user_idx").on(t.userId),
    index("memberships_tenant_idx").on(t.tenantId),
  ],
);

/** External login identities. Provider `google` stores the Google subject. */
export const userIdentities = sqliteTable(
  "user_identities",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    email: text("email").notNull(),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    uniqueIndex("user_identities_provider_account_uidx").on(
      t.provider,
      t.providerAccountId,
    ),
    index("user_identities_user_idx").on(t.userId),
  ],
);

/**
 * PLATFORM-IDENTITY-04 — Control-plane assignments (global, not tenant-scoped).
 * Distinct from `memberships` (tenant RBAC). No tenant_id by design.
 * Presence of a row does NOT grant authority until PI-05+ wires authorization.
 */
export const platformAssignments = sqliteTable(
  "platform_assignments",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    status: text("status").notNull().default("ACTIVE"),
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    uniqueIndex("platform_assignments_user_role_uidx").on(t.userId, t.role),
    index("platform_assignments_user_idx").on(t.userId),
    index("platform_assignments_status_idx").on(t.status),
  ],
);

export const devices = sqliteTable(
  "devices",
  {
    id: text("id").primaryKey(),
    deviceCode: text("device_code"),
    name: text("name"),
    location: text("location"),
    description: text("description"),
    status: text("status").notNull().default("PENDING"),
    activationCode: text("activation_code"),
    activationExpiresAt: text("activation_expires_at"),
    pairingClientId: text("pairing_client_id"),
    pairingSecretHash: text("pairing_secret_hash"),
    deviceTokenHash: text("device_token_hash"),
    deviceTokenExpiresAt: text("device_token_expires_at"),
    currentPlaylistId: text("current_playlist_id"),
    softwareVersion: text("software_version"),
    screenResolution: text("screen_resolution"),
    orientation: text("orientation").notNull().default("landscape"),
    /** TV | TOUCH_DISPLAY | LED | KIOSK — MVP default TV */
    displayType: text("display_type").notNull().default("TV"),
    /** PASSIVE | TOUCH | QR | HYBRID — MVP implements PASSIVE only */
    interactionMode: text("interaction_mode").notNull().default("PASSIVE"),
    timezone: text("timezone"),
    lastSeenAt: text("last_seen_at"),
    manifestVersion: integer("manifest_version").notNull().default(0),
    /**
     * Last effective playback fingerprint published via Sync
     * (`source|playlistId|scheduleId|emergencyContentId|priority`).
     * Used so wall-clock schedule transitions refresh without a manual bump.
     */
    effectivePlaybackKey: text("effective_playback_key"),
    playerState: text("player_state"),
    hardwareInfo: text("hardware_info"),
    storageUsageBytes: integer("storage_usage_bytes"),
    storageQuotaBytes: integer("storage_quota_bytes"),
    tenantId: text("tenant_id").references(() => tenants.id, {
      onDelete: "cascade",
    }),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    uniqueIndex("devices_tenant_code_uidx").on(t.tenantId, t.deviceCode),
    index("devices_code_idx").on(t.deviceCode),
    index("devices_status_idx").on(t.status),
    index("devices_last_seen_idx").on(t.lastSeenAt),
    index("devices_playlist_idx").on(t.currentPlaylistId),
    index("devices_activation_idx").on(t.activationCode),
    index("devices_pairing_client_idx").on(t.pairingClientId),
    index("devices_tenant_idx").on(t.tenantId),
  ],
);

export const deviceGroups = sqliteTable(
  "device_groups",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    description: text("description"),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [index("device_groups_tenant_idx").on(t.tenantId)],
);

export const deviceGroupMembers = sqliteTable(
  "device_group_members",
  {
    groupId: text("group_id")
      .notNull()
      .references(() => deviceGroups.id, { onDelete: "cascade" }),
    deviceId: text("device_id")
      .notNull()
      .references(() => devices.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.deviceId] })],
);

export const mediaAssets = sqliteTable(
  "media_assets",
  {
    id: text("id").primaryKey(),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    fileSize: integer("file_size").notNull(),
    storageProvider: text("storage_provider").notNull(),
    storageKey: text("storage_key").notNull(),
    url: text("url").notNull(),
    width: integer("width"),
    height: integer("height"),
    durationMs: integer("duration_ms"),
    checksum: text("checksum").notNull(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    index("media_assets_tenant_idx").on(t.tenantId),
    uniqueIndex("media_assets_tenant_checksum_uidx").on(t.tenantId, t.checksum),
  ],
);

export const contents = sqliteTable(
  "contents",
  {
    id: text("id").primaryKey(),
    type: text("type").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    /** INSTITUTIONAL | COMMERCIAL | EMERGENCY */
    category: text("category").notNull().default("INSTITUTIONAL"),
    advertiserName: text("advertiser_name"),
    /** APPROVED | PENDING | REJECTED */
    approvalStatus: text("approval_status").notNull().default("APPROVED"),
    uploadedByUserId: text("uploaded_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    status: text("status").notNull().default("ACTIVE"),
    payload: text("payload").notNull().default("{}"),
    durationMs: integer("duration_ms").notNull().default(10000),
    version: integer("version").notNull().default(1),
    validFrom: text("valid_from"),
    validTo: text("valid_to"),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    index("contents_type_idx").on(t.type),
    index("contents_tenant_idx").on(t.tenantId),
    index("contents_category_idx").on(t.tenantId, t.category),
  ],
);

export const contentAssets = sqliteTable(
  "content_assets",
  {
    contentId: text("content_id")
      .notNull()
      .references(() => contents.id, { onDelete: "cascade" }),
    mediaAssetId: text("media_asset_id")
      .notNull()
      .references(() => mediaAssets.id, { onDelete: "cascade" }),
    role: text("role").notNull().default("primary"),
  },
  (t) => [primaryKey({ columns: [t.contentId, t.mediaAssetId] })],
);

export const playlists = sqliteTable(
  "playlists",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    description: text("description"),
    /** INSTITUTIONAL | COMMERCIAL | MIXED */
    playlistType: text("playlist_type").notNull().default("INSTITUTIONAL"),
    version: integer("version").notNull().default(1),
    status: text("status").notNull().default("ACTIVE"),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [index("playlists_tenant_idx").on(t.tenantId)],
);

export const playlistItems = sqliteTable(
  "playlist_items",
  {
    id: text("id").primaryKey(),
    playlistId: text("playlist_id")
      .notNull()
      .references(() => playlists.id, { onDelete: "cascade" }),
    contentId: text("content_id")
      .notNull()
      .references(() => contents.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    durationOverrideMs: integer("duration_override_ms"),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    transition: text("transition").notNull().default("fade"),
    fitMode: text("fit_mode").notNull().default("black"),
  },
  (t) => [
    index("playlist_items_playlist_idx").on(t.playlistId),
    index("playlist_items_content_idx").on(t.contentId),
  ],
);

/** @deprecated Use scheduleTargets + schedules for distribution */
export const deviceAssignments = sqliteTable(
  "device_assignments",
  {
    id: text("id").primaryKey(),
    deviceId: text("device_id").references(() => devices.id, {
      onDelete: "cascade",
    }),
    deviceGroupId: text("device_group_id").references(() => deviceGroups.id, {
      onDelete: "cascade",
    }),
    playlistId: text("playlist_id")
      .notNull()
      .references(() => playlists.id, { onDelete: "cascade" }),
    priority: integer("priority").notNull().default(0),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    index("assignments_device_idx").on(t.deviceId),
    index("assignments_playlist_idx").on(t.playlistId),
  ],
);

export const schedules = sqliteTable(
  "schedules",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    playlistId: text("playlist_id").references(() => playlists.id, {
      onDelete: "cascade",
    }),
    contentId: text("content_id").references(() => contents.id, {
      onDelete: "cascade",
    }),
    startAt: text("start_at"),
    endAt: text("end_at"),
    daysOfWeek: text("days_of_week").notNull().default("[]"),
    startTime: text("start_time"),
    endTime: text("end_time"),
    priority: text("priority").notNull().default("NORMAL"),
    /** Weight ratio for hybrid interleaving (e.g., 3 institutional vs 1 commercial). */
    weightRatio: integer("weight_ratio").notNull().default(1),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    index("schedules_playlist_idx").on(t.playlistId),
    index("schedules_priority_idx").on(t.priority),
    index("schedules_tenant_idx").on(t.tenantId),
  ],
);

export const scheduleTargets = sqliteTable(
  "schedule_targets",
  {
    id: text("id").primaryKey(),
    scheduleId: text("schedule_id")
      .notNull()
      .references(() => schedules.id, { onDelete: "cascade" }),
    /** 'ALL' | 'GROUP' | 'DEVICE' */
    targetType: text("target_type").notNull(),
    targetId: text("target_id"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    index("schedule_targets_schedule_idx").on(t.scheduleId),
    index("schedule_targets_type_idx").on(t.targetType),
    index("schedule_targets_target_idx").on(t.targetId),
  ],
);

export const activityLogs = sqliteTable(
  "activity_logs",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    tenantId: text("tenant_id").references(() => tenants.id, {
      onDelete: "cascade",
    }),
    action: text("action").notNull(),
    resource: text("resource").notNull(),
    resourceId: text("resource_id"),
    ip: text("ip"),
    metadata: text("metadata").notNull().default("{}"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [index("activity_logs_tenant_idx").on(t.tenantId)],
);

export const systemSettings = sqliteTable("system_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`(datetime('now'))`),
});

/**
 * PLATFORM-IDENTITY-10B — Entitlement catalogue (PLATFORM scope).
 * Does not grant RBAC. Enforcement is deferred to later phases.
 */
export const entitlementDefinitions = sqliteTable(
  "entitlement_definitions",
  {
    id: text("id").primaryKey(),
    key: text("key").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    /** BOOLEAN | INTEGER | BYTES */
    valueType: text("value_type").notNull(),
    /** FEATURE_GATE | HARD_LIMIT | SOFT_LIMIT */
    enforcementType: text("enforcement_type").notNull(),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    uniqueIndex("entitlement_definitions_key_uidx").on(t.key),
    index("entitlement_definitions_active_idx").on(t.active),
  ],
);

/**
 * PLATFORM-IDENTITY-10B — Global plan catalogue (PLATFORM scope).
 * No tenant_id. No price/billing fields.
 */
export const plans = sqliteTable(
  "plans",
  {
    id: text("id").primaryKey(),
    key: text("key").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    priceMonthlyCents: integer("price_monthly_cents").notNull().default(0),
    currency: text("currency").notNull().default("MZN"),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    uniqueIndex("plans_key_uidx").on(t.key),
    index("plans_active_idx").on(t.active),
  ],
);

/**
 * PLATFORM-IDENTITY-10B — Plan → EntitlementDefinition binding with value.
 * Value stored as TEXT; domain parser validates against valueType.
 */
export const planEntitlements = sqliteTable(
  "plan_entitlements",
  {
    id: text("id").primaryKey(),
    planId: text("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "restrict" }),
    entitlementDefinitionId: text("entitlement_definition_id")
      .notNull()
      .references(() => entitlementDefinitions.id, { onDelete: "restrict" }),
    value: text("value").notNull(),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    uniqueIndex("plan_entitlements_plan_def_uidx").on(
      t.planId,
      t.entitlementDefinitionId,
    ),
    index("plan_entitlements_plan_idx").on(t.planId),
    index("plan_entitlements_def_idx").on(t.entitlementDefinitionId),
  ],
);

/**
 * PLATFORM-IDENTITY-10B — Tenant → Plan association (TENANT scope).
 * At most one ACTIVE binding per tenant (enforced in domain/service).
 */
export const tenantPlans = sqliteTable(
  "tenant_plans",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    planId: text("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "restrict" }),
    /** ACTIVE | INACTIVE */
    status: text("status").notNull().default("ACTIVE"),
    startsAt: text("starts_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    endsAt: text("ends_at"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    index("tenant_plans_tenant_idx").on(t.tenantId),
    index("tenant_plans_plan_idx").on(t.planId),
    index("tenant_plans_status_idx").on(t.status),
    index("tenant_plans_tenant_status_idx").on(t.tenantId, t.status),
  ],
);

/**
 * PLATFORM-IDENTITY-10I — Storage reservation foundation (no enforcement).
 * Active capacity hold = status RESERVED only.
 */
export const storageReservations = sqliteTable(
  "storage_reservations",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    operationId: text("operation_id").notNull(),
    expectedBytes: integer("expected_bytes").notNull(),
    status: text("status").notNull().default("RESERVED"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    expiresAt: text("expires_at"),
    committedAt: text("committed_at"),
    releasedAt: text("released_at"),
  },
  (t) => [
    uniqueIndex("storage_reservations_tenant_operation_uidx").on(
      t.tenantId,
      t.operationId,
    ),
    index("storage_reservations_tenant_idx").on(t.tenantId),
    index("storage_reservations_tenant_status_idx").on(t.tenantId, t.status),
  ],
);

/**
 * RUNTIME-PLAYBACK-09 — Durable device command inbox (HTTP polling).
 * commandId is the logical idempotency key; `id` is the row PK.
 */
export const deviceCommandInbox = sqliteTable(
  "device_command_inbox",
  {
    id: text("id").primaryKey(),
    commandId: text("command_id").notNull(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    deviceId: text("device_id")
      .notNull()
      .references(() => devices.id, { onDelete: "cascade" }),
    sessionId: text("session_id"),
    binding: text("binding").notNull().default("SESSION_BOUND"),
    type: text("type").notNull(),
    payload: text("payload").notNull().default("{}"),
    issuedAt: integer("issued_at").notNull(),
    expiresAt: integer("expires_at").notNull(),
    status: text("status").notNull().default("QUEUED"),
    resultStatus: text("result_status"),
    resultReason: text("result_reason"),
    attempts: integer("attempts").notNull().default(0),
    availableAt: integer("available_at").notNull(),
    claimedAt: integer("claimed_at"),
    leaseUntil: integer("lease_until"),
    correlationId: text("correlation_id"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    uniqueIndex("device_command_inbox_command_id_uidx").on(t.commandId),
    index("device_command_inbox_tenant_device_status_idx").on(
      t.tenantId,
      t.deviceId,
      t.status,
    ),
    index("device_command_inbox_device_status_available_idx").on(
      t.deviceId,
      t.status,
      t.availableAt,
    ),
    index("device_command_inbox_expires_idx").on(t.expiresAt),
  ],
);

/**
 * DRIVE-MT Fase 2 — Per-tenant storage preference + encrypted Drive OAuth.
 * Refresh tokens stored ciphertext only. Never sent to browser/device.
 */
export const tenantStorageConfigs = sqliteTable(
  "tenant_storage_configs",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** platform | google_drive — platform = use global MEDIA_STORAGE_PROVIDER */
    provider: text("provider").notNull().default("platform"),
    googleRefreshTokenEnc: text("google_refresh_token_enc"),
    googleFolderId: text("google_folder_id"),
    googleAccountEmail: text("google_account_email"),
    /** DISCONNECTED | CONNECTED | ERROR | REVOKED */
    status: text("status").notNull().default("DISCONNECTED"),
    lastError: text("last_error"),
    connectedAt: text("connected_at"),
    disconnectedAt: text("disconnected_at"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    uniqueIndex("tenant_storage_configs_tenant_uidx").on(t.tenantId),
    index("tenant_storage_configs_status_idx").on(t.status),
  ],
);

/**
 * PRD Mestre §5.3 — Proof of Play (append-only playback evidence).
 * tenant_id + device_id always taken from the authenticated device — never from client body.
 */
export const proofOfPlayEvents = sqliteTable(
  "proof_of_play_events",
  {
    id: text("id").primaryKey(),
    /** Client-generated UUID v4 for idempotent offline queue acknowledgement. */
    eventUuid: text("event_uuid"),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    deviceId: text("device_id")
      .notNull()
      .references(() => devices.id, { onDelete: "cascade" }),
    contentId: text("content_id").references(() => contents.id, {
      onDelete: "set null",
    }),
    playlistId: text("playlist_id").references(() => playlists.id, {
      onDelete: "set null",
    }),
    playlistItemId: text("playlist_item_id"),
    scheduleId: text("schedule_id").references(() => schedules.id, {
      onDelete: "set null",
    }),
    /** Future campaigns plane — no FK until campaigns table exists. */
    campaignId: text("campaign_id"),
    mediaAssetId: text("media_asset_id").references(() => mediaAssets.id, {
      onDelete: "set null",
    }),
    startedAt: text("started_at").notNull(),
    endedAt: text("ended_at"),
    durationMs: integer("duration_ms"),
    expectedDurationMs: integer("expected_duration_ms"),
    completionRatio: real("completion_ratio"),
    /** PLAYED | PARTIAL | SKIPPED | ERROR */
    status: text("status").notNull(),
    errorCode: text("error_code"),
    manifestVersion: integer("manifest_version"),
    playerVersion: text("player_version"),
    sessionId: text("session_id"),
    checksum: text("checksum"),
    rawObservation: text("raw_observation").notNull().default("{}"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    uniqueIndex("pop_event_uuid_uidx").on(t.eventUuid),
    uniqueIndex("pop_dedupe_uidx").on(
      t.deviceId,
      t.sessionId,
      t.playlistItemId,
      t.startedAt,
    ),
    index("pop_tenant_started_idx").on(t.tenantId, t.startedAt),
    index("pop_device_started_idx").on(t.deviceId, t.startedAt),
    index("pop_content_started_idx").on(t.contentId, t.startedAt),
    index("pop_campaign_idx").on(t.campaignId),
    index("pop_tenant_device_idx").on(t.tenantId, t.deviceId),
  ],
);

/**
 * PRD Mestre v2.0 §4.5 — Proactive device health alerts with self-healing.
 */
export const deviceAlerts = sqliteTable(
  "device_alerts",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    deviceId: text("device_id")
      .notNull()
      .references(() => devices.id, { onDelete: "cascade" }),
    /** OFFLINE_CRITICAL | STORAGE_LOW | SYNC_ERROR */
    alertType: text("alert_type").notNull(),
    /** OPEN | RESOLVED */
    status: text("status").notNull().default("OPEN"),
    message: text("message").notNull(),
    openedAt: text("opened_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    resolvedAt: text("resolved_at"),
  },
  (t) => [
    index("device_alerts_tenant_status_idx").on(t.tenantId, t.status),
    index("device_alerts_device_type_status_idx").on(
      t.deviceId,
      t.alertType,
      t.status,
    ),
  ],
);

export type Tenant = typeof tenants.$inferSelect;
export type User = typeof users.$inferSelect;
export type Membership = typeof memberships.$inferSelect;
export type UserIdentity = typeof userIdentities.$inferSelect;
export type PlatformAssignment = typeof platformAssignments.$inferSelect;
export type Device = typeof devices.$inferSelect;
export type Content = typeof contents.$inferSelect;
export type Playlist = typeof playlists.$inferSelect;
export type MediaAsset = typeof mediaAssets.$inferSelect;
export type Schedule = typeof schedules.$inferSelect;
export type ScheduleTarget = typeof scheduleTargets.$inferSelect;
export type DeviceCommandInboxRow = typeof deviceCommandInbox.$inferSelect;
export type EntitlementDefinition = typeof entitlementDefinitions.$inferSelect;
export type Plan = typeof plans.$inferSelect;
export type PlanEntitlement = typeof planEntitlements.$inferSelect;
export type TenantPlan = typeof tenantPlans.$inferSelect;
export type StorageReservationRow = typeof storageReservations.$inferSelect;
export type TenantStorageConfig = typeof tenantStorageConfigs.$inferSelect;
export type ProofOfPlayEvent = typeof proofOfPlayEvents.$inferSelect;
export type DeviceAlert = typeof deviceAlerts.$inferSelect;
