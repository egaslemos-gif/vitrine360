"use client";

import { useState, useRef } from "react";
import Script from "next/script";

export default function FfmpegLabPage() {
  const [loaded, setLoaded] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  const [fileInfo, setFileInfo] = useState<any>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  
  const ffmpegRef = useRef<any>(null);
  const fileRef = useRef<File | null>(null);

  const addLog = (msg: string) => {
    setLogs((prev) => [...prev, msg]);
  };

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      fileRef.current = file;
      setFileInfo({
        name: file.name,
        size: file.size,
        type: file.type,
      });
      setResultUrl(null);
      setLogs([]);
      addLog(`File selected: ${file.name} (${(file.size / 1024 / 1024).toFixed(2)} MB)`);
    }
  };

  const loadFfmpeg = async () => {
    console.log("loadFfmpeg triggered");
    addLog("Loading local FFmpeg (Single-Thread)...");
    // @ts-ignore
    if (!window.FFmpegWASM || !window.FFmpegUtil) {
      console.log("Missing UMD exports");
      addLog("FFmpeg UMD not ready on window object.");
      return;
    }
    
    console.log("Initializing FFmpeg...");
    // @ts-ignore
    const { FFmpeg } = window.FFmpegWASM;
    const ffmpeg = new FFmpeg();
    ffmpeg.on('log', ({ message }: any) => addLog(message));
    ffmpegRef.current = ffmpeg;

    try {
      const baseURL = window.location.origin + '/ffmpeg';
      console.log("Calling ffmpeg.load...");
      await ffmpeg.load({
        coreURL: `${baseURL}/ffmpeg-core.js`,
        wasmURL: `${baseURL}/ffmpeg-core.wasm`,
        classWorkerURL: `${baseURL}/814.ffmpeg.js`
      });
      setLoaded(true);
      console.log("Load finished successfully");
      addLog("FFmpeg Single-Thread loaded and ready!");
    } catch (err: any) {
      console.log("Load failed:", err);
      addLog(`Error loading FFmpeg: ${err.message}`);
    }
  };

  const runFastStart = async () => {
    if (!fileRef.current || !ffmpegRef.current) return;
    setIsProcessing(true);
    addLog("Starting process...");
    
    try {
      const ffmpeg = ffmpegRef.current;
      // @ts-ignore
      const { fetchFile } = window.FFmpegUtil;
      
      const inputName = 'input.mp4';
      const outputName = 'output_faststart.mp4';
      
      addLog("Fetching file into WASM FS...");
      await ffmpeg.writeFile(inputName, await fetchFile(fileRef.current));
      
      addLog("Running: ffmpeg -i input.mp4 -c copy -movflags +faststart output_faststart.mp4");
      const startTime = performance.now();
      
      await ffmpeg.exec(['-i', inputName, '-c', 'copy', '-movflags', '+faststart', outputName]);
      
      const duration = ((performance.now() - startTime) / 1000).toFixed(2);
      addLog(`Execution completed in ${duration} seconds.`);
      
      addLog("Reading result from WASM FS...");
      const data = await ffmpeg.readFile(outputName);
      
      const blob = new Blob([data.buffer], { type: 'video/mp4' });
      const url = URL.createObjectURL(blob);
      setResultUrl(url);
      
      addLog(`Result ready! Output size: ${(blob.size / 1024 / 1024).toFixed(2)} MB.`);
    } catch (err: any) {
      addLog(`Processing error: ${err.message}`);
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="p-8 max-w-4xl mx-auto flex flex-col gap-6">
      <Script src="/ffmpeg/ffmpeg.js" strategy="beforeInteractive" />
      <Script src="/ffmpeg/util.js" strategy="beforeInteractive" />
      
      <div>
        <h1 className="text-2xl font-bold">FFmpeg.wasm FastStart PoC (PLAYER-PRO-05F)</h1>
        <p className="text-gray-600 mt-2">
          This is an isolated experiment to run `-movflags +faststart` directly in the browser 
          using a local Single-Threaded WASM instance.
        </p>
      </div>

      <div className="p-4 border rounded bg-white shadow-sm flex flex-col gap-4">
        <div>
          <label className="font-semibold block mb-1">1. Select MP4 File</label>
          <input id="video-input" type="file" accept="video/mp4" onChange={handleFile} />
        </div>

        {fileInfo && (
          <div className="text-sm bg-gray-50 p-2 rounded">
            <strong>Selected:</strong> {fileInfo.name} ({Math.round(fileInfo.size / 1024 / 1024)} MB)
          </div>
        )}

        <div>
          <label className="font-semibold block mb-1">2. Load FFmpeg Engine</label>
          <button 
            id="btn-load"
            onClick={loadFfmpeg} 
            disabled={loaded}
            className="px-4 py-2 bg-blue-600 text-white rounded disabled:opacity-50"
          >
            {loaded ? "Engine Loaded" : "Load Local FFmpeg.wasm (~30MB)"}
          </button>
        </div>

        <div>
          <label className="font-semibold block mb-1">3. Execute FastStart</label>
          <button 
            id="btn-process"
            onClick={runFastStart} 
            disabled={!loaded || !fileInfo || isProcessing}
            className="px-4 py-2 bg-green-600 text-white rounded disabled:opacity-50"
          >
            {isProcessing ? "Processing..." : "Run FastStart (Browser-side)"}
          </button>
        </div>
        
        {resultUrl && (
          <div className="mt-4 p-4 border border-green-200 bg-green-50 rounded">
            <h3 className="font-semibold text-green-800">Success!</h3>
            <a 
              id="btn-download"
              href={resultUrl} 
              download={`faststart_${fileInfo?.name || 'output.mp4'}`}
              className="mt-2 inline-block px-4 py-2 bg-green-700 text-white rounded"
            >
              Download Output MP4
            </a>
          </div>
        )}
      </div>

      <div className="p-4 bg-gray-900 text-green-400 font-mono text-sm rounded shadow-inner h-64 overflow-y-auto">
        <div id="terminal-logs" className="mb-2 text-gray-500">Terminal Output:</div>
        {logs.map((log, i) => (
          <div key={i} className="break-all">{log}</div>
        ))}
        {logs.length === 0 && <div className="text-gray-600">Waiting for actions...</div>}
      </div>
    </div>
  );
}
