import { SKIN_SAMPLES_A, SKIN_SAMPLES_B, SKIN_SAMPLES_CENTER } from '../tracking/faceGeometry';
import { colorStats } from './imageMetrics';
import type { ColorStatsGL } from '../render/Renderer';

const SKIN = [...SKIN_SAMPLES_A, ...SKIN_SAMPLES_B, ...SKIN_SAMPLES_CENTER];

/**
 * Amostra cores reais da pele (pequena cópia do quadro, 3×3 pixels em torno de cada ponto)
 * para casar a cor/luz da camada transformada com a cena, e mede a luz ambiente.
 */
export class ColorSampler {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  live: ColorStatsGL | null = null;
  ambient: [number, number, number] = [1, 1, 1];
  sceneLuma = 0.5;

  constructor(private width = 192) {
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true })!;
  }

  static sample(data: Uint8ClampedArray, w: number, h: number, lm: ArrayLike<number>): ColorStatsGL {
    const samples: number[] = [];
    for (const i of SKIN) {
      const cx = Math.round(lm[i * 3] * (w - 1));
      const cy = Math.round(lm[i * 3 + 1] * (h - 1));
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = Math.min(w - 1, Math.max(0, cx + dx));
        const y = Math.min(h - 1, Math.max(0, cy + dy));
        const p = (y * w + x) * 4;
        samples.push(data[p] / 255, data[p + 1] / 255, data[p + 2] / 255);
      }
    }
    const st = colorStats(samples);
    return { mean: st.mean, std: st.std, luma: 0.299 * st.mean[0] + 0.587 * st.mean[1] + 0.114 * st.mean[2] };
  }

  update(source: CanvasImageSource, srcW: number, srcH: number, lm: Float32Array | null): void {
    const w = this.width;
    const h = Math.max(2, Math.round((srcH / srcW) * w));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.ctx.drawImage(source, 0, 0, w, h);
    const data = this.ctx.getImageData(0, 0, w, h).data;
    // Luz ambiente: média de toda a cena (ponderada) → tom usado para integrar avatares
    let r = 0, g = 0, b = 0, n = 0;
    for (let p = 0; p < data.length; p += 16) {
      r += data[p]; g += data[p + 1]; b += data[p + 2]; n++;
    }
    r /= n * 255; g /= n * 255; b /= n * 255;
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    this.sceneLuma = this.sceneLuma + 0.2 * (l - this.sceneLuma);
    const lightK = Math.max(0.55, Math.min(1.25, 0.55 + l * 1.4));
    const tint: [number, number, number] = l > 0.01 ? [r / l, g / l, b / l] : [1, 1, 1];
    const target: [number, number, number] = [
      Math.min(1.4, (0.75 + 0.25 * tint[0]) * lightK),
      Math.min(1.4, (0.75 + 0.25 * tint[1]) * lightK),
      Math.min(1.4, (0.75 + 0.25 * tint[2]) * lightK),
    ];
    for (let c = 0; c < 3; c++) this.ambient[c] += 0.2 * (target[c] - this.ambient[c]);
    if (!lm) return;
    const s = ColorSampler.sample(data, w, h, lm);
    if (!this.live) this.live = s;
    else {
      const k = 0.25; // média temporal: evita "piscar" de cor
      for (let c = 0; c < 3; c++) {
        this.live.mean[c] += k * (s.mean[c] - this.live.mean[c]);
        this.live.std[c] += k * (s.std[c] - this.live.std[c]);
      }
      this.live.luma += k * (s.luma - this.live.luma);
    }
  }

  reset(): void {
    this.live = null;
  }
}
