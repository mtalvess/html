import type { CompositionSettings, TransformMode } from '../core/settings';
import { FACE_OVAL, convexHull, type Pt } from '../tracking/faceGeometry';
import type { FaceFrame, HandFrame } from '../tracking/trackers';
import { SEG_CLASS, type SegFrame } from '../segmentation/SceneSegmenter';

const SIZE = 256;

/**
 * Máscara dinâmica de oclusão (o que NÃO pode ser coberto pela transformação).
 * Alfa 1 = preservar o vídeo original. Construída a cada atualização a partir de:
 *  1) classes da segmentação dentro da região do rosto (mãos, objetos, acessórios, fundo);
 *  2) casco convexo dilatado das mãos detectadas (vale em qualquer lugar da imagem);
 *  3) média temporal exponencial para não cintilar.
 * O resultado é amostrado com desfoque no shader, então as bordas ficam naturais.
 */
export class OcclusionMask {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private work: HTMLCanvasElement;
  private wctx: CanvasRenderingContext2D;
  private img: ImageData;
  private bgCanvas: HTMLCanvasElement;
  private bctx: CanvasRenderingContext2D;
  private bgImg: ImageData;
  version = 0;
  coverage = 0; // fração da região do rosto ocluída (para o HUD e testes)
  handPixels = 0;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = SIZE;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: false })!;
    this.work = document.createElement('canvas');
    this.work.width = this.work.height = SIZE;
    this.wctx = this.work.getContext('2d', { willReadFrequently: true })!;
    this.img = this.wctx.createImageData(SIZE, SIZE);
    this.bgCanvas = document.createElement('canvas');
    this.bgCanvas.width = this.bgCanvas.height = SIZE;
    this.bctx = this.bgCanvas.getContext('2d')!;
    this.bgImg = this.bctx.createImageData(SIZE, SIZE);
  }

  clear(): void {
    this.ctx.clearRect(0, 0, SIZE, SIZE);
    this.coverage = 0;
    this.version++;
  }

  private ovalPath(ctx: CanvasRenderingContext2D, lm: Float32Array, scale: number): void {
    let cx = 0;
    let cy = 0;
    for (const i of FACE_OVAL) {
      cx += lm[i * 3];
      cy += lm[i * 3 + 1];
    }
    cx /= FACE_OVAL.length;
    cy /= FACE_OVAL.length;
    ctx.beginPath();
    FACE_OVAL.forEach((i, k) => {
      const x = (cx + (lm[i * 3] - cx) * scale) * SIZE;
      const y = (cy + (lm[i * 3 + 1] - cy) * scale) * SIZE;
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
  }

  update(face: FaceFrame, seg: SegFrame | null, hands: HandFrame, cfg: CompositionSettings, mode: TransformMode): void {
    const w = this.wctx;
    w.globalCompositeOperation = 'source-over';
    w.clearRect(0, 0, SIZE, SIZE);
    let regionArea = 1;

    if (seg && face.present) {
      // 1) Classes oclusoras → alfa. "Fundo" dentro do rosto (copo, celular, objeto escuro) é tratado
      //    à parte: só conta no miolo do rosto, porque na borda a segmentação marca fundo por imprecisão.
      const d = this.img.data;
      const bd = this.bgImg.data;
      const sx = seg.width / SIZE;
      const sy = seg.height / SIZE;
      const occ = new Uint8Array(6);
      if (cfg.preserveHands) occ[SEG_CLASS.bodySkin] = 1;
      if (cfg.preserveAccessories) occ[SEG_CLASS.others] = 1;
      if (cfg.preserveObjects) {
        occ[SEG_CLASS.others] = 1;
        occ[SEG_CLASS.clothes] = 1;
      }
      if (mode !== 'avatar') occ[SEG_CLASS.hair] = 1; // franja sobre a testa continua real
      const bgOcc = cfg.preserveObjects;
      for (let y = 0; y < SIZE; y++) {
        const row = Math.min(seg.height - 1, Math.floor((y + 0.5) * sy)) * seg.width;
        for (let x = 0; x < SIZE; x++) {
          const c = seg.categories[row + Math.min(seg.width - 1, Math.floor((x + 0.5) * sx))];
          const p = (y * SIZE + x) * 4;
          d[p] = d[p + 1] = d[p + 2] = 255;
          d[p + 3] = c < 6 && occ[c] ? 255 : 0;
          bd[p] = bd[p + 1] = bd[p + 2] = 255;
          bd[p + 3] = bgOcc && c === SEG_CLASS.background ? 255 : 0;
        }
      }
      w.putImageData(this.img, 0, 0);
      w.globalCompositeOperation = 'destination-in';
      w.fillStyle = '#fff';
      this.ovalPath(w, face.landmarks, 0.94);
      w.fill();
      const b = this.bctx;
      b.globalCompositeOperation = 'source-over';
      b.putImageData(this.bgImg, 0, 0);
      b.globalCompositeOperation = 'destination-in';
      b.fillStyle = '#fff';
      this.ovalPath(b, face.landmarks, 0.78);
      b.fill();
      w.globalCompositeOperation = 'source-over';
      w.drawImage(this.bgCanvas, 0, 0);
    }

    // 3) Mãos por landmarks: casco convexo dilatado (independe da segmentação)
    this.handPixels = 0;
    if (cfg.preserveHands && hands.hands.length) {
      const dil = 4 + 10 * cfg.occlusionSensitivity;
      w.fillStyle = '#fff';
      w.strokeStyle = '#fff';
      w.lineJoin = 'round';
      w.lineWidth = dil * 2;
      for (const h of hands.hands) {
        const pts: Pt[] = [];
        for (let i = 0; i < h.length; i += 2) pts.push({ x: h[i] * SIZE, y: h[i + 1] * SIZE });
        const hull = convexHull(pts);
        if (hull.length < 3) continue;
        w.beginPath();
        hull.forEach((p, k) => (k ? w.lineTo(p.x, p.y) : w.moveTo(p.x, p.y)));
        w.closePath();
        w.fill();
        w.stroke();
      }
    }

    // Medição real de cobertura dentro do rosto (usada no HUD e nos testes automatizados)
    if (face.present) {
      const data = w.getImageData(0, 0, SIZE, SIZE).data;
      let inside = 0;
      let covered = 0;
      const lm = face.landmarks;
      let minX = 1, maxX = 0, minY = 1, maxY = 0;
      for (const i of FACE_OVAL) {
        minX = Math.min(minX, lm[i * 3]); maxX = Math.max(maxX, lm[i * 3]);
        minY = Math.min(minY, lm[i * 3 + 1]); maxY = Math.max(maxY, lm[i * 3 + 1]);
      }
      const x0 = Math.max(0, Math.floor(minX * SIZE)), x1 = Math.min(SIZE - 1, Math.ceil(maxX * SIZE));
      const y0 = Math.max(0, Math.floor(minY * SIZE)), y1 = Math.min(SIZE - 1, Math.ceil(maxY * SIZE));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        inside++;
        if (data[(y * SIZE + x) * 4 + 3] > 127) covered++;
      }
      regionArea = Math.max(1, inside);
      this.coverage = covered / regionArea;
    }

    // 4) Suavização temporal assimétrica: quando algo ENTRA na frente do rosto a máscara reage
    //    no mesmo quadro (sem "fantasma" sobre a mão/objeto); quando SAI, esmaece suavemente.
    const release = 0.3 + 0.5 * cfg.occlusionSensitivity;
    const c = this.ctx;
    c.globalCompositeOperation = 'destination-out';
    c.globalAlpha = release;
    c.fillStyle = '#000';
    c.fillRect(0, 0, SIZE, SIZE);
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
    c.drawImage(this.work, 0, 0);
    this.version++;
  }
}
