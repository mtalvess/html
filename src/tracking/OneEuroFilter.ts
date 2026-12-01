/**
 * Filtro One-Euro (Casiez et al., 2012): suaviza tremores quando o rosto está parado
 * e reduz o atraso quando ele se move rápido. Usado em cada coordenada dos landmarks.
 */
function alpha(cutoff: number, dt: number): number {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
}

export class OneEuroArray {
  private x: Float32Array | null = null;
  private dx: Float32Array | null = null;
  private lastT = 0;

  constructor(public minCutoff = 1.0, public beta = 0.02, public dCutoff = 1.0) {}

  reset(): void {
    this.x = null;
    this.dx = null;
  }

  /** Filtra `values` in-place e retorna o mesmo array. `tMs` em milissegundos. */
  filter(values: Float32Array, tMs: number): Float32Array {
    if (!this.x || this.x.length !== values.length || !this.dx) {
      this.x = values.slice();
      this.dx = new Float32Array(values.length);
      this.lastT = tMs;
      return values;
    }
    const dt = Math.max((tMs - this.lastT) / 1000, 1 / 240);
    this.lastT = tMs;
    const aD = alpha(this.dCutoff, dt);
    for (let i = 0; i < values.length; i++) {
      const rawDx = (values[i] - this.x[i]) / dt;
      const edx = this.dx[i] + aD * (rawDx - this.dx[i]);
      this.dx[i] = edx;
      const cutoff = this.minCutoff + this.beta * Math.abs(edx);
      const a = alpha(cutoff, dt);
      const v = this.x[i] + a * (values[i] - this.x[i]);
      this.x[i] = v;
      values[i] = v;
    }
    return values;
  }

  /** smoothing 0 = resposta máxima, 1 = estabilidade máxima. */
  setSmoothing(smoothing: number): void {
    const s = Math.min(1, Math.max(0, smoothing));
    this.minCutoff = 4.0 * Math.pow(0.04, s); // 4.0 Hz → 0.16 Hz
    this.beta = 0.6 * Math.pow(0.05, s) + 0.02;
  }
}

/** Média móvel exponencial simples para escalares (cor, luz, métricas). */
export class Ema {
  value: number | null = null;
  constructor(public k = 0.15) {}
  push(v: number): number {
    this.value = this.value === null ? v : this.value + this.k * (v - this.value);
    return this.value;
  }
  reset(): void {
    this.value = null;
  }
}
