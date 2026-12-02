/**
 * Resolve browser/OS media MIME when File.type is empty or generic.
 * Server must still validate against the allowlist after resolution.
 */

const EXT_MIME: Record<string, string> = {
  mp4: "video/mp4",
  webm: "video/webm",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  aac: "audio/aac",
  ogg: "audio/ogg",
};

/** Infer MIME from filename extension only. */
export function inferMimeFromFileName(fileName: string): string | null {
  const base = (fileName || "").split(/[/\\]/).pop() ?? "";
  const ext = base.includes(".")
    ? base.split(".").pop()!.toLowerCase()
    : "";
  if (!ext || !/^[a-z0-9]{1,8}$/.test(ext)) return null;
  return EXT_MIME[ext] ?? null;
}

/**
 * Prefer a specific declared MIME; if missing or octet-stream, infer from name.
 * Does not expand the allowlist — callers must still validate.
 */
export function resolveDeclaredMediaMime(
  declared: string | undefined | null,
  fileName: string,
): string {
  const d = (declared || "").trim().toLowerCase();
  if (d && d !== "application/octet-stream") return d;
  return inferMimeFromFileName(fileName) ?? (d || "application/octet-stream");
}
