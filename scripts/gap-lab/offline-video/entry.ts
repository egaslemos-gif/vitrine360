/**
 * Entry do bundle de browser para C (vídeo offline).
 * Importa APENAS código real do player — sem reimplementações.
 */
import { downloadAsset } from "@/player/sync/engine";
import {
  hasAsset,
  getAssetBlob,
  createObjectUrl,
  clearAllPlayerData,
} from "@/player/cache/indexed-db";
import { classifyMediaError } from "@/player/playback/media-types";

async function sha256HexOfBlob(blob: Blob): Promise<string> {
  // Verificação do LADO DO TESTE (não faz parte da lógica da app).
  const buf = await blob.arrayBuffer();
  const hash = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function generateTestVideo(mimeCandidates: string[]): Promise<{
  bytes: ArrayBuffer;
  mimeType: string;
  size: number;
}> {
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 240;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas 2d indisponível");
  const stream = canvas.captureStream(30);
  const mime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m));
  if (!mime) throw new Error("MediaRecorder sem codec suportado");
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 400_000 });
  const chunks: BlobPart[] = [];
  rec.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };
  const stopped = new Promise<void>((resolve) => {
    rec.onstop = () => resolve();
  });
  let frame = 0;
  const started = Date.now();
  rec.start(100);
  await new Promise<void>((resolve) => {
    const draw = () => {
      ctx.fillStyle = `hsl(${frame * 7 % 360} 70% 45%)`;
      ctx.fillRect(0, 0, 320, 240);
      ctx.fillStyle = "#fff";
      ctx.fillRect((frame * 5) % 300, 100, 20, 40);
      ctx.font = "20px sans-serif";
      ctx.fillText(String(frame), 10, 30);
      frame++;
      if (Date.now() - started < 1200) requestAnimationFrame(draw);
      else resolve();
    };
    draw();
  });
  rec.stop();
  await stopped;
  const blob = new Blob(chunks, { type: mime });
  const bytes = await blob.arrayBuffer();
  stream.getTracks().forEach((t) => t.stop());
  if (bytes.byteLength < 10_000) throw new Error(`vídeo gerado demasiado pequeno: ${bytes.byteLength}`);
  return { bytes, mimeType: mime, size: bytes.byteLength };
}

(window as unknown as { __v360c: unknown }).__v360c = {
  downloadAsset,
  hasAsset,
  getAssetBlob,
  createObjectUrl,
  clearAllPlayerData,
  classifyMediaError,
  sha256HexOfBlob,
  generateTestVideo,
};
