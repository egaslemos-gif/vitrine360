/**
 * D — verificação do mapa de hunks A/B/C (sem tocar no índice nem no working tree).
 *
 * 1. Extrai o diff -U0 dos ficheiros A/B/C do working tree.
 * 2. Filtra APENAS os hunks classificados como A/B/C (exclui Drive-MT e PLAYER-PRO).
 * 3. Reconstrói ficheiros HEAD numa pasta temporária e verifica `git apply --check`.
 *
 * Não faz git add / commit / stash. Não modifica o repo.
 */
import { execFileSync, execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const REPO = path.resolve(__dirname, "..", "..");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "v360-d-hunks-"));

// Ficheiros 100% A/B/C (todos os hunks entram)
const PURE = [
  "src/app/admin/playlists/actions.ts", // B
  "src/features/playlists/playlist-builder.tsx", // B
  "src/player/playback/media-types.ts", // C
  "src/player/cache/indexed-db.ts", // C
  "src/player/sync/engine.ts", // C
];

// Ficheiros mistos: manter apenas hunks cujo cabeçalho @@ -X corresponde a estas linhas HEAD
const MIXED_KEEP: Record<string, number[]> = {
  // A — schema Zod nullable + tratamento de null no updateContent
  "src/services/contents.ts": [30, 155, 159, 1399, 1431],
  // C — createObjectUrl com mimeType (HEAD~666) + bloco offline MEDIA_LOAD_ERROR (HEAD~675)
  "src/player/playback/playback-renderer-adapter.tsx": [666, 675],
};

const ALL = [...PURE, ...Object.keys(MIXED_KEEP)];

function git(args: string[], cwd = REPO): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

const fullDiff = git(["diff", "-U0", "--", ...ALL]);

// dividir em secções por ficheiro
const fileSections = fullDiff.split(/(?=^diff --git )/m).filter(Boolean);

let kept = 0;
let dropped = 0;
const selectiveParts: string[] = [];
for (const section of fileSections) {
  const m = section.match(/^diff --git a\/(\S+) b\/(\S+)/);
  if (!m) continue;
  const file = m[2];
  if (PURE.includes(file)) {
    selectiveParts.push(section);
    kept += section.split(/^@@ /m).length - 1;
    continue;
  }
  const keepLines = MIXED_KEEP[file];
  if (!keepLines) continue;
  const headerEnd = section.indexOf("@@ ");
  const header = section.slice(0, headerEnd);
  const hunks = section.slice(headerEnd).split(/(?=^@@ )/m).filter(Boolean);
  const keptHunks: string[] = [];
  for (const hunk of hunks) {
    const hm = hunk.match(/^@@ -(\d+)/);
    if (!hm) continue;
    if (keepLines.includes(Number(hm[1]))) {
      keptHunks.push(hunk);
      kept++;
    } else {
      dropped++;
    }
  }
  if (keptHunks.length > 0) selectiveParts.push(header + keptHunks.join(""));
}

const selectivePatch = selectiveParts.join("");
fs.writeFileSync(path.join(TMP, "selective-abc.patch"), selectivePatch);
console.log(`hunks incluídos: ${kept} · excluídos (Drive-MT/PLAYER-PRO): ${dropped}`);

// reconstruir HEAD em TMP e verificar aplicação
for (const f of ALL) {
  const content = git(["show", `HEAD:${f}`]);
  const dest = path.join(TMP, f);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, content);
}
execSync(
  `git apply --unidiff-zero --check --verbose "${path.join(TMP, "selective-abc.patch")}"`,
  { cwd: TMP, stdio: "pipe" },
);
console.log("git apply --check: OK — hunks A/B/C aplicam limpeza­mente sobre HEAD");

// aplicar de facto e confirmar que os ficheiros puros ficam iguais ao working tree
execSync(`git apply --unidiff-zero "${path.join(TMP, "selective-abc.patch")}"`, {
  cwd: TMP,
  stdio: "pipe",
});
for (const f of PURE) {
  const applied = fs.readFileSync(path.join(TMP, f), "utf8").replace(/\r\n/g, "\n");
  const worktree = fs.readFileSync(path.join(REPO, f), "utf8").replace(/\r\n/g, "\n");
  if (applied !== worktree) {
    throw new Error(`ficheiro puro diverge após apply: ${f}`);
  }
}
console.log("ficheiros puros A/B/C: HEAD+hunks == working tree (sem perdas)");

// nos mistos: confirmar que NENHUMA linha dos hunks excluídos está presente
const headContents = git(["show", "HEAD:src/services/contents.ts"]);
const appliedContents = fs
  .readFileSync(path.join(TMP, "src/services/contents.ts"), "utf8")
  .replace(/\r\n/g, "\n");
if (/resolveMediaStorageFor|resolveDeclaredMediaMime|google_drive/.test(appliedContents)) {
  throw new Error("contents.ts aplicado contém marcas Drive-MT — classificação errada");
}
if (!/nullable\(\)\.optional\(\)/.test(appliedContents)) {
  throw new Error("contents.ts aplicado NÃO contém o fix A (.nullable().optional())");
}
const appliedAdapter = fs
  .readFileSync(path.join(TMP, "src/player/playback/playback-renderer-adapter.tsx"), "utf8")
  .replace(/\r\n/g, "\n");
if (!/createObjectUrl\(assetId, asset\?\.mimeType\)/.test(appliedAdapter)) {
  throw new Error("adapter aplicado NÃO contém o fix C (createObjectUrl mimeType)");
}
if (!/Media unavailable offline/.test(appliedAdapter)) {
  throw new Error("adapter aplicado NÃO contém o bloco offline C");
}
if (/coverNativeChrome|onAudioBlocked|useSyncExternalStore/.test(appliedAdapter)) {
  throw new Error("adapter aplicado contém marcas PLAYER-PRO — classificação errada");
}
if (headContents === appliedContents) {
  throw new Error("contents.ts não mudou — hunks A não aplicados?");
}
console.log("ficheiros mistos: contêm apenas marcas A/C; Drive-MT/PLAYER-PRO ausentes");

// compilabilidade estática rápida: hunks A/C não introduzem imports novos
const newImports = [...selectivePatch.matchAll(/^\+import .*$/gm)];
if (newImports.length > 0) {
  throw new Error("patch selectivo introduz imports — rever: " + newImports.map((x) => x[0]).join("; "));
}
console.log("patch selectivo não introduz imports novos (compile-safe em HEAD)");

fs.rmSync(TMP, { recursive: true, force: true });
console.log("\nHUNK-MAP-VERIFY: PASS");
