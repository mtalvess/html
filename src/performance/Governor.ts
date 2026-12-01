import type { PerfMode } from '../core/settings';

/** Parâmetros de execução que o motor de desempenho controla. */
export interface RuntimeParams {
  level: number;
  renderScale: number; // fração da resolução da câmera usada na composição
  segInterval: number; // segmentar a cada N quadros
  handInterval: number; // detectar mãos a cada N quadros
  postFx: 'full' | 'light' | 'off';
}

export const LEVELS: RuntimeParams[] = [
  { level: 0, renderScale: 1, segInterval: 1, handInterval: 2, postFx: 'full' },
  { level: 1, renderScale: 1, segInterval: 2, handInterval: 3, postFx: 'full' },
  { level: 2, renderScale: 0.85, segInterval: 2, handInterval: 3, postFx: 'light' },
  { level: 3, renderScale: 0.75, segInterval: 3, handInterval: 4, postFx: 'light' },
  { level: 4, renderScale: 0.6, segInterval: 4, handInterval: 6, postFx: 'off' },
  { level: 5, renderScale: 0.5, segInterval: 6, handInterval: 8, postFx: 'off' },
];

export const MODE_LEVEL: Record<Exclude<PerfMode, 'adaptive'>, number> = {
  quality: 0,
  balanced: 1,
  fluid: 3,
  eco: 4,
};

export const MODE_INFO: Record<PerfMode, { label: string; description: string }> = {
  balanced: { label: 'Equilibrado', description: 'Equilíbrio entre qualidade, estabilidade e desempenho.' },
  quality: { label: 'Qualidade', description: 'Segmentação em todo quadro e pós-processamento completo.' },
  fluid: { label: 'Fluidez', description: 'Menos análises por segundo para resposta mais rápida.' },
  eco: { label: 'Econômico', description: 'Menor resolução de composição e análises espaçadas: poupa bateria.' },
  adaptive: { label: 'Adaptativo', description: 'Mede o FPS real e ajusta os parâmetros sozinho.' },
};

export interface PerfWindow {
  fps: number; // quadros exibidos por segundo na janela
  procMs: number; // tempo médio de processamento por quadro (ms)
  captureFps: number; // FPS que a câmera realmente entrega
}

export interface GovernorDecision {
  params: RuntimeParams;
  changed: boolean;
  reason?: string;
}

/** Controlador com histerese: desce rápido quando falta FPS, sobe devagar quando sobra folga. */
export class Governor {
  private level: number;
  private lowStreak = 0;
  private highStreak = 0;
  private cooldown = 0;

  constructor(
    private mode: PerfMode,
    private targetFps: number,
  ) {
    this.level = mode === 'adaptive' ? 1 : MODE_LEVEL[mode];
  }

  get params(): RuntimeParams {
    return LEVELS[this.level];
  }

  setMode(mode: PerfMode, targetFps: number): RuntimeParams {
    this.mode = mode;
    this.targetFps = targetFps;
    this.level = mode === 'adaptive' ? Math.min(this.level, 2) : MODE_LEVEL[mode];
    this.lowStreak = this.highStreak = 0;
    this.cooldown = 0;
    return this.params;
  }

  /** Recebe uma janela de medição (~1 s) e devolve os parâmetros possivelmente ajustados. */
  update(w: PerfWindow): GovernorDecision {
    if (this.mode !== 'adaptive') return { params: this.params, changed: false };
    // O FPS nunca passa do que a câmera entrega: a meta é limitada por ele.
    const target = Math.max(10, Math.min(this.targetFps, w.captureFps > 0 ? w.captureFps : this.targetFps));
    const budget = 1000 / target;
    if (this.cooldown > 0) {
      this.cooldown--;
      return { params: this.params, changed: false };
    }
    if (w.fps < target * 0.85 || w.procMs > budget * 0.95) {
      this.highStreak = 0;
      if (++this.lowStreak >= 2 && this.level < LEVELS.length - 1) {
        this.level++;
        this.lowStreak = 0;
        this.cooldown = 2;
        return { params: this.params, changed: true, reason: `FPS ${w.fps.toFixed(0)} abaixo da meta ${target.toFixed(0)}: reduzindo carga` };
      }
    } else if (w.fps >= target * 0.95 && w.procMs < budget * 0.55) {
      this.lowStreak = 0;
      if (++this.highStreak >= 5 && this.level > 0) {
        this.level--;
        this.highStreak = 0;
        this.cooldown = 3;
        return { params: this.params, changed: true, reason: `Folga de processamento (${w.procMs.toFixed(1)} ms): aumentando qualidade` };
      }
    } else {
      this.lowStreak = 0;
      this.highStreak = 0;
    }
    return { params: this.params, changed: false };
  }
}
