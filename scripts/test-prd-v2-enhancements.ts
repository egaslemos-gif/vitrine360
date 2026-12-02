/**
 * End-to-end verification suite for PRD Mestre v2.0 upgrades:
 * 1. Hybrid playlist interleaving (3:1 = 75% Institutional / 25% Commercial)
 * 2. Approval status filtering (PENDING ads never leak into manifest)
 * 3. EMERGENCY fullscreen takeover (even when device has no default playlist)
 * 4. Proof of Play eventUuid idempotency + ACK + cross-tenant isolation
 * 5. Proactive offline alerts respecting operating hours + storage alerts + self-healing
 * 6. RBAC roles INSTITUTIONAL_EDITOR & ADVERTISER
 */

import assert from "node:assert/strict";
import { config } from "dotenv";
import { eq } from "drizzle-orm";

config({ path: ".env.local" });
config({ path: ".env" });

async function main() {
  const { db, ensureSchema } = await import("../src/db");
  const {
    contents,
    deviceAlerts,
    deviceGroups,
    devices,
    memberships,
    playlistItems,
    playlists,
    proofOfPlayEvents,
    schedules,
    scheduleTargets,
    tenants,
    users,
  } = await import("../src/db/schema");
  const { interleaveHybridPlaylists } = await import(
    "../src/domain/hybrid-interleaver"
  );
  const { hasPermission } = await import("../src/domain/types");
  const { buildDeviceManifest } = await import("../src/services/manifest");
  const { updateContent, listContentsWithUsage } = await import(
    "../src/services/contents"
  );
  const { setMemberAllowedGroups, listWorkspaceMembers } = await import(
    "../src/services/members"
  );
  const { ingestProofOfPlayBatch } = await import(
    "../src/services/proof-of-play"
  );
  const { recordHeartbeat } = await import("../src/services/devices");
  const { isWithinOperatingHours, runOfflineHealthScan } = await import(
    "../src/services/device-alerts"
  );

  console.log("Running PRD v2.0 verification suite…");
  await ensureSchema();

  // ── 1. Pure hybrid interleaver (3:1 = 75% / 25%) ─────────────────────────
  const mixed = interleaveHybridPlaylists([
    { sourceId: "inst", weightRatio: 3, items: ["I1", "I2", "I3", "I4", "I5", "I6"] },
    { sourceId: "comm", weightRatio: 1, items: ["C1", "C2"] },
  ]);
  assert.deepEqual(mixed, ["I1", "I2", "I3", "C1", "I4", "I5", "I6", "C2"]);
  console.log("  ✓ Hybrid interleaver 3:1 (75%/25%) exact");

  // ── 2. RBAC v2.0 permissions ─────────────────────────────────────────────
  assert.equal(hasPermission("INSTITUTIONAL_EDITOR", "manage_contents"), true);
  assert.equal(hasPermission("INSTITUTIONAL_EDITOR", "manage_schedules"), true);
  assert.equal(hasPermission("INSTITUTIONAL_EDITOR", "manage_users"), false);
  assert.equal(hasPermission("ADVERTISER", "view_pop_reports"), true);
  assert.equal(hasPermission("ADVERTISER", "manage_devices"), false);
  console.log("  ✓ RBAC v2.0 roles validated");

  // ── 3. Operating hours window check ──────────────────────────────────────
  const noonUtc = new Date("2026-12-02T12:00:00.000Z");
  const nightUtc = new Date("2026-12-02T23:30:00.000Z");
  const oh = JSON.stringify({ start: "06:30", end: "22:00" });
  assert.equal(isWithinOperatingHours(oh, "UTC", noonUtc), true);
  assert.equal(isWithinOperatingHours(oh, "UTC", nightUtc), false);
  console.log("  ✓ Operating hours nocturnal suppression validated");

  // ── 4. DB integration: Hybrid manifest + PENDING filter + EMERGENCY ──────
  const tid = `test-prdv2-${crypto.randomUUID()}`;
  const otherTid = `test-prdv2-other-${crypto.randomUUID()}`;
  const devId = crypto.randomUUID();
  const plInst = crypto.randomUUID();
  const plComm = crypto.randomUUID();
  const cInst1 = crypto.randomUUID();
  const cInst2 = crypto.randomUUID();
  const cInst3 = crypto.randomUUID();
  const cCommApproved = crypto.randomUUID();
  const cCommPending = crypto.randomUUID();
  const cEmergency = crypto.randomUUID();
  const cOtherTenant = crypto.randomUUID();

  try {
    await db.insert(tenants).values([
      {
        id: tid,
        name: "Universidade Teste PRD v2",
        slug: tid,
        sector: "EDUCATION",
        timezone: "UTC",
        operatingHoursJson: oh,
        status: "ACTIVE",
      },
      {
        id: otherTid,
        name: "Outro Tenant",
        slug: otherTid,
        status: "ACTIVE",
      },
    ]);

    // Relative to the scan instant (noonUtc), not the wall clock, so the test is deterministic.
    const staleTime = new Date(noonUtc.getTime() - 180 * 60_000).toISOString();
    await db.insert(devices).values({
      id: devId,
      tenantId: tid,
      name: "Cantina Bloco A - TV 50",
      deviceCode: `TEST-${tid.slice(-6)}`,
      status: "ACTIVE",
      currentPlaylistId: null,
      lastSeenAt: staleTime,
    });

    await db.insert(playlists).values([
      { id: plInst, tenantId: tid, name: "Institucional", playlistType: "INSTITUTIONAL" },
      { id: plComm, tenantId: tid, name: "Comercial DOOH", playlistType: "COMMERCIAL" },
    ]);

    await db.insert(contents).values([
      { id: cInst1, tenantId: tid, type: "TEXT", title: "Aviso 1", category: "INSTITUTIONAL", approvalStatus: "APPROVED", status: "ACTIVE", durationMs: 10000 },
      { id: cInst2, tenantId: tid, type: "TEXT", title: "Aviso 2", category: "INSTITUTIONAL", approvalStatus: "APPROVED", status: "ACTIVE", durationMs: 10000 },
      { id: cInst3, tenantId: tid, type: "TEXT", title: "Aviso 3", category: "INSTITUTIONAL", approvalStatus: "APPROVED", status: "ACTIVE", durationMs: 10000 },
      { id: cCommApproved, tenantId: tid, type: "TEXT", title: "Anúncio Aprovado", category: "COMMERCIAL", advertiserName: "Café Central", approvalStatus: "APPROVED", status: "ACTIVE", durationMs: 10000 },
      { id: cCommPending, tenantId: tid, type: "TEXT", title: "Anúncio Pendente", category: "COMMERCIAL", advertiserName: "Loja X", approvalStatus: "PENDING", status: "ACTIVE", durationMs: 10000 },
      { id: cEmergency, tenantId: tid, type: "NOTICE", title: "ALERTA DE SEGURANÇA", category: "EMERGENCY", approvalStatus: "APPROVED", status: "ACTIVE", durationMs: 15000, payload: JSON.stringify({ message: "Evacuar Bloco B" }) },
      { id: cOtherTenant, tenantId: otherTid, type: "TEXT", title: "Outro", status: "ACTIVE", durationMs: 10000 },
    ]);

    await db.insert(playlistItems).values([
      { id: crypto.randomUUID(), playlistId: plInst, contentId: cInst1, position: 0 },
      { id: crypto.randomUUID(), playlistId: plInst, contentId: cInst2, position: 1 },
      { id: crypto.randomUUID(), playlistId: plInst, contentId: cInst3, position: 2 },
      { id: crypto.randomUUID(), playlistId: plComm, contentId: cCommApproved, position: 0 },
      { id: crypto.randomUUID(), playlistId: plComm, contentId: cCommPending, position: 1 },
    ]);

    const schedInst = crypto.randomUUID();
    const schedComm = crypto.randomUUID();
    await db.insert(schedules).values([
      { id: schedInst, tenantId: tid, name: "Inst 3x", playlistId: plInst, priority: "NORMAL", weightRatio: 3, daysOfWeek: "[]", active: true },
      { id: schedComm, tenantId: tid, name: "Comm 1x", playlistId: plComm, priority: "NORMAL", weightRatio: 1, daysOfWeek: "[]", active: true },
    ]);
    await db.insert(scheduleTargets).values([
      { id: crypto.randomUUID(), scheduleId: schedInst, targetType: "ALL", targetId: null },
      { id: crypto.randomUUID(), scheduleId: schedComm, targetType: "ALL", targetId: null },
    ]);

    const [devRow] = await db.select().from(devices).where(eq(devices.id, devId)).limit(1);
    const hybridManifest = await buildDeviceManifest(devRow!);
    assert.ok(hybridManifest.playlist, "Hybrid manifest should contain playlist");
    const ids = hybridManifest.playlist.items.map((i) => i.contentId);
    assert.deepEqual(ids, [cInst1, cInst2, cInst3, cCommApproved]);
    assert.equal(ids.includes(cCommPending), false, "PENDING ads must never appear in manifest");
    console.log("  ✓ Hybrid manifest 3:1 + PENDING approval filter passed");

    // EMERGENCY fullscreen override (works even with currentPlaylistId = null)
    const schedEmerg = crypto.randomUUID();
    await db.insert(schedules).values({
      id: schedEmerg,
      tenantId: tid,
      name: "Emergência Teste",
      contentId: cEmergency,
      priority: "EMERGENCY",
      daysOfWeek: "[]",
      active: true,
    });
    await db.insert(scheduleTargets).values({
      id: crypto.randomUUID(),
      scheduleId: schedEmerg,
      targetType: "DEVICE",
      targetId: devId,
    });

    const emergManifest = await buildDeviceManifest(devRow!);
    assert.equal(emergManifest.effectivePlayback?.source, "EMERGENCY");
    assert.equal(emergManifest.playlist?.items.length, 1);
    assert.equal(emergManifest.playlist?.items[0]?.contentId, cEmergency);
    console.log("  ✓ EMERGENCY fullscreen takeover passed");

    // ── 5. Proof of Play eventUuid idempotency + cross-tenant protection ────
    const evUuid = crypto.randomUUID();
    const pop1 = await ingestProofOfPlayBatch({
      tenantId: tid,
      deviceId: devId,
      events: [
        {
          eventUuid: evUuid,
          contentId: cCommApproved,
          playlistId: plComm,
          playlistItemId: "slot-1",
          startedAt: new Date().toISOString(),
          endedAt: new Date().toISOString(),
          durationMs: 10000,
          expectedDurationMs: 10000,
          completionRatio: 1,
          status: "PLAYED",
        },
        {
          eventUuid: crypto.randomUUID(),
          contentId: cOtherTenant,
          startedAt: new Date().toISOString(),
          status: "PLAYED",
        },
      ],
    });
    assert.equal(pop1.accepted, 1);
    assert.equal(pop1.rejected.length, 1);
    assert.equal(pop1.rejected[0]?.reason, "CROSS_TENANT_OR_UNKNOWN_CONTENT");
    assert.deepEqual(pop1.acknowledgedEventUuids, [evUuid]);

    const pop2 = await ingestProofOfPlayBatch({
      tenantId: tid,
      deviceId: devId,
      events: [
        {
          eventUuid: evUuid,
          contentId: cCommApproved,
          playlistId: plComm,
          playlistItemId: "slot-1",
          startedAt: new Date().toISOString(),
          durationMs: 10000,
          expectedDurationMs: 10000,
          completionRatio: 1,
          status: "PLAYED",
        },
      ],
    });
    assert.equal(pop2.accepted, 0);
    assert.equal(pop2.duplicates, 1);
    assert.deepEqual(pop2.acknowledgedEventUuids, [evUuid]);
    console.log("  ✓ Proof of Play eventUuid ACK + dedupe + cross-tenant isolation passed");

    // ── 6. Offline alerts (respecting operating hours) + Self-Healing ───────
    await runOfflineHealthScan(90, nightUtc);
    const nightAlerts = await db
      .select()
      .from(deviceAlerts)
      .where(eq(deviceAlerts.deviceId, devId));
    assert.equal(nightAlerts.length, 0, "No offline alert outside operating hours");

    await runOfflineHealthScan(90, noonUtc);
    const dayAlerts = await db
      .select()
      .from(deviceAlerts)
      .where(eq(deviceAlerts.deviceId, devId));
    assert.equal(dayAlerts.length, 1);
    assert.equal(dayAlerts[0]?.alertType, "OFFLINE_CRITICAL");
    assert.equal(dayAlerts[0]?.status, "OPEN");

    await recordHeartbeat({
      deviceId: devId,
      tenantId: tid,
      playerState: "PLAYING",
      storageQuotaBytes: 1_000_000_000,
      storageUsageBytes: 950_000_000,
    });
    const afterHb = await db
      .select()
      .from(deviceAlerts)
      .where(eq(deviceAlerts.deviceId, devId));
    const offlineAlert = afterHb.find((a) => a.alertType === "OFFLINE_CRITICAL");
    const storageAlert = afterHb.find((a) => a.alertType === "STORAGE_LOW");
    assert.equal(offlineAlert?.status, "RESOLVED", "OFFLINE_CRITICAL must self-heal");
    assert.equal(storageAlert?.status, "OPEN", "STORAGE_LOW must open at 95% usage");

    await recordHeartbeat({
      deviceId: devId,
      tenantId: tid,
      playerState: "PLAYING",
      storageQuotaBytes: 1_000_000_000,
      storageUsageBytes: 200_000_000,
    });
    const afterCleanup = await db
      .select()
      .from(deviceAlerts)
      .where(eq(deviceAlerts.deviceId, devId));
    const storageHealed = afterCleanup.find((a) => a.alertType === "STORAGE_LOW");
    assert.equal(storageHealed?.status, "RESOLVED", "STORAGE_LOW must self-heal");
    console.log("  ✓ Offline health scan + operating hours + self-healing passed");

    // 8. Commercial approval workflow (PENDING -> APPROVED) & listing metadata
    await updateContent(
      cCommPending,
      {
        approvalStatus: "APPROVED",
        advertiserName: "Banco Modelo",
        category: "COMMERCIAL",
      },
      tid,
    );
    const listed = await listContentsWithUsage(tid);
    const approvedRow = listed.find((r) => r.id === cCommPending);
    assert.equal(approvedRow?.approvalStatus, "APPROVED");
    assert.equal(approvedRow?.advertiserName, "Banco Modelo");
    assert.equal(approvedRow?.category, "COMMERCIAL");
    console.log("  ✓ Commercial approval workflow + usage metadata passed");

    // 9. Member allowedGroupIdsJson governance
    const adminUserId = crypto.randomUUID();
    const editorUserId = crypto.randomUUID();
    const grpA = crypto.randomUUID();
    await db.insert(deviceGroups).values({
      id: grpA,
      tenantId: tid,
      name: "Campus Beira",
    });
    await db.insert(users).values([
      {
        id: adminUserId,
        email: `admin-${tid.slice(0, 8)}@test.local`,
        name: "Admin Test",
        passwordHash: "hash",
        role: "ADMIN",
        tenantId: tid,
      },
      {
        id: editorUserId,
        email: `inst-${tid.slice(0, 8)}@test.local`,
        name: "Inst Editor",
        passwordHash: "hash",
        role: "INSTITUTIONAL_EDITOR",
        tenantId: tid,
      },
    ]);
    await db.insert(memberships).values([
      {
        id: crypto.randomUUID(),
        userId: adminUserId,
        tenantId: tid,
        role: "ADMIN",
        status: "ACTIVE",
      },
      {
        id: crypto.randomUUID(),
        userId: editorUserId,
        tenantId: tid,
        role: "INSTITUTIONAL_EDITOR",
        status: "ACTIVE",
      },
    ]);
    await setMemberAllowedGroups({
      operatorId: adminUserId,
      tenantId: tid,
      targetUserId: editorUserId,
      allowedGroupIds: [grpA],
    });
    const workspaceMembers = await listWorkspaceMembers(tid);
    const editorMember = workspaceMembers.find((m) => m.id === editorUserId);
    assert.deepEqual(editorMember?.allowedGroupIds, [grpA]);
    console.log("  ✓ Member allowedGroupIdsJson governance passed");

    console.log("\nALL PRD v2.0 TESTS PASSED!");
  } finally {
    await db.delete(proofOfPlayEvents).where(eq(proofOfPlayEvents.tenantId, tid));
    await db.delete(memberships).where(eq(memberships.tenantId, tid));
    await db.delete(users).where(eq(users.tenantId, tid));
    await db.delete(tenants).where(eq(tenants.id, tid));
    await db.delete(tenants).where(eq(tenants.id, otherTid));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
