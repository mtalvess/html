/** Medições reais de desempenho. Nada é estimado sem fonte: campos ausentes ficam null. */

export interface StageTimes {
  face: number;
  hands: number;
  seg: number;
  mask: number;
  layer: number;
  render: number;
  total: number;
}

export interface PerfSnapshot {
  fps: number; // quadros processados/exibidos por segundo
  captureFps: number; // quadros novos entregues pela câmera por segundo
  procMs: number; // média do tempo de processamento por quadro
  p95Ms: number;
  latencyMs: number | null; // captura→exibição, quando o navegador informa o horário de captura
  latencySource: 'captura' | 'processamento';
  load: number; // fração do tempo da thread principal gasta no pipeline (0..1)
  stages: StageTimes;
  longTasks: number; // tarefas >50 ms na última janela
  memoryMB: number | null; // heap JS (somente Chromium)
  droppedFrames: number;
  width: number;
  height: number;
  bottleneck: string | null;
}

const ZERO: StageTimes = { face: 0, hands: 0, seg: 0, mask: 0, layer: 0, render: 0, total: 0 };

export class PerfMonitor {
  private frames: number[] = [];
  private procs: number[] = [];
  private latencies: number[] = [];
  private captureCount = 0;
  private lastPresented = -1;
  private windowStart = performance.now();
  private stageSum: StageTimes = { ...ZERO };
  private stageN = 0;
  private longTaskCount = 0;
  private dropped = 0;
  snapshot: PerfSnapshot = {
    fps: 0, captureFps: 0, procMs: 0, p95Ms: 0, latencyMs: null, latencySource: 'processamento', load: 0,
    stages: { ...ZERO }, longTasks: 0, memoryMB: null, droppedFrames: 0, width: 0, height: 0, bottleneck: null,
  };

  constructor() {
    try {
      const po = new PerformanceObserver((list) => {
        this.longTaskCount += list.getEntries().length;
      });
      po.observe({ type: 'longtask', buffered: false });
    } catch {
      /* longtask não suportado neste navegador */
    }
  }

  /** Chamado a cada quadro novo da câmera (requestVideoFrameCallback). */
  captured(presentedFrames?: number): void {
    if (presentedFrames !== undefined && this.lastPresented >= 0 && presentedFrames - this.lastPresented > 1) {
      this.dropped += presentedFrames - this.lastPresented - 1;
    }
    if (presentedFrames !== undefined) this.lastPresented = presentedFrames;
    this.captureCount++;
  }

  frame(stages: StageTimes, captureTime?: number): void {
    const now = performance.now();
    this.frames.push(now);
    this.procs.push(stages.total);
    if (captureTime && captureTime > 0 && captureTime <= now) this.latencies.push(now - captureTime);
    for (const k of Object.keys(stages) as (keyof StageTimes)[]) this.stageSum[k] += stages[k];
    this.stageN++;
  }

  /** Fecha a janela (~1 s) e retorna o retrato com médias reais. */
  tick(width: number, height: number): PerfSnapshot {
    const now = performance.now();
    const span = Math.max(1, now - this.windowStart);
    const n = this.frames.length;
    const procs = [...this.procs].sort((a, b) => a - b);
    const procSum = procs.reduce((a, b) => a + b, 0);
    const stages = { ...ZERO };
    for (const k of Object.keys(stages) as (keyof StageTimes)[]) stages[k] = this.stageN ? this.stageSum[k] / this.stageN : 0;
    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    const lat = this.latencies.length ? this.latencies.reduce((a, b) => a + b, 0) / this.latencies.length : null;
    const stageEntries: [string, number][] = [
      ['rastreamento facial', stages.face],
      ['segmentação', stages.seg],
      ['mãos', stages.hands],
      ['máscara', stages.mask],
      ['camada (avatar/malha)', stages.layer],
      ['composição GPU', stages.render],
    ];
    stageEntries.sort((a, b) => b[1] - a[1]);
    this.snapshot = {
      fps: (n * 1000) / span,
      captureFps: (this.captureCount * 1000) / span,
      procMs: n ? procSum / n : 0,
      p95Ms: n ? procs[Math.min(n - 1, Math.floor(n * 0.95))] : 0,
      latencyMs: lat !== null ? lat : n ? procSum / n : null,
      latencySource: lat !== null ? 'captura' : 'processamento',
      load: Math.min(1, procSum / span),
      stages,
      longTasks: this.longTaskCount,
      memoryMB: mem ? mem.usedJSHeapSize / 1048576 : null,
      droppedFrames: this.dropped,
      width,
      height,
      bottleneck: n && stageEntries[0][1] > 0 ? stageEntries[0][0] : null,
    };
    this.frames = [];
    this.procs = [];
    this.latencies = [];
    this.captureCount = 0;
    this.stageSum = { ...ZERO };
    this.stageN = 0;
    this.longTaskCount = 0;
    this.windowStart = now;
    return this.snapshot;
  }
}
