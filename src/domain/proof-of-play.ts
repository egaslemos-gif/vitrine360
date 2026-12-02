/** PRD Mestre §5.3 — Proof of Play domain constants. */

export const PROOF_OF_PLAY_STATUSES = [
  "PLAYED",
  "PARTIAL",
  "SKIPPED",
  "ERROR",
] as const;

export type ProofOfPlayStatus = (typeof PROOF_OF_PLAY_STATUSES)[number];

export function isProofOfPlayStatus(value: unknown): value is ProofOfPlayStatus {
  return (
    typeof value === "string" &&
    (PROOF_OF_PLAY_STATUSES as readonly string[]).includes(value)
  );
}

/** Max events accepted in a single POST /api/device/pop batch. */
export const POP_BATCH_MAX = 100;
