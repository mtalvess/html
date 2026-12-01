import type { FaceLandmarker, ImageSegmenter } from '@mediapipe/tasks-vision';
import { modelRegistry } from '../models/ModelRegistry';
import { computeImageMetrics, interpretMetrics, type ImageMetrics, type MetricReport, type Verdict } from '../quality/imageMetrics';
import { ColorSampler } from '../quality/ColorSampler';
import { FACE_OVAL, poseFromLandmarks, type HeadPose } from '../tracking/faceGeometry';
import { SEG_CLASS } from '../segmentation/SceneSegmenter';
import { buildReferenceMesh, type ReferenceMesh } from '../transform/referenceMesh';
import type { ColorStatsGL } from '../render/Renderer';

export type ConsentKind = 'eu-mesmo' | 'autorizado' | 'personagem';

export const CONSENT_LABEL: Record<ConsentKind, string> = {
  'eu-mesmo': 'A foto é minha',
  autorizado: 'Tenho autorização expressa da pessoa retratada',
  personagem: 'É um personagem, ilustração ou avatar (não é uma pessoa real)',
};

export interface Framing {
  zoom: number; // 1..3
  offsetX: number; // -1..1
  offsetY: number; // -1..1
  rotation: number; // graus
}

export const DEFAULT_FRAMING: Framing = { zoom: 1, offsetX: 0, offsetY: 0, rotation: 0 };

export interface ReferenceReport {
  width: number;
  height: number;
  faces: number;
  metrics: ImageMetrics; // da região do rosto (ou imagem inteira se não houver rosto)
  items: MetricReport[];
  pose: HeadPose | null;
  faceSizePx: number;
  centerOffset: number; // 0 = centralizado
  occlusion: number | null; // fração do rosto coberta por mão/objeto/acessório
  expression: { eyesOpen: number; mouthClosed: number } | null;
  compatible: boolean;
  problems: string[];
  analyzeMs: number;
}

export interface PreparedReference {
  canvas: HTMLCanvasElement;
  landmarks: Float32Array;
  mesh: ReferenceMesh;
  stats: ColorStatsGL;
  report: ReferenceReport;
}

/** Aplica enquadramento (zoom, deslocamento, rotação) e limita o tamanho a 1600 px. */
export function renderFramed(img: ImageBitmap | HTMLImageElement | HTMLCanvasElement, f: Framing, maxSide = 1600): HTMLCanvasElement {
  const iw = img.width;
  const ih = img.height;
  const s = Math.min(1, maxSide / Math.max(iw, ih));
  const c = document.createElement('canvas');
  c.width = Math.round(iw * s);
  c.height = Math.round(ih * s);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((f.rotation * Math.PI) / 180);
  ctx.scale(f.zoom * s, f.zoom * s);
  const maxOff = (1 - 1 / f.zoom) / 2;
  ctx.translate(-iw / 2 - f.offsetX * maxOff * iw, -ih / 2 - f.offsetY * maxOff * ih);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0);
  return c;
}

let faceTask: Promise<FaceLandmarker> | null = null;
let segTask: Promise<ImageSegmenter> | null = null;

/** Libera os modelos usados só para análise de imagem. */
export async function releaseAnalyzer(): Promise<void> {
  const f = faceTask;
  const s = segTask;
  faceTask = segTask = null;
  (await f?.catch(() => null))?.close();
  (await s?.catch(() => null))?.close();
}

export async function analyzeReference(canvas: HTMLCanvasElement): Promise<PreparedReference | { report: ReferenceReport }> {
  const t0 = performance.now();
  await modelRegistry.init();
  faceTask ??= modelRegistry.createFace('IMAGE', 4);
  segTask ??= modelRegistry.createSegmenter('IMAGE');
  const face = await faceTask.catch((e) => {
    faceTask = null;
    throw e;
  });
  const res = face.detect(canvas);
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const full = ctx.getImageData(0, 0, w, h);
  const problems: string[] = [];
  const faces = res.faceLandmarks.length;

  // Escolhe o maior rosto
  let best = -1;
  let bestW = 0;
  res.faceLandmarks.forEach((lm, i) => {
    const xs = lm.map((p) => p.x);
    const fw = (Math.max(...xs) - Math.min(...xs)) * w;
    if (fw > bestW) {
      bestW = fw;
      best = i;
    }
  });

  let metrics: ImageMetrics;
  let pose: HeadPose | null = null;
  let occlusion: number | null = null;
  let expression: ReferenceReport['expression'] = null;
  let centerOffset = 0;
  let landmarks: Float32Array | null = null;

  if (best >= 0) {
    const lm = res.faceLandmarks[best];
    landmarks = new Float32Array(lm.length * 3);
    lm.forEach((p, i) => {
      landmarks![i * 3] = p.x;
      landmarks![i * 3 + 1] = p.y;
      landmarks![i * 3 + 2] = p.z;
    });
    const xs = lm.map((p) => p.x * w);
    const ys = lm.map((p) => p.y * h);
    const x0 = Math.max(0, Math.floor(Math.min(...xs)));
    const x1 = Math.min(w, Math.ceil(Math.max(...xs)));
    const y0 = Math.max(0, Math.floor(Math.min(...ys)));
    const y1 = Math.min(h, Math.ceil(Math.max(...ys)));
    const crop = ctx.getImageData(x0, y0, Math.max(3, x1 - x0), Math.max(3, y1 - y0));
    metrics = computeImageMetrics(crop.data, crop.width, crop.height);
    pose = poseFromLandmarks(landmarks, w / h);
    const cx = (x0 + x1) / 2 / w - 0.5;
    const cy = (y0 + y1) / 2 / h - 0.5;
    centerOffset = Math.hypot(cx, cy);
    const cats = res.faceBlendshapes?.[best]?.categories ?? [];
    const b = (n: string) => cats.find((c) => c.categoryName === n)?.score ?? 0;
    expression = { eyesOpen: 1 - (b('eyeBlinkLeft') + b('eyeBlinkRight')) / 2, mouthClosed: 1 - b('jawOpen') };

    // Oclusão: dentro do oval do rosto, quanto NÃO é rosto/cabelo segundo a segmentação
    try {
      const seg = await segTask!;
      const sr = seg.segment(canvas);
      const mask = sr.categoryMask;
      if (mask) {
        const cat = mask.getAsUint8Array();
        const mw = mask.width;
        const mh = mask.height;
        const oc = document.createElement('canvas');
        oc.width = mw;
        oc.height = mh;
        const octx = oc.getContext('2d', { willReadFrequently: true })!;
        octx.beginPath();
        FACE_OVAL.forEach((i, k) => {
          const x = landmarks![i * 3] * mw;
          const y = landmarks![i * 3 + 1] * mh;
          if (k) octx.lineTo(x, y);
          else octx.moveTo(x, y);
        });
        octx.closePath();
        octx.fill();
        const inside = octx.getImageData(0, 0, mw, mh).data;
        let n = 0;
        let occ = 0;
        for (let i = 0; i < cat.length; i++) {
          if (inside[i * 4 + 3] < 128) continue;
          n++;
          const c = cat[i];
          if (c === SEG_CLASS.bodySkin || c === SEG_CLASS.others || c === SEG_CLASS.clothes) occ++;
        }
        occlusion = n ? occ / n : null;
      }
      sr.close?.();
    } catch (e) {
      console.warn('[referência] segmentação indisponível para medir oclusão', e);
    }
  } else {
    metrics = computeImageMetrics(full.data, w, h);
  }

  const items = interpretMetrics(metrics);
  const add = (label: string, value: string, verdict: Verdict, hint?: string) => items.push({ label, value, verdict, hint });
  add('Resolução', `${w}×${h}`, Math.min(w, h) < 360 ? 'ruim' : Math.min(w, h) < 600 ? 'aceitável' : 'bom', Math.min(w, h) < 600 ? 'Prefira fotos com pelo menos 600 px no menor lado.' : undefined);
  add('Rostos encontrados', String(faces), faces === 1 ? 'bom' : faces === 0 ? 'ruim' : 'aceitável', faces > 1 ? 'Mais de um rosto: será usado o maior.' : faces === 0 ? 'Nenhum rosto detectado.' : undefined);
  if (best >= 0) {
    add('Tamanho do rosto', `${Math.round(bestW)} px`, bestW < 140 ? 'ruim' : bestW < 260 ? 'aceitável' : 'bom', bestW < 260 ? 'Aproxime o rosto (use o zoom do enquadramento).' : undefined);
    const frontal = pose ? Math.max(Math.abs(pose.yaw), Math.abs(pose.pitch) * 0.8) : 90;
    add('Posição (de frente)', pose ? `giro ${pose.yaw.toFixed(0)}°, inclinação ${pose.pitch.toFixed(0)}°` : '—', frontal > 28 ? 'ruim' : frontal > 14 ? 'aceitável' : 'bom', frontal > 14 ? 'Use uma foto olhando para a câmera.' : undefined);
    add('Enquadramento', centerOffset < 0.12 ? 'centralizado' : 'descentralizado', centerOffset > 0.3 ? 'aceitável' : 'bom');
    if (occlusion !== null) add('Rosto encoberto', `${(occlusion * 100).toFixed(0)}%`, occlusion > 0.2 ? 'ruim' : occlusion > 0.08 ? 'aceitável' : 'bom', occlusion > 0.08 ? 'Mãos, óculos ou objetos cobrem parte do rosto.' : undefined);
    if (expression) add('Expressão neutra', expression.eyesOpen > 0.6 && expression.mouthClosed > 0.7 ? 'sim' : 'não', expression.eyesOpen > 0.6 && expression.mouthClosed > 0.7 ? 'bom' : 'aceitável', 'Olhos abertos e boca fechada dão o melhor resultado.');
  }
  for (const it of items) if (it.verdict === 'ruim') problems.push(`${it.label}: ${it.hint ?? it.value}`);
  const compatible = best >= 0 && bestW >= 140 && (pose ? Math.abs(pose.yaw) <= 35 : false) && (occlusion === null || occlusion <= 0.35);

  const report: ReferenceReport = {
    width: w,
    height: h,
    faces,
    metrics,
    items,
    pose,
    faceSizePx: bestW,
    centerOffset,
    occlusion,
    expression,
    compatible,
    problems,
    analyzeMs: performance.now() - t0,
  };
  if (!landmarks || !compatible) return { report };
  const mesh = buildReferenceMesh(landmarks, w / h, 0.5);
  // Amostra a cor na mesma escala relativa ao rosto usada ao vivo (rosto com ~86 px de largura),
  // senão a referência em alta resolução tem desvio de cor artificialmente diferente.
  const k = Math.min(1, 86 / Math.max(1, bestW));
  const sw = Math.max(8, Math.round(w * k));
  const sh = Math.max(8, Math.round(h * k));
  const small = document.createElement('canvas');
  small.width = sw;
  small.height = sh;
  const sctx = small.getContext('2d', { willReadFrequently: true })!;
  sctx.drawImage(canvas, 0, 0, sw, sh);
  const stats = ColorSampler.sample(sctx.getImageData(0, 0, sw, sh).data, sw, sh, landmarks);
  return { canvas, landmarks, mesh, stats, report };
}
