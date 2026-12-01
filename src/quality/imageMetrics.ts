/** Métricas objetivas de imagem calculadas sobre pixels reais (RGBA). */

export interface ImageMetrics {
  width: number;
  height: number;
  meanLuma: number; // 0..255
  contrast: number; // desvio padrão da luminância
  darkClip: number; // fração de pixels < 8
  brightClip: number; // fração de pixels > 247
  sharpness: number; // variância do Laplaciano
  noise: number; // sigma estimado (método de Immerkær)
  warmth: number; // média R − média B (positivo = quente)
}

export function lumaOf(data: Uint8ClampedArray | Uint8Array, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) out[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  return out;
}

export function computeImageMetrics(data: Uint8ClampedArray | Uint8Array, w: number, h: number): ImageMetrics {
  const y = lumaOf(data, w, h);
  const n = w * h;
  let sum = 0;
  let sum2 = 0;
  let dark = 0;
  let bright = 0;
  let r = 0;
  let b = 0;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const v = y[i];
    sum += v;
    sum2 += v * v;
    if (v < 8) dark++;
    if (v > 247) bright++;
    r += data[p];
    b += data[p + 2];
  }
  const mean = sum / n;
  const contrast = Math.sqrt(Math.max(0, sum2 / n - mean * mean));

  // Variância do Laplaciano (4-vizinhos) — medida clássica de foco/nitidez.
  let lsum = 0;
  let lsum2 = 0;
  let lcount = 0;
  // Immerkær: convolução com máscara [1 -2 1; -2 4 -2; 1 -2 1]
  let nsum = 0;
  for (let yy = 1; yy < h - 1; yy++) {
    for (let xx = 1; xx < w - 1; xx++) {
      const i = yy * w + xx;
      const lap = y[i - 1] + y[i + 1] + y[i - w] + y[i + w] - 4 * y[i];
      lsum += lap;
      lsum2 += lap * lap;
      lcount++;
      const nn =
        y[i - w - 1] - 2 * y[i - w] + y[i - w + 1] - 2 * y[i - 1] + 4 * y[i] - 2 * y[i + 1] + y[i + w - 1] - 2 * y[i + w] + y[i + w + 1];
      nsum += Math.abs(nn);
    }
  }
  const lmean = lcount ? lsum / lcount : 0;
  const sharpness = lcount ? lsum2 / lcount - lmean * lmean : 0;
  const noise = lcount ? (Math.sqrt(Math.PI / 2) * nsum) / (6 * lcount) : 0;

  return {
    width: w,
    height: h,
    meanLuma: mean,
    contrast,
    darkClip: dark / n,
    brightClip: bright / n,
    sharpness,
    noise,
    warmth: (r - b) / n,
  };
}

export type Verdict = 'bom' | 'aceitável' | 'ruim';

export interface MetricReport {
  label: string;
  value: string;
  verdict: Verdict;
  hint?: string;
}

/** Interpreta métricas em linguagem simples. Limiares calibrados para imagens até ~1 MP. */
export function interpretMetrics(m: ImageMetrics): MetricReport[] {
  const out: MetricReport[] = [];
  const exp: Verdict = m.meanLuma < 50 || m.meanLuma > 215 ? 'ruim' : m.meanLuma < 80 || m.meanLuma > 190 ? 'aceitável' : 'bom';
  out.push({
    label: 'Iluminação',
    value: `${Math.round((m.meanLuma / 255) * 100)}%`,
    verdict: exp,
    hint: m.meanLuma < 80 ? 'Imagem escura: acenda uma luz de frente para o rosto.' : m.meanLuma > 190 ? 'Imagem estourada: reduza a luz direta.' : undefined,
  });
  const con: Verdict = m.contrast < 25 ? 'ruim' : m.contrast < 40 ? 'aceitável' : 'bom';
  out.push({ label: 'Contraste', value: m.contrast.toFixed(0), verdict: con, hint: con !== 'bom' ? 'Imagem "lavada": evite contraluz e névoa.' : undefined });
  const sh: Verdict = m.sharpness < 40 ? 'ruim' : m.sharpness < 120 ? 'aceitável' : 'bom';
  out.push({ label: 'Nitidez', value: m.sharpness.toFixed(0), verdict: sh, hint: sh !== 'bom' ? 'Pouco foco ou tremida: limpe a lente e fique parado.' : undefined });
  const no: Verdict = m.noise > 8 ? 'ruim' : m.noise > 4 ? 'aceitável' : 'bom';
  out.push({ label: 'Ruído', value: m.noise.toFixed(1), verdict: no, hint: no !== 'bom' ? 'Granulado alto, típico de pouca luz.' : undefined });
  const clip = Math.max(m.darkClip, m.brightClip);
  out.push({
    label: 'Áreas sem detalhe',
    value: `${(clip * 100).toFixed(1)}%`,
    verdict: clip > 0.15 ? 'ruim' : clip > 0.05 ? 'aceitável' : 'bom',
  });
  return out;
}

/** Estatísticas de cor (média e desvio por canal) de um conjunto de amostras RGB 0..1. */
export interface ColorStats {
  mean: [number, number, number];
  std: [number, number, number];
  count: number;
}

export function colorStats(samples: ArrayLike<number>, stride = 3): ColorStats {
  const n = Math.floor(samples.length / stride);
  const mean: [number, number, number] = [0, 0, 0];
  const sq: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) {
      const v = samples[i * stride + c];
      mean[c] += v;
      sq[c] += v * v;
    }
  }
  const std: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    mean[c] = n ? mean[c] / n : 0;
    std[c] = n ? Math.sqrt(Math.max(1e-6, sq[c] / n - mean[c] * mean[c])) : 1;
  }
  return { mean, std, count: n };
}
