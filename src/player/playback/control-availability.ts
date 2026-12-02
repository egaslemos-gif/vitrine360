/**
 * RUNTIME-PLAYBACK-04/05 — Which controls are available for media + status.
 * Pure; no DOM. Controller remains defensive regardless.
 *
 * Contract by content type (single source — UI + keyboard must both use this):
 *
 *   VIDEO / AUDIO  — play/pause/stop/nav/restart + seek when duration known + volume/mute
 *   IMAGE / GIF    — play/pause/stop/nav/restart + presentation progress (no seek/volume)
 *   TEXT-like      — TEXT, NOTICE, EVENT, NEWS, QR_CODE: same as IMAGE (timer slides)
 *   CLOCK          — play/pause/stop/nav/restart (no seek/volume; clock keeps ticking visually)
 *   EXPERIENCE     — nav/restart/repeat/fullscreen only; no fake pause/stop/seek/volume
 */

import type { PlaybackState, RepeatMode } from "@/domain/playback-state";

export type ControlKind =
  | "PLAY_PAUSE"
  | "STOP"
  | "NEXT"
  | "PREVIOUS"
  | "RESTART"
  | "SEEK"
  | "VOLUME"
  | "MUTE"
  | "REPEAT"
  | "FULLSCREEN";

export type ControlAvailability = Record<
  ControlKind,
  { enabled: boolean; visible: boolean }
>;

/** Native AV element types — seek + volume apply. */
export function isAvContentType(type: string | null | undefined): boolean {
  const t = (type ?? "").toUpperCase();
  return t === "VIDEO" || t === "AUDIO";
}

/** Still media with a presentation timer (no AV APIs). */
export function isStillContentType(type: string | null | undefined): boolean {
  const t = (type ?? "").toUpperCase();
  return t === "IMAGE" || t === "GIF";
}

/**
 * Textual / payload slides driven by the presentation timer.
 * Never call video/audio APIs for these.
 */
export function isTextLikeContentType(type: string | null | undefined): boolean {
  const t = (type ?? "").toUpperCase();
  return (
    t === "TEXT" ||
    t === "NOTICE" ||
    t === "EVENT" ||
    t === "NEWS" ||
    t === "QR_CODE"
  );
}

export function isExperienceContentType(
  type: string | null | undefined,
): boolean {
  return (type ?? "").toUpperCase() === "EXPERIENCE";
}

export function isClockContentType(type: string | null | undefined): boolean {
  return (type ?? "").toUpperCase() === "CLOCK";
}

/** Types that show a read-only presentation progress bar (not seek). */
export function usesPresentationProgress(
  type: string | null | undefined,
): boolean {
  return isStillContentType(type) || isTextLikeContentType(type);
}

export function resolveControlAvailability(
  state: PlaybackState,
  opts?: { itemCount?: number; fullscreenAvailable?: boolean },
): ControlAvailability {
  const count = opts?.itemCount ?? 1;
  const hasItem = Boolean(state.currentContentId) && state.status !== "IDLE";
  const type = state.currentContentType;
  const loading = state.status === "LOADING";
  const error = state.status === "ERROR";
  const ended = state.status === "ENDED";
  const av = isAvContentType(type);
  const experience = isExperienceContentType(type);

  // Seek only for native AV with known duration — not IMAGE/TEXT/CLOCK/EXPERIENCE.
  const seekable =
    hasItem && av && state.durationMs != null && state.durationMs > 0;

  const navOk = hasItem && count > 0 && !loading;

  return {
    // EXPERIENCE runs in an isolated sandbox with no suspend/stop capability in the runtime
    // bridge: a pause/stop here would only freeze the playlist timer while the content keeps
    // running. No fake pause - the controls are disabled (the rest of the item still advances).
    PLAY_PAUSE: {
      visible: true,
      enabled:
        hasItem &&
        !experience &&
        !ended &&
        (error ? Boolean(state.error?.recoverable) : true),
    },
    STOP: {
      visible: true,
      enabled:
        hasItem &&
        !experience &&
        state.status !== "STOPPED" &&
        state.status !== "IDLE",
    },
    NEXT: { visible: true, enabled: navOk && count > 0 },
    PREVIOUS: { visible: true, enabled: navOk },
    RESTART: { visible: true, enabled: hasItem && !loading },
    SEEK: {
      visible: av,
      enabled: seekable && (state.status === "PLAYING" || state.status === "PAUSED"),
    },
    VOLUME: {
      visible: av && !experience,
      enabled: hasItem && av,
    },
    MUTE: {
      visible: av && !experience,
      enabled: hasItem && av,
    },
    REPEAT: { visible: true, enabled: hasItem },
    FULLSCREEN: {
      visible: true,
      enabled: opts?.fullscreenAvailable !== false,
    },
  };
}

/** Presentation progress bar (read-only) for timer-driven slides — not seek. */
export function showPresentationProgress(state: PlaybackState): boolean {
  return (
    usesPresentationProgress(state.currentContentType) &&
    state.durationMs != null &&
    state.durationMs > 0 &&
    (state.status === "PLAYING" ||
      state.status === "PAUSED" ||
      state.status === "LOADING")
  );
}

export function nextRepeatMode(mode: RepeatMode): RepeatMode {
  if (mode === "NONE") return "PLAYLIST";
  if (mode === "PLAYLIST") return "ITEM";
  return "NONE";
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (target == null || typeof target !== "object") return false;
  const el = target as {
    tagName?: string;
    isContentEditable?: boolean;
    closest?: (selector: string) => unknown;
  };
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (el.isContentEditable) return true;
  if (typeof el.closest === "function") {
    return Boolean(
      el.closest("input, textarea, select, [contenteditable=true]"),
    );
  }
  return false;
}
