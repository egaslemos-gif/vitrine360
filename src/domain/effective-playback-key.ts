import type { EffectivePlaybackState } from "@/domain/playback-resolver";

/** Stable fingerprint of what Sync should publish for a device. */
export function effectivePlaybackKey(
  state: Pick<
    EffectivePlaybackState,
    | "source"
    | "playlistId"
    | "scheduleId"
    | "emergencyContentId"
    | "priority"
    | "hybridSchedules"
  >,
): string {
  const base = [
    state.source,
    state.playlistId ?? "",
    state.scheduleId ?? "",
    state.emergencyContentId ?? "",
    state.priority,
  ].join("|");
  if (!state.hybridSchedules || state.hybridSchedules.length <= 1) {
    return base;
  }
  const mix = state.hybridSchedules
    .map((h) => `${h.scheduleId}:${h.playlistId}:${h.weightRatio}`)
    .join(",");
  return `${base}|MIX=${mix}`;
}
