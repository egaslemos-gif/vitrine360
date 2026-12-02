import { jsonError } from "@/lib/api";
import { requireSession } from "@/lib/auth";

/**
 * Manual folderId paste disabled (Phase 2.2 Option B).
 * Folder is created automatically during OAuth connect.
 */
export async function POST() {
  await requireSession("manage_contents");
  return jsonError(
    "DRIVE_FOLDER_MANUAL_DISABLED — folder is created automatically on connect (Option B)",
    410,
  );
}
