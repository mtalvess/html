import { HandLandmarker, type FaceLandmarker } from '@mediapipe/tasks-vision';

import { DEFAULT_SETTINGS, type PerfMode, type Settings } from '../core/settings';
import { pickVideoMime } from '../export/media';
import { modelRegistry } from '../models/ModelRegistry';
import type { ModelSlot } from '../models/modelValidation';
import { computeImageMetrics, interpretMetrics, type MetricReport } from '../quality/imageMetrics';
import type { Pipeline } from '../pipeline/Pipeline';

export type CheckStatus = 'ok' | 'aviso' | 'falha' | 'info';

export interface Check {
  group: string;
  label: string;
  status: CheckStatus;
  value: string;
  detail?: string;
}

export interface Recommendation {
  mode: PerfMode;
  width: number;
  height: number;
  targetFps: number;
  reasons: string[];
}

export interface DeviceReport {
  startedAt: number;
  durationMs: number;
  checks: Check[];
  problems: string[];
  limitations: string[];
  imageQuality: MetricReport[];
  benchmarks: { faceMs: number | null; segMs: number | null; handMs: number | null; gpuMs: number | null; captureFps: number | null };
  preferCpu: boolean | null;
  recommendation: Recommendation;
  compatible: boolean;
}

export type Progress = (step: string, fraction: number) => void;

function wasmSimdSupported(): boolean {
  // Módulo mínimo com uma instrução v128 (i8x16.splat)
  const bytes = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
  try {
    return WebAssembly.validate(bytes);
  } catch {
    return false;
  }
}

async function measureCaptureFps(video: HTMLVideoElement, ms = 2000): Promise<number | null> {
  if (!('requestVideoFrameCallback' in video)) return null;
  return new Promise((resolve) => {
    let n = 0;
    let first = 0;
    let handle = 0;
    const cb = (now: number) => {
      if (!first) first = now;
      n++;
      if (now - first < ms) handle = video.requestVideoFrameCallback(cb);
      else resolve(((n - 1) * 1000) / (now - first));
    };
    handle = video.requestVideoFrameCallback(cb);
    setTimeout(() => {
      video.cancelVideoFrameCallback(handle);
      resolve(n > 1 && first ? ((n - 1) * 1000) / (performance.now() - first) : 0);
    }, ms + 1500);
  });
}

function frameSnapshot(video: HTMLVideoElement, maxW = 640): ImageData | null {
  if (!video.videoWidth) return null;
  const w = Math.min(maxW, video.videoWidth);
  const h = Math.round((video.videoHeight / video.videoWidth) * w);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(video, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

/** Mede o tempo real de GPU de um shader de composição em tela cheia (com gl.finish). */
function gpuBenchmark(w = 1280, h = 720, frames = 30): { ms: number; renderer: string; maxTex: number } | null {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const gl = c.getContext('webgl2');
  if (!gl) return null;
  const vs = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv=p*0.5+0.5; gl_Position=vec4(p,0,1); }`;
  const fs = `#version 300 es
precision highp float; in vec2 uv; uniform float t; out vec4 o;
void main(){ vec3 c=vec3(0); for(int i=0;i<24;i++){ float f=float(i); c+=0.04*vec3(sin(uv.x*30.0+f+t),cos(uv.y*27.0-f),sin((uv.x+uv.y)*11.0+f*t)); } o=vec4(c,1); }`;
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const tl = gl.getUniformLocation(prog, 't');
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.finish();
  const t0 = performance.now();
  for (let i = 0; i < frames; i++) {
    gl.uniform1f(tl, i);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  const px = new Uint8Array(4);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // força conclusão
  const ms = (performance.now() - t0) / frames;
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
  const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return { ms, renderer, maxTex };
}

async function benchModel<T extends { close(): void }>(create: () => Promise<T>, run: (t: T, ts: number) => void, n: number): Promise<{ ms: number; delegate: string } | { error: string }> {
  try {
    const task = await create();
    const delegate = modelRegistry.lastDelegate ?? '?';
    let ts = performance.now();
    run(task, ts++); // aquecimento
    run(task, ts++);
    const t0 = performance.now();
    for (let i = 0; i < n; i++) {
      run(task, ts++);
      await new Promise((r) => setTimeout(r, 0));
    }
    const ms = (performance.now() - t0) / n;
    task.close();
    return { ms, delegate };
  } catch (e) {
    return { error: (e as Error).message ?? String(e) };
  }
}

/**
 * Executa testes reais e só reporta o que foi medido. Se algo não pôde ser medido,
 * o item aparece como "não medido" em vez de um número inventado.
 */
export async function runDeviceTest(pipeline: Pipeline, settings: Settings, progress: Progress): Promise<DeviceReport> {
  const t0 = performance.now();
  const checks: Check[] = [];
  const problems: string[] = [];
  const limitations: string[] = [];
  const add = (c: Check) => {
    checks.push(c);
    if (c.status === 'falha') problems.push(`${c.label}: ${c.detail ?? c.value}`);
  };
  const bench: DeviceReport['benchmarks'] = { faceMs: null, segMs: null, handMs: null, gpuMs: null, captureFps: null };
  let imageQuality: MetricReport[] = [];

  // 1) Navegador e APIs
  const hasGum = typeof navigator.mediaDevices?.getUserMedia === 'function';
  progress('Verificando navegador e recursos', 0.05);
  add({ group: 'Navegador', label: 'Contexto seguro', status: window.isSecureContext ? 'ok' : 'falha', value: window.isSecureContext ? 'sim' : 'não', detail: window.isSecureContext ? undefined : 'Abra pelo FaceTransformStudio.exe (localhost) ou por HTTPS.' });
  add({ group: 'Navegador', label: 'Acesso à câmera (MediaDevices)', status: hasGum ? 'ok' : 'falha', value: hasGum ? 'disponível' : 'ausente' });
  const simd = wasmSimdSupported();
  add({ group: 'Navegador', label: 'WebAssembly SIMD', status: simd ? 'ok' : 'aviso', value: simd ? 'suportado' : 'não suportado', detail: simd ? undefined : 'Inferência em CPU ficará mais lenta.' });
  const gl2 = !!document.createElement('canvas').getContext('webgl2');
  add({ group: 'Gráficos', label: 'WebGL2', status: gl2 ? 'ok' : 'falha', value: gl2 ? 'disponível' : 'indisponível', detail: gl2 ? undefined : 'Sem WebGL2 a composição não funciona. Atualize o navegador ou o driver de vídeo.' });
  let webgpu = 'indisponível';
  try {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<{ info?: { vendor?: string; architecture?: string } } | null> } }).gpu;
    const adapter = gpu ? await gpu.requestAdapter() : null;
    webgpu = adapter ? `disponível${adapter.info?.vendor ? ` (${adapter.info.vendor} ${adapter.info.architecture ?? ''})` : ''}` : 'indisponível';
  } catch {
    webgpu = 'indisponível';
  }
  add({ group: 'Gráficos', label: 'WebGPU', status: 'info', value: webgpu, detail: 'Detectado para referência; o motor atual usa WebGL2.' });
  add({ group: 'Navegador', label: 'Quadros sincronizados (requestVideoFrameCallback)', status: 'requestVideoFrameCallback' in HTMLVideoElement.prototype ? 'ok' : 'aviso', value: 'requestVideoFrameCallback' in HTMLVideoElement.prototype ? 'sim' : 'não', detail: 'Sem ele, a latência medida é aproximada pelo tempo de processamento.' });
  const mime = pickVideoMime();
  add({ group: 'Navegador', label: 'Gravação de vídeo', status: mime ? 'ok' : 'aviso', value: mime ?? 'não suportada' });
  if (!mime) limitations.push('Este navegador não grava vídeo; a captura de imagem continua disponível.');

  // 2) Hardware
  const cores = navigator.hardwareConcurrency || 0;
  const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
  add({ group: 'Hardware', label: 'Núcleos lógicos de CPU', status: cores >= 4 ? 'ok' : cores ? 'aviso' : 'info', value: cores ? String(cores) : 'não informado' });
  add({ group: 'Hardware', label: 'Memória do aparelho', status: mem === undefined ? 'info' : mem >= 4 ? 'ok' : 'aviso', value: mem === undefined ? 'não informado pelo navegador' : `≥ ${mem} GB`, detail: 'O navegador arredonda este valor por privacidade.' });

  progress('Medindo a GPU', 0.15);
  const g = gpuBenchmark();
  if (g) {
    bench.gpuMs = g.ms;
    add({ group: 'Gráficos', label: 'GPU', status: 'info', value: g.renderer });
    add({ group: 'Gráficos', label: 'Tempo de composição 720p (teste sintético)', status: g.ms < 6 ? 'ok' : g.ms < 14 ? 'aviso' : 'falha', value: `${g.ms.toFixed(2)} ms/quadro` });
    if (/swiftshader|llvmpipe|software/i.test(g.renderer)) {
      add({ group: 'Gráficos', label: 'Aceleração de hardware', status: 'falha', value: 'desativada (renderização por software)', detail: 'Ative "Usar aceleração de hardware" nas configurações do navegador.' });
      limitations.push('GPU emulada por software: espere FPS baixo.');
    }
  }

  // 3) Câmera
  progress('Testando a câmera', 0.25);
  const perm = await pipeline.camera.permissionState();
  add({ group: 'Câmera', label: 'Permissão', status: perm === 'denied' ? 'falha' : perm === 'granted' ? 'ok' : 'info', value: { granted: 'concedida', denied: 'negada', prompt: 'será solicitada', unknown: 'não informada' }[perm] });
  if (!pipeline.camera.isActive) await pipeline.startCamera();
  const cams = await pipeline.camera.listDevices();
  add({ group: 'Câmera', label: 'Câmeras encontradas', status: cams.length ? 'ok' : 'falha', value: String(cams.length), detail: cams.map((c) => c.label).join(' · ') || undefined });
  const camState = pipeline.camera.state;
  let maxRes = { w: 0, h: 0 };
  if (pipeline.camera.isActive) {
    add({ group: 'Câmera', label: 'Câmera em uso', status: 'ok', value: camState.activeLabel ?? '—' });
    // Resoluções realmente aceitas: aplica e lê de volta getSettings()
    const track = pipeline.camera.track!;
    const original = track.getSettings();
    const accepted: string[] = [];
    for (const [w, h] of [[640, 480], [1280, 720], [1920, 1080]] as const) {
      try {
        await track.applyConstraints({ width: { ideal: w }, height: { ideal: h } });
        const s = track.getSettings();
        if ((s.width ?? 0) >= w * 0.95) {
          accepted.push(`${s.width}×${s.height}`);
          if ((s.width ?? 0) * (s.height ?? 0) > maxRes.w * maxRes.h) maxRes = { w: s.width ?? 0, h: s.height ?? 0 };
        }
      } catch {
        /* resolução recusada */
      }
    }
    try {
      await track.applyConstraints({ width: { ideal: original.width }, height: { ideal: original.height }, frameRate: { ideal: settings.camera.fps } });
    } catch {
      /* ignore */
    }
    add({ group: 'Câmera', label: 'Resoluções aceitas', status: accepted.length ? 'ok' : 'aviso', value: accepted.join(', ') || 'apenas a padrão' });
    progress('Medindo FPS real da câmera', 0.35);
    const fps = await measureCaptureFps(pipeline.camera.video);
    bench.captureFps = fps;
    add({ group: 'Câmera', label: 'FPS de captura (medido)', status: fps === null ? 'info' : fps >= 24 ? 'ok' : fps >= 14 ? 'aviso' : 'falha', value: fps === null ? 'não medido neste navegador' : `${fps.toFixed(1)} FPS`, detail: fps !== null && fps < 24 ? 'Pouca luz reduz o FPS de muitas webcams.' : undefined });
    const snap = frameSnapshot(pipeline.camera.video);
    if (snap) {
      imageQuality = interpretMetrics(computeImageMetrics(snap.data, snap.width, snap.height));
      for (const q of imageQuality) add({ group: 'Imagem da câmera', label: q.label, status: q.verdict === 'bom' ? 'ok' : q.verdict === 'aceitável' ? 'aviso' : 'falha', value: q.value, detail: q.hint });
    }
  } else {
    add({ group: 'Câmera', label: 'Abertura da câmera', status: 'falha', value: 'não abriu', detail: camState.error });
  }

  // 4) Modelos: integridade + carregamento + tempo real de inferência
  await modelRegistry.init();
  const video = pipeline.camera.video;
  const hasFrame = pipeline.camera.isActive && video.videoWidth > 0;
  let preferCpu: boolean | null = null;
  for (const [i, slot] of (['face', 'segmenter', 'hand'] as ModelSlot[]).entries()) {
    progress(`Verificando modelo: ${slot}`, 0.45 + i * 0.15);
    const label = { face: 'Rastreamento facial', segmenter: 'Segmentação', hand: 'Mãos' }[slot];
    if (!modelRegistry.imported.has(slot)) {
      try {
        const v = await modelRegistry.verifyBuiltin(slot);
        add({ group: 'Modelos', label: `${label}: integridade`, status: v.ok ? 'ok' : 'falha', value: v.ok ? 'SHA-256 confere' : 'arquivo alterado ou corrompido' });
      } catch (e) {
        add({ group: 'Modelos', label: `${label}: integridade`, status: 'falha', value: (e as Error).message });
      }
    } else {
      add({ group: 'Modelos', label: `${label}: origem`, status: 'info', value: `importado (${modelRegistry.imported.get(slot)!.fileName})` });
    }
    if (!hasFrame) {
      add({ group: 'Modelos', label: `${label}: desempenho`, status: 'info', value: 'não medido (sem câmera)' });
      continue;
    }
    let r: { ms: number; delegate: string } | { error: string };
    if (slot === 'face') {
      // Mede o modelo facial nos dois processadores e escolhe o mais rápido de verdade.
      let detected = false;
      const run = (t: FaceLandmarker) => {
        detected = t.detect(video).faceLandmarks.length > 0 || detected;
      };
      const prevForce = modelRegistry.forceCpu;
      modelRegistry.forceCpu = false;
      const gpu = await benchModel<FaceLandmarker>(() => modelRegistry.createFace('IMAGE', 1), run, 8);
      modelRegistry.forceCpu = true;
      const cpu = await benchModel<FaceLandmarker>(() => modelRegistry.createFace('IMAGE', 1), run, 8);
      modelRegistry.forceCpu = prevForce;
      const gpuMs = 'ms' in gpu && gpu.delegate === 'GPU' ? gpu.ms : null;
      const cpuMs = 'ms' in cpu ? cpu.ms : null;
      if (gpuMs !== null || cpuMs !== null) {
        const useCpu = gpuMs === null || (cpuMs !== null && cpuMs < gpuMs * 0.9);
        preferCpu = useCpu;
        modelRegistry.delegateMeasured = true;
        add({
          group: 'Modelos',
          label: 'Processador mais rápido para a IA',
          status: 'info',
          value: useCpu ? 'CPU' : 'GPU',
          detail: `GPU: ${gpuMs === null ? 'indisponível' : `${gpuMs.toFixed(1)} ms`} · CPU: ${cpuMs === null ? 'falhou' : `${cpuMs.toFixed(1)} ms`} por quadro (medido)`,
        });
      }
      r = gpuMs !== null && (cpuMs === null || gpuMs <= cpuMs) ? (gpu as { ms: number; delegate: string }) : cpu;
      add({ group: 'Câmera', label: 'Rosto visível agora', status: detected ? 'ok' : 'aviso', value: detected ? 'sim' : 'não', detail: detected ? undefined : 'Posicione o rosto de frente para a câmera.' });
      if ('ms' in r) bench.faceMs = r.ms;
      // Os próximos testes usam o processador escolhido
      modelRegistry.forceCpu = preferCpu ?? prevForce;
    } else if (slot === 'segmenter') {
      r = await benchModel(() => modelRegistry.createSegmenter('IMAGE'), (t) => t.segment(video).close?.(), 6);
      if ('ms' in r) bench.segMs = r.ms;
    } else {
      r = await benchModel(async () => {
        const fs = await modelRegistry.getFileset();
        const bytes = await modelRegistry.slotBytes('hand');
        const delegate = modelRegistry.forceCpu ? 'CPU' : 'GPU';
        try {
          modelRegistry.lastDelegate = delegate;
          return await HandLandmarker.createFromOptions(fs, { baseOptions: { modelAssetBuffer: bytes, delegate }, runningMode: 'IMAGE', numHands: 2 });
        } catch {
          modelRegistry.lastDelegate = 'CPU';
          return HandLandmarker.createFromOptions(fs, { baseOptions: { modelAssetBuffer: bytes, delegate: 'CPU' }, runningMode: 'IMAGE', numHands: 2 });
        }
      }, (t) => t.detect(video), 6);
      if ('ms' in r) bench.handMs = r.ms;
    }
    if ('error' in r) add({ group: 'Modelos', label: `${label}: carregamento`, status: 'falha', value: 'falhou', detail: r.error });
    else add({ group: 'Modelos', label: `${label}: inferência`, status: r.ms < 15 ? 'ok' : r.ms < 35 ? 'aviso' : 'falha', value: `${r.ms.toFixed(1)} ms (${r.delegate})` });
  }

  // 5) Recomendação calculada a partir das medições
  progress('Calculando recomendações', 0.95);
  const reasons: string[] = [];
  const perFrame = (bench.faceMs ?? 12) + (bench.segMs ?? 10) / 2 + (bench.handMs ?? 8) / 3 + (bench.gpuMs ?? 3) * 0.5;
  const camFps = bench.captureFps ?? 30;
  let mode: PerfMode = 'adaptive';
  let width = 1280;
  let height = 720;
  let targetFps = Math.min(30, Math.round(camFps) || 30);
  if (perFrame > 60) {
    mode = 'eco';
    width = 640;
    height = 480;
    targetFps = 20;
    reasons.push(`Custo estimado de ${perFrame.toFixed(0)} ms/quadro com base nas medições: modo Econômico em 640×480.`);
  } else if (perFrame > 33) {
    mode = 'fluid';
    width = 960;
    height = 540;
    targetFps = 24;
    reasons.push(`Custo estimado de ${perFrame.toFixed(0)} ms/quadro: modo Fluidez para manter resposta rápida.`);
  } else if (perFrame < 16 && (bench.gpuMs ?? 99) < 5) {
    mode = 'quality';
    reasons.push(`Folga de processamento (${perFrame.toFixed(0)} ms/quadro): modo Qualidade.`);
  } else {
    reasons.push(`Custo estimado de ${perFrame.toFixed(0)} ms/quadro: modo Adaptativo ajusta sozinho.`);
  }
  if (maxRes.w && maxRes.w < width) {
    width = maxRes.w;
    height = maxRes.h;
    reasons.push('Resolução limitada ao máximo aceito pela câmera.');
  }
  if (camFps && camFps < targetFps) {
    targetFps = Math.max(10, Math.floor(camFps));
    reasons.push(`A câmera entrega ${camFps.toFixed(0)} FPS: meta ajustada.`);
  }
  if (!pipeline.camera.isActive) limitations.push('Sem câmera aberta não foi possível medir captura nem inferência.');
  const compatible = gl2 && hasGum && window.isSecureContext && !checks.some((c) => c.group === 'Modelos' && c.status === 'falha');
  return {
    startedAt: Date.now(),
    durationMs: performance.now() - t0,
    checks,
    problems,
    limitations,
    imageQuality,
    benchmarks: bench,
    recommendation: { mode, width, height, targetFps, reasons },
    preferCpu,
    compatible,
  };
}

export function applyRecommendation(s: Settings, r: Recommendation): Settings {
  return {
    ...s,
    camera: { ...s.camera, width: r.width, height: r.height, fps: Math.max(r.targetFps, 24) },
    performance: { ...s.performance, mode: r.mode, targetFps: r.targetFps },
    quality: r.mode === 'eco' ? { ...s.quality, denoise: 0, sharpen: 0 } : s.quality,
  };
}

export { DEFAULT_SETTINGS };
