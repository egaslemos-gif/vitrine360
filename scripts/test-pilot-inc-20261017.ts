/**
 * Pilot INC-20261017 regression — isolated fixtures (no Preview / no DB).
 *
 * INC-001: Next on single-item timer playlist must not park on LOADING.
 * INC-002: TEXT canvas markers align with chrome type/title contract.
 *
 * Run: npx tsx scripts/test-pilot-inc-20261017.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { PlaybackPlaylistItem } from "../src/domain/playback-state";
import { PlaybackController } from "../src/player/playback/playback-controller";

const ROOT = path.resolve(".");

type Result = { id: string; name: string; pass: boolean; detail?: string };
const results: Result[] = [];

function test(id: string, name: string, fn: () => void): void {
  try {
    fn();
    results.push({ id, name, pass: true });
    console.log(`PASS ${id} ${name}`);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    results.push({ id, name, pass: false, detail });
    console.error(`FAIL ${id} ${name}: ${detail}`);
  }
}

function textItem(id: string, durationMs = 10_000): PlaybackPlaylistItem {
  return {
    playlistItemId: `pi_${id}`,
    contentId: id,
    type: "TEXT",
    durationMs,
    title: "Vitrine360 pronta",
  };
}

function videoItem(id: string): PlaybackPlaylistItem {
  return {
    playlistItemId: `pi_${id}`,
    contentId: id,
    type: "VIDEO",
    durationMs: 0,
    title: "Video",
  };
}

function imageItem(id: string, durationMs = 5000): PlaybackPlaylistItem {
  return {
    playlistItemId: `pi_${id}`,
    contentId: id,
    type: "IMAGE",
    durationMs,
    title: "Image",
  };
}

function loadPlaying(
  items: PlaybackPlaylistItem[],
  durationMs = 10_000,
): PlaybackController {
  const c = new PlaybackController();
  c.dispatch({
    type: "LOAD_PLAYLIST",
    playlistId: "pilot-fixture",
    manifestVersion: 1,
    items,
  });
  c.dispatch({ type: "SET_REPEAT_MODE", mode: "PLAYLIST" });
  const gen = c.getGeneration();
  c.dispatch({ type: "MEDIA_READY", durationMs, generation: gen });
  assert.equal(c.getState().status, "PLAYING");
  return c;
}

function main(): void {
  console.log("PILOT INC-20261017 — regression\n");

  test("INC001-01", "single TEXT Next → PLAYING (not stuck LOADING)", () => {
    const c = loadPlaying([textItem("t1")]);
    const gen = c.getGeneration();
    c.dispatch({ type: "NEXT" });
    const s = c.getState();
    assert.equal(s.status, "PLAYING");
    assert.equal(s.currentItemIndex, 0);
    assert.equal(s.positionMs, 0);
    assert.ok(s.generation > gen);
  });

  test("INC001-02", "multi-item TEXT→VIDEO→IMAGE progression", () => {
    const c = loadPlaying(
      [textItem("t"), videoItem("v"), imageItem("i")],
      8000,
    );
    c.dispatch({ type: "NEXT" });
    assert.equal(c.getState().currentContentId, "v");
    assert.equal(c.getState().status, "LOADING");
    c.dispatch({
      type: "MEDIA_READY",
      durationMs: 5000,
      generation: c.getGeneration(),
    });
    c.dispatch({ type: "NEXT" });
    assert.equal(c.getState().currentContentId, "i");
    assert.equal(c.getState().status, "LOADING");
    c.dispatch({
      type: "MEDIA_READY",
      durationMs: 5000,
      generation: c.getGeneration(),
    });
    assert.equal(c.getState().status, "PLAYING");
  });

  test("INC001-03", "media error then Play recovers", () => {
    const c = loadPlaying([textItem("t1")]);
    const gen = c.getGeneration();
    c.dispatch({
      type: "MEDIA_ERROR",
      code: "MEDIA_LOAD_ERROR",
      message: "fixture",
      recoverable: true,
      generation: gen,
    });
    assert.equal(c.getState().status, "ERROR");
    c.dispatch({ type: "PLAY" });
    assert.equal(c.getState().status, "LOADING");
    c.dispatch({
      type: "MEDIA_READY",
      durationMs: 10_000,
      generation: c.getGeneration(),
    });
    assert.equal(c.getState().status, "PLAYING");
  });

  test("INC002-01", "TEXT renderer exposes canvas identity attrs", () => {
    const adapter = fs.readFileSync(
      path.join(ROOT, "src/player/playback/playback-renderer-adapter.tsx"),
      "utf8",
    );
    assert.match(adapter, /data-media-kind="text"/);
    assert.match(adapter, /data-content-title/);
    assert.match(adapter, /data-content-body/);
    assert.match(adapter, /data-content-id/);
  });

  test("INC002-02", "chrome uses currentContentType + itemTitle", () => {
    const controls = fs.readFileSync(
      path.join(ROOT, "src/player/playback/playback-controls.tsx"),
      "utf8",
    );
    assert.ok(controls.includes("currentContentType"));
    assert.ok(controls.includes("itemTitle"));
    const app = fs.readFileSync(
      path.join(ROOT, "src/features/player/player-app.tsx"),
      "utf8",
    );
    assert.ok(app.includes("itemTitle={current?.title"));
  });

  test("INC002-03", "default TEXT copy is not empty-state CTA", () => {
    const devices = fs.readFileSync(
      path.join(ROOT, "src/services/devices.ts"),
      "utf8",
    );
    assert.ok(
      !devices.includes("Associe conteúdo para iniciar a apresentação."),
    );
  });

  const failed = results.filter((r) => !r.pass);
  const passed = results.filter((r) => r.pass);
  console.log(`\n${passed.length}/${results.length} passed`);
  if (failed.length) process.exitCode = 1;
}

main();
