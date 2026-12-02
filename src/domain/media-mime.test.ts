import assert from "node:assert/strict";
import test from "node:test";
import {
  inferMimeFromFileName,
  resolveDeclaredMediaMime,
} from "./media-mime";

test("inferMimeFromFileName maps common media extensions", () => {
  assert.equal(
    inferMimeFromFileName("WhatsApp Video 2026-09-19 at 06.30.09.mp4"),
    "video/mp4",
  );
  assert.equal(inferMimeFromFileName("photo.JPEG"), "image/jpeg");
  assert.equal(inferMimeFromFileName("noext"), null);
});

test("resolveDeclaredMediaMime prefers specific declared type", () => {
  assert.equal(
    resolveDeclaredMediaMime("video/webm", "clip.mp4"),
    "video/webm",
  );
});

test("resolveDeclaredMediaMime infers when empty or octet-stream", () => {
  assert.equal(
    resolveDeclaredMediaMime("", "WhatsApp Video 2026-09-19 at 06.30.09.mp4"),
    "video/mp4",
  );
  assert.equal(
    resolveDeclaredMediaMime("application/octet-stream", "demo.mp4"),
    "video/mp4",
  );
  assert.equal(
    resolveDeclaredMediaMime("application/octet-stream", "unknown.bin"),
    "application/octet-stream",
  );
});
