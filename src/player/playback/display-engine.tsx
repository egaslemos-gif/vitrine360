/**
 * RUNTIME-PLAYBACK-02 — DisplayEngine orchestration layer.
 *
 * Owns PlaybackController lifecycle, loads/syncs playlist from manifest items,
 * subscribes to PlaybackState, and delegates presentation to PlaybackRendererAdapter.
 *
 * MUST NOT independently own playlist index / NEXT / PREVIOUS / ENDED policy.
 */

"use client";

import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  forwardRef,
  type CSSProperties,
} from "react";
import { PlaybackController } from "@/player/playback/playback-controller";
import { usePlaybackState } from "@/player/playback/use-playback-state";
import { usePlaybackRecovery } from "@/player/playback/use-playback-recovery";
import { PlaybackRendererAdapter } from "@/player/playback/playback-renderer-adapter";
import { DiagnosticOverlay } from "@/player/playback/diagnostic-overlay";
import {
  playlistFingerprint,
  toPlaylistItems,
  type EnginePlaybackItem,
} from "@/player/playback/playlist-map";
import type { PlaybackAction, PlaybackState } from "@/domain/playback-state";

/** @deprecated Prefer EnginePlaybackItem — kept for Experience slide imports. */
export type PlaybackItem = EnginePlaybackItem;

export type DisplayEngineHandle = {
  dispatch: (action: PlaybackAction) => PlaybackState;
  getState: () => PlaybackState;
  getController: () => PlaybackController;
};

const stageStyle: CSSProperties = {
  position: "absolute",
  inset: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  overflow: "hidden",
  boxSizing: "border-box",
};

export type CompletedPlaybackRecord = {
  item: PlaybackItem;
  playlistId: string;
  manifestVersion: number | null;
  startedAtMs: number;
  endedAtMs: number;
  expectedDurationMs: number;
  status: "PLAYED" | "PARTIAL" | "SKIPPED" | "ERROR";
  errorCode?: string | null;
};

export const DisplayEngine = forwardRef<
  DisplayEngineHandle,
  {
    items: PlaybackItem[];
    playlistId?: string;
    manifestVersion?: number | null;
    isEmergency?: boolean;
    onItemChange?: (item: PlaybackItem | null) => void;
    onPlaybackStateChange?: (state: PlaybackState) => void;
    onItemCompleted?: (record: CompletedPlaybackRecord) => void;
  }
>(function DisplayEngine(
  {
    items,
    playlistId = "device-playlist",
    manifestVersion = null,
    isEmergency = false,
    onItemChange,
    onPlaybackStateChange,
    onItemCompleted,
  },
  ref,
) {
  const controllerRef = useRef<PlaybackController | null>(null);
  if (controllerRef.current == null) {
    controllerRef.current = new PlaybackController();
  }
  const controller = controllerRef.current;

  useImperativeHandle(
    ref,
    () => ({
      dispatch: (action) => controller.dispatch(action),
      getState: () => controller.getState(),
      getController: () => controller,
    }),
    [controller],
  );

  const fingerprint = useMemo(() => playlistFingerprint(items), [items]);
  const preferContentIdRef = useRef<string | null>(null);
  const initialLoadRef = useRef(true);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const pendingSyncRef = useRef<{
    playlistId: string;
    manifestVersion: number | null;
    items: ReturnType<typeof toPlaylistItems>;
  } | null>(null);

  // Load / soft-sync playlist — controller is SoT for index.
  // EMERGENCY interrupts immediately; regular updates wait for slide boundary
  // when actively playing so videos/ads are never cut mid-playback (PRD v2.0 §4.3).
  useEffect(() => {
    const playlistItems = toPlaylistItems(itemsRef.current);
    if (initialLoadRef.current || isEmergency) {
      initialLoadRef.current = false;
      pendingSyncRef.current = null;
      controller.dispatch({
        type: "LOAD_PLAYLIST",
        playlistId,
        manifestVersion,
        items: playlistItems,
        startIndex: 0,
      });
      return;
    }

    const currentState = controller.getState();
    const shouldDeferToBoundary =
      currentState.status === "PLAYING" &&
      currentState.currentItemIndex >= 0 &&
      playlistItems.length > 0;

    if (shouldDeferToBoundary) {
      pendingSyncRef.current = {
        playlistId,
        manifestVersion,
        items: playlistItems,
      };
      return;
    }

    pendingSyncRef.current = null;
    controller.dispatch({
      type: "SYNC_PLAYLIST",
      playlistId,
      manifestVersion,
      items: playlistItems,
      preferContentId: preferContentIdRef.current,
    });
  }, [fingerprint, playlistId, manifestVersion, isEmergency, controller]);

  const state = usePlaybackState(controller);
  // Retry once, then skip failed/stalled items so unattended screens never freeze.
  usePlaybackRecovery(controller, state);
  const item =
    items.length > 0 && state.currentItemIndex >= 0
      ? (items[state.currentItemIndex] ?? null)
      : null;

  // Apply deferred manifest swap cleanly at slide transition / end / error boundary.
  const prevIndexForSwapRef = useRef<number>(state.currentItemIndex);
  useEffect(() => {
    const indexChanged = prevIndexForSwapRef.current !== state.currentItemIndex;
    prevIndexForSwapRef.current = state.currentItemIndex;

    const pending = pendingSyncRef.current;
    if (!pending) return;

    if (
      indexChanged ||
      state.status === "ENDED" ||
      state.status === "ERROR" ||
      state.status === "IDLE" ||
      state.status === "STOPPED"
    ) {
      pendingSyncRef.current = null;
      controller.dispatch({
        type: "SYNC_PLAYLIST",
        playlistId: pending.playlistId,
        manifestVersion: pending.manifestVersion,
        items: pending.items,
        preferContentId: preferContentIdRef.current,
      });
    }
  }, [state.currentItemIndex, state.status, controller]);

  // Proof of Play slot tracker: emit completed record when an item finishes, errors, or transitions.
  const activeSlotRef = useRef<{
    key: string;
    item: PlaybackItem;
    playlistId: string;
    manifestVersion: number | null;
    startedAtMs: number;
    emitted: boolean;
  } | null>(null);

  useEffect(() => {
    const now = Date.now();
    const nextKey = item
      ? `${item.playlistItemId}|${state.generation}`
      : null;
    const prev = activeSlotRef.current;

    // Emit completion for previous item when transitioning to a different item/generation
    if (prev && !prev.emitted && prev.key !== nextKey) {
      prev.emitted = true;
      const expected = prev.item.durationMs > 0 ? prev.item.durationMs : 10_000;
      const elapsed = Math.max(0, now - prev.startedAtMs);
      if (elapsed >= 250) {
        onItemCompleted?.({
          item: prev.item,
          playlistId: prev.playlistId,
          manifestVersion: prev.manifestVersion,
          startedAtMs: prev.startedAtMs,
          endedAtMs: now,
          expectedDurationMs: expected,
          status:
            expected > 0 && elapsed / expected < 0.8 ? "PARTIAL" : "PLAYED",
        });
      }
    }

    if (item && (!prev || prev.key !== nextKey)) {
      activeSlotRef.current = {
        key: nextKey!,
        item,
        playlistId,
        manifestVersion,
        startedAtMs: now,
        emitted: false,
      };
    } else if (!item) {
      activeSlotRef.current = null;
    }

    // Also emit immediately on terminal ERROR for the active item
    const cur = activeSlotRef.current;
    if (cur && !cur.emitted && state.status === "ERROR") {
      cur.emitted = true;
      const expected = cur.item.durationMs > 0 ? cur.item.durationMs : 10_000;
      onItemCompleted?.({
        item: cur.item,
        playlistId: cur.playlistId,
        manifestVersion: cur.manifestVersion,
        startedAtMs: cur.startedAtMs,
        endedAtMs: now,
        expectedDurationMs: expected,
        status: "ERROR",
        errorCode: state.error?.code ?? "PLAYBACK_ERROR",
      });
    }
  }, [
    item,
    state.generation,
    state.status,
    state.error?.code,
    playlistId,
    manifestVersion,
    onItemCompleted,
  ]);

  useEffect(() => {
    if (item?.contentId) preferContentIdRef.current = item.contentId;
  }, [item?.contentId]);

  useEffect(() => {
    onItemChange?.(item);
  }, [item, onItemChange]);

  useEffect(() => {
    onPlaybackStateChange?.(state);
  }, [state, onPlaybackStateChange]);

  // Timers cleanup lives in PresentationTimer / adapter.
  // Do NOT STOP on unmount — React Strict Mode remount + SYNC soft-remap
  // would otherwise leave the controller permanently STOPPED.

  if (!items.length) {
    return (
      <div
        style={{
          ...stageStyle,
          background: "#070b14",
          color: "#fff",
          textAlign: "center",
          padding: 24,
        }}
      >
        <div>
          <p
            style={{
              letterSpacing: "0.35em",
              color: "rgba(255,255,255,0.4)",
              fontSize: 14,
            }}
          >
            VITRINE360
          </p>
          <p style={{ marginTop: 24, fontSize: 32, fontWeight: 600 }}>
            NO CONTENT AVAILABLE
          </p>
          <p style={{ marginTop: 12, color: "rgba(255,255,255,0.5)" }}>
            A sincronizar a playlist…
          </p>
        </div>
      </div>
    );
  }

  // Guard: items shrank before SYNC remapped index — never read item.* as null.
  if (!item || state.status === "IDLE") {
    return (
      <div
        style={{
          ...stageStyle,
          background: "#070b14",
          color: "rgba(255,255,255,0.55)",
          textAlign: "center",
        }}
      >
        A carregar playback…
      </div>
    );
  }

  const keepFrame =
    item.type === "VIDEO" ||
    item.type === "AUDIO" ||
    item.transition === "cut";

  return (
    <div
      key={item.playlistItemId}
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        background: "#000",
        color: "#fff",
      }}
      data-playback-status={state.status}
      data-playback-generation={state.generation}
      data-playback-index={state.currentItemIndex}
      data-playback-content={state.currentContentId ?? ""}
    >
      <div
        className={`player-slide-${item.transition || "fade"}`}
        style={{
          position: "absolute",
          inset: 0,
          opacity: state.status === "LOADING" && !keepFrame ? 0.92 : 1,
          transition: keepFrame ? undefined : "opacity 300ms",
        }}
      >
        <PlaybackRendererAdapter
          controller={controller}
          state={state}
          item={item}
        />
        <DiagnosticOverlay state={state} item={item} />
      </div>
    </div>
  );
});
