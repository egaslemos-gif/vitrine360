/**
 * C-OFFLINE-VIDEO-01 — prova real de vídeo offline (lacuna C).
 *
 * Usa código REAL do player num browser Chromium real (Playwright):
 *   - downloadAsset        (src/player/sync/engine.ts)
 *   - hasAsset/getAssetBlob/createObjectUrl/clearAllPlayerData (src/player/cache/indexed-db.ts)
 *   - classifyMediaError   (src/player/playback/media-types.ts)
 *
 * Cenários:
 *   [UNIT]          classifyMediaError — sanity (já coberto por runtime-playback-05)
 *   [INTEGRATION]   downloadAsset → IndexedDB: MIME re-wrap, bytes SHA-256, tamanho
 *   [INTEGRATION]   cache ausente → createObjectUrl null; erro de rede offline classificado
 *   [INTEGRATION]   ficheiro truncado → "Checksum mismatch", nada cacheado
 *   [INTEGRATION]   >12 MB → { cached:false, skipped:true } (limite MAX_OFFLINE_CACHE_BYTES)
 *   [REAL PLAYBACK] reprodução de <video> a partir de Object URL do IDB com rede OFFLINE
 *
 * Vídeo de teste: WebM/VP8 gerado no próprio browser (canvas.captureStream + MediaRecorder) —
 * Chromium do Playwright não traz H.264; VP8/WebM é o codec real disponível.
 *
 * Sem escrita remota; servidor HTTP temporário em localhost; cleanup no fim.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const REPO = path.resolve(__dirname, "..");
const RUN = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 12);
const TMPDIR = fs.mkdtempSync(path.join(os.tmpdir(), `v360-c-${RUN}-`));
const EVIDENCE_DIR = path.join(REPO, "docs", "diagnostics");
const SCREENSHOT_OUT = path.join(EVIDENCE_DIR, "offline-playback-evidence.png");

// Playwright browsers (sandbox pode apontar para cache vazia)
const HOME = process.env.USERPROFILE ?? os.homedir();
const REAL_BROWSERS = path.join(HOME, "AppData", "Local", "ms-playwright");
if (
  process.platform === "win32" &&
  fs.existsSync(path.join(REAL_BROWSERS, "chromium_headless_shell-1148")) &&
  process.env.PLAYWRIGHT_BROWSERS_PATH !== REAL_BROWSERS
) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = REAL_BROWSERS;
}

const MIME_CANDIDATES = [
  "video/webm;codecs=vp8",
  "video/webm;codecs=vp9",
  "video/webm",
  "video/mp4",
];

type V360C = {
  downloadAsset: (a: {
    id: string;
    url: string;
    checksum: string;
    mimeType?: string;
  }) => Promise<{ cached: boolean; skipped?: boolean }>;
  hasAsset: (id: string, checksum: string) => Promise<boolean>;
  getAssetBlob: (id: string) => Promise<Blob | null>;
  createObjectUrl: (id: string, mime?: string) => Promise<string | null>;
  clearAllPlayerData: () => Promise<void>;
  classifyMediaError: (i: { errorCode?: number | null; online?: boolean | null }) => {
    code: string;
    kind: string;
  };
  sha256HexOfBlob: (b: Blob) => Promise<string>;
  generateTestVideo: (candidates: string[]) => Promise<{
    bytes: ArrayBuffer;
    mimeType: string;
    size: number;
  }>;
};

declare global {
  interface Window {
    __v360c: V360C;
  }
}

function log(s: string) {
  console.log(`\n=== ${s} ===`);
}

async function main() {
  console.log("=== C-OFFLINE-VIDEO-01 ===");
  console.log(`Temp dir: ${TMPDIR}`);

  log("0. Bundle esbuild do código real do player");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const esbuild = require("esbuild") as typeof import("esbuild");
  const bundlePath = path.join(TMPDIR, "bundle.js");
  esbuild.buildSync({
    entryPoints: [path.join(REPO, "scripts", "gap-lab", "offline-video", "entry.ts")],
    bundle: true,
    format: "iife",
    platform: "browser",
    outfile: bundlePath,
    alias: { "@": path.join(REPO, "src") },
    logLevel: "silent",
  });
  console.log(`  ✓ bundle ${Math.round(fs.statSync(bundlePath).size / 1024)} KB`);

  // ---- servidor HTTP temporário ----
  const store = new Map<string, Buffer>();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    if (req.method === "GET" && url.pathname === "/") {
      res.setHeader("content-type", "text/html");
      res.end(
        `<!doctype html><html><body><video id="v" width="320" height="240" muted playsinline></video><script src="/bundle.js"></script></body></html>`,
      );
      return;
    }
    if (req.method === "GET" && url.pathname === "/bundle.js") {
      res.setHeader("content-type", "text/javascript");
      res.end(fs.readFileSync(bundlePath));
      return;
    }
    if (req.method === "GET" && url.pathname === "/media/good.webm") {
      const b = store.get("good")!;
      res.setHeader("content-type", "application/octet-stream"); // força re-wrap via asset.mimeType
      res.setHeader("content-length", String(b.length));
      res.end(b);
      return;
    }
    if (req.method === "GET" && url.pathname === "/media/truncated.webm") {
      const b = store.get("good")!;
      const cut = b.subarray(0, Math.floor(b.length * 0.3));
      res.setHeader("content-type", "application/octet-stream");
      res.setHeader("content-length", String(cut.length));
      res.end(cut);
      return;
    }
    if (req.method === "GET" && url.pathname === "/media/big.bin") {
      const b = store.get("big")!;
      res.setHeader("content-type", "video/webm");
      res.setHeader("content-length", String(b.length));
      res.end(b);
      return;
    }
    if (req.method === "POST" && url.pathname === "/upload") {
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const body = Buffer.concat(chunks);
        const name = url.searchParams.get("name") ?? "good";
        store.set(name, body);
        const sha = crypto.createHash("sha256").update(body).digest("hex");
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ sha256: sha, size: body.length }));
      });
      return;
    }
    res.statusCode = 404;
    res.end("nf");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const PORT = (server.address() as { port: number }).port;
  const BASE = `http://127.0.0.1:${PORT}`;
  console.log(`  ✓ servidor temporário ${BASE}`);

  // import dinâmico DEPOIS de definir PLAYWRIGHT_BROWSERS_PATH (registry lê no import)
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({
    headless: true,
    args: ["--autoplay-policy=no-user-gesture-required"],
  });
  const context = await browser.newContext();
  const page = await context.newPage();
  const results: { label: string; name: string; ok: boolean; detail: string }[] = [];
  const record = (label: string, name: string, ok: boolean, detail: string) => {
    results.push({ label, name, ok, detail });
    console.log(`  ${ok ? "✓" : "✗"} [${label}] ${name} — ${detail}`);
  };

  try {
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => Boolean(window.__v360c), null, { timeout: 15_000 });

    log("1. [PREP] Gerar vídeo WebM/VP8 real no browser");
    const gen = await page.evaluate(async (candidates) => {
      const v = await window.__v360c.generateTestVideo(candidates);
      const res = await fetch(`/upload?name=good`, { method: "POST", body: v.bytes });
      const j = (await res.json()) as { sha256: string; size: number };
      return { ...j, mimeType: v.mimeType };
    }, MIME_CANDIDATES);
    assert.ok(gen.size > 10_000, "vídeo real com tamanho razoável");
    console.log(`  ✓ vídeo gerado: ${gen.size} bytes, ${gen.mimeType}, sha256=${gen.sha256.slice(0, 16)}…`);
    const FULL_SHA = gen.sha256;

    log("2. [INTEGRATION] downloadAsset real → IndexedDB");
    const t1 = await page.evaluate(
      async ({ sha }) => {
        const r = await window.__v360c.downloadAsset({
          id: "good",
          url: "/media/good.webm",
          checksum: `sha256:${sha}`,
          mimeType: "video/webm",
        });
        const present = await window.__v360c.hasAsset("good", `sha256:${sha}`);
        const blob = await window.__v360c.getAssetBlob("good");
        const blobSha = blob ? await window.__v360c.sha256HexOfBlob(blob) : null;
        return {
          result: r,
          present,
          blobSize: blob?.size ?? null,
          blobType: blob?.type ?? null,
          blobSha,
        };
      },
      { sha: FULL_SHA },
    );
    record("INTEGRATION", "downloadAsset cached:true", t1.result.cached === true, JSON.stringify(t1.result));
    record("INTEGRATION", "hasAsset true após download", t1.present === true, `present=${t1.present}`);
    record(
      "INTEGRATION",
      "MIME re-wrap (servidor enviou octet-stream)",
      t1.blobType === "video/webm",
      `IDB blob.type="${t1.blobType}"`,
    );
    record(
      "INTEGRATION",
      "integridade byte-a-byte (SHA-256 IDB == original)",
      t1.blobSha === FULL_SHA && t1.blobSize === gen.size,
      `sha=${t1.blobSha?.slice(0, 16)}… size=${t1.blobSize}`,
    );

    log("3. [REAL PLAYBACK] Reprodução OFFLINE a partir do Object URL do IDB");
    const objUrl = await page.evaluate(async () => {
      const url = await window.__v360c.createObjectUrl("good", "video/webm");
      if (!url) return null;
      const v = document.getElementById("v") as HTMLVideoElement;
      v.src = url;
      return url;
    });
    assert.ok(objUrl?.startsWith("blob:"), "Object URL criado a partir do IDB");
    console.log(`  ✓ Object URL real do IDB: ${objUrl!.slice(0, 40)}…`);
    await context.setOffline(true);
    console.log("  • rede do browser OFFLINE (context.setOffline(true))");
    const play = await page.evaluate(async () => {
      const v = document.getElementById("v") as HTMLVideoElement;
      await v.play();
      const t0 = Date.now();
      // loop simples — sem funções nomeadas internas (tsx injecta __name, que não existe no browser)
      while (true) {
        if (v.error) throw new Error(`MediaError code=${v.error.code}`);
        if (v.currentTime > 0.25 && v.videoWidth > 0) break;
        if (Date.now() - t0 > 8_000) throw new Error("timeout à espera de reprodução");
        await new Promise((r) => setTimeout(r, 100));
      }
      return {
        currentTime: v.currentTime,
        videoWidth: v.videoWidth,
        videoHeight: v.videoHeight,
        error: (v.error as MediaError | null)?.code ?? null,
        readyState: v.readyState,
      };
    });
    record(
      "REAL PLAYBACK",
      "vídeo em cache reproduz com rede offline",
      play.currentTime > 0.25 && play.videoWidth === 320 && play.error === null,
      `currentTime=${play.currentTime.toFixed(2)}s ${play.videoWidth}x${play.videoHeight} readyState=${play.readyState} error=${play.error}`,
    );
    await page.screenshot({ path: SCREENSHOT_OUT });
    console.log(`  ✓ evidência visual: ${path.relative(REPO, SCREENSHOT_OUT)}`);
    await context.setOffline(false);

    log("4. [INTEGRATION] Cache ausente");
    await page.evaluate(async () => {
      await window.__v360c.clearAllPlayerData();
    });
    const t3 = await page.evaluate(async () => {
      const present = await window.__v360c.hasAsset("missing", "sha256:00");
      const url = await window.__v360c.createObjectUrl("missing", "video/webm");
      return { present, url };
    });
    record("INTEGRATION", "hasAsset false para asset ausente", t3.present === false, `present=${t3.present}`);
    record("INTEGRATION", "createObjectUrl null sem cache", t3.url === null, `url=${String(t3.url)}`);
    // erro de rede real offline classificado pela função real
    await context.setOffline(true);
    const t3b = await page.evaluate(async () => {
      const v = document.getElementById("v") as HTMLVideoElement;
      const outcome = await new Promise<{ errorCode: number | null }>((resolve) => {
        const timer = setTimeout(() => resolve({ errorCode: v.error ? v.error.code : -1 }), 6_000);
        v.addEventListener(
          "error",
          () => {
            clearTimeout(timer);
            resolve({ errorCode: v.error ? v.error.code : null });
          },
          { once: true },
        );
        v.src = "/media/good.webm"; // remoto; browser offline
        v.load();
      });
      const cls = window.__v360c.classifyMediaError({
        errorCode: outcome.errorCode,
        online: navigator.onLine,
      });
      return { ...outcome, online: navigator.onLine, cls };
    });
    await context.setOffline(false);
    record(
      "INTEGRATION",
      "erro de rede offline → classifyMediaError real",
      t3b.errorCode !== -1 && t3b.cls.code === "MEDIA_LOAD_ERROR" && t3b.cls.kind === "network",
      `MediaError.code=${t3b.errorCode} online=${t3b.online} → ${t3b.cls.code}/${t3b.cls.kind}`,
    );

    log("5. [INTEGRATION] Ficheiro incompleto/corrompido (checksum mismatch)");
    const t4 = await page.evaluate(
      async ({ sha }) => {
        let thrown: string | null = null;
        try {
          await window.__v360c.downloadAsset({
            id: "trunc",
            url: "/media/truncated.webm",
            checksum: `sha256:${sha}`,
            mimeType: "video/webm",
          });
        } catch (e) {
          thrown = e instanceof Error ? e.message : String(e);
        }
        const present = await window.__v360c.hasAsset("trunc", `sha256:${sha}`);
        const blob = await window.__v360c.getAssetBlob("trunc");
        return { thrown, present, hasBlob: blob !== null };
      },
      { sha: FULL_SHA },
    );
    record(
      "INTEGRATION",
      "downloadAsset rejeita bytes truncados",
      Boolean(t4.thrown?.includes("Checksum mismatch")),
      `thrown="${t4.thrown}"`,
    );
    record(
      "INTEGRATION",
      "nada fica cacheado após falha de checksum",
      t4.present === false && t4.hasBlob === false,
      `present=${t4.present} hasBlob=${t4.hasBlob}`,
    );

    log("6. [INTEGRATION] Vídeo acima do limite de 12 MB");
    await page.evaluate(async () => {
      const big = new Uint8Array(13 * 1024 * 1024);
      globalThis.crypto.getRandomValues(big.subarray(0, 64 * 1024)); // alguma entropia
      await fetch("/upload?name=big", { method: "POST", body: big });
    });
    const t5 = await page.evaluate(async () => {
      const r = await window.__v360c.downloadAsset({
        id: "big",
        url: "/media/big.bin",
        checksum: "",
        mimeType: "video/webm",
      });
      const blob = await window.__v360c.getAssetBlob("big");
      return { r, hasBlob: blob !== null };
    });
    record(
      "INTEGRATION",
      ">12 MB → { cached:false, skipped:true }",
      t5.r.cached === false && t5.r.skipped === true,
      JSON.stringify(t5.r),
    );
    record("INTEGRATION", "asset grande NÃO entra no IDB", t5.hasBlob === false, `hasBlob=${t5.hasBlob}`);

    log("7. [UNIT] classifyMediaError — sanity");
    const t6 = await page.evaluate(async () => {
      return {
        unsupported: window.__v360c.classifyMediaError({ errorCode: 4, online: true }),
        decode: window.__v360c.classifyMediaError({ errorCode: 3, online: true }),
        aborted: window.__v360c.classifyMediaError({ errorCode: 1, online: true }),
      };
    });
    record(
      "UNIT",
      "classificação 4/3/1",
      t6.unsupported.code === "MEDIA_UNSUPPORTED" &&
        t6.decode.code === "MEDIA_DECODE_ERROR" &&
        t6.aborted.code === "MEDIA_LOAD_ERROR",
      JSON.stringify(t6),
    );

    const failed = results.filter((r) => !r.ok);
    console.log("\n----------------------------------------");
    for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  [${r.label}] ${r.name}`);
    console.log("----------------------------------------");
    if (failed.length > 0) throw new Error(`${failed.length} asserções falharam`);
    console.log("C-OFFLINE-VIDEO-01: PASS");
  } finally {
    await browser.close().catch(() => undefined);
    server.close();
    try {
      fs.rmSync(TMPDIR, { recursive: true, force: true });
      console.log("  ✓ temp dir removido");
    } catch {
      console.log(`TMPDIR=${TMPDIR} (limpar manualmente)`);
    }
  }
}

main().catch((e) => {
  console.error("C-OFFLINE-VIDEO-01 FAILED:", e);
  try {
    fs.rmSync(TMPDIR, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
  process.exit(1);
});
