/**
 * PRD Mestre v2.0 §4.2 — Hybrid Playlist Interleaving (Slot Ratio / Mixing).
 *
 * Pure, deterministic weighted interleaver so institutional + commercial
 * playlists share the same screen at configured ratios (e.g., 3:1 = 75%/25%).
 */

export type WeightedPlaylistSource<T> = {
  sourceId: string;
  weightRatio: number;
  items: T[];
};

const MAX_INTERLEAVED_ITEMS = 120;

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.trunc(a));
  let y = Math.abs(Math.trunc(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function lcm(a: number, b: number): number {
  if (a <= 0 || b <= 0) return 1;
  return Math.min(MAX_INTERLEAVED_ITEMS, Math.trunc((a / gcd(a, b)) * b));
}

/**
 * Interleave items from multiple active playlists according to their `weightRatio`.
 *
 * Example:
 * - Institutional [I1, I2, I3, I4, I5, I6] (weight 3)
 * - Commercial    [C1, C2]                 (weight 1)
 * Output: [I1, I2, I3, C1, I4, I5, I6, C2] (exact 75% / 25% slot ratio)
 */
export function interleaveHybridPlaylists<T>(
  sources: WeightedPlaylistSource<T>[],
  maxItems = MAX_INTERLEAVED_ITEMS,
): T[] {
  const nonEmpty = sources
    .filter((s) => s.items.length > 0)
    .map((s) => ({
      sourceId: s.sourceId,
      weight: Math.max(1, Math.min(20, Math.trunc(s.weightRatio || 1))),
      items: s.items,
    }));

  if (nonEmpty.length === 0) return [];
  if (nonEmpty.length === 1) return [...nonEmpty[0]!.items];

  // Number of rounds needed so every source cycles through all its items at least once
  // while preserving exact weight proportions.
  let roundsNeeded = 1;
  for (const s of nonEmpty) {
    const minRounds = Math.ceil(s.items.length / s.weight);
    roundsNeeded = lcm(roundsNeeded, minRounds);
  }

  const perRoundTotal = nonEmpty.reduce((acc, s) => acc + s.weight, 0);
  const maxRounds = Math.max(1, Math.floor(maxItems / Math.max(1, perRoundTotal)));
  const rounds = Math.max(1, Math.min(roundsNeeded, maxRounds));

  const cursors = nonEmpty.map(() => 0);
  const out: T[] = [];

  for (let r = 0; r < rounds; r++) {
    for (let i = 0; i < nonEmpty.length; i++) {
      const src = nonEmpty[i]!;
      for (let w = 0; w < src.weight; w++) {
        if (out.length >= maxItems) return out;
        const idx = cursors[i]! % src.items.length;
        out.push(src.items[idx]!);
        cursors[i] = cursors[i]! + 1;
      }
    }
  }

  return out;
}
