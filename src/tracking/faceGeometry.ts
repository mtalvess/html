/** Índices da malha de 478 pontos do MediaPipe Face Landmarker e geometria derivada. */

export const FACE_OVAL = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136,
  172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
];
/** Olho do lado esquerdo da IMAGEM não espelhada (olho direito da pessoa). */
export const EYE_A = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246];
export const EYE_B = [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466];
export const LIPS_INNER = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191];
export const LIPS_OUTER = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185];
export const BROW_A = [70, 63, 105, 66, 107];
export const BROW_B = [300, 293, 334, 296, 336];
/** Pontos de pele usados para medir cor e luz (bochechas, testa, nariz). */
export const SKIN_SAMPLES_A = [50, 101, 118, 117, 205, 187, 123];
export const SKIN_SAMPLES_B = [280, 330, 347, 346, 425, 411, 352];
export const SKIN_SAMPLES_CENTER = [10, 151, 9, 108, 337, 4, 5, 195, 197];

export const LM = {
  noseTip: 1,
  noseBridge: 168,
  forehead: 10,
  chin: 152,
  sideA: 234,
  sideB: 454,
  eyeAOuter: 33,
  eyeAInner: 133,
  eyeBOuter: 263,
  eyeBInner: 362,
  mouthA: 61,
  mouthB: 291,
  lipTop: 13,
  lipBottom: 14,
  irisA: 468,
  irisB: 473,
} as const;

export interface Pt {
  x: number;
  y: number;
}

/** Teste ponto-em-polígono (par-ímpar). */
export function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function polygonArea(poly: Pt[]): number {
  let s = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) s += (poly[j].x + poly[i].x) * (poly[j].y - poly[i].y);
  return Math.abs(s / 2);
}

export function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy || 1e-12;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function distToPolygon(p: Pt, poly: Pt[]): number {
  let d = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) d = Math.min(d, distToSegment(p, poly[j], poly[i]));
  return d;
}

/** Casco convexo (cadeia monotônica de Andrew). */
export function convexHull(points: Pt[]): Pt[] {
  const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (pts.length < 3) return pts;
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Pt[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Pt[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

export interface HeadPose {
  yaw: number; // graus, + = vira para a direita da imagem
  pitch: number; // graus, + = olha para baixo
  roll: number; // graus, + = inclina no sentido horário na imagem
}

/** Converte a matriz 4×4 (column-major) do MediaPipe em ângulos de Euler (graus). */
export function poseFromMatrix(m: ArrayLike<number>): HeadPose {
  const r20 = m[2];
  const r21 = m[6];
  const r22 = m[10];
  const r10 = m[1];
  const r00 = m[0];
  const toDeg = 180 / Math.PI;
  return {
    yaw: Math.asin(Math.max(-1, Math.min(1, -r20))) * toDeg,
    pitch: Math.atan2(r21, r22) * toDeg,
    roll: Math.atan2(r10, r00) * toDeg,
  };
}

/**
 * Estimativa de pose no plano da imagem (robusta e coerente com o desenho 2D):
 * roll pela linha dos olhos, yaw pela posição do nariz entre as laterais do rosto,
 * pitch pela posição do nariz entre testa e queixo. `aspect` = largura/altura do quadro.
 */
export function poseFromLandmarks(lm: ArrayLike<number>, aspect: number): HeadPose {
  const P = (i: number): Pt => ({ x: lm[i * 3] * aspect, y: lm[i * 3 + 1] });
  const ea = P(LM.eyeAOuter);
  const eb = P(LM.eyeBOuter);
  const roll = (Math.atan2(eb.y - ea.y, eb.x - ea.x) * 180) / Math.PI;
  const a = P(LM.sideA);
  const b = P(LM.sideB);
  const nose = P(LM.noseTip);
  const top = P(LM.forehead);
  const chin = P(LM.chin);
  const width = Math.hypot(b.x - a.x, b.y - a.y) || 1e-6;
  const tx = ((nose.x - a.x) * (b.x - a.x) + (nose.y - a.y) * (b.y - a.y)) / (width * width); // 0..1
  const height = Math.hypot(chin.x - top.x, chin.y - top.y) || 1e-6;
  const ty = ((nose.x - top.x) * (chin.x - top.x) + (nose.y - top.y) * (chin.y - top.y)) / (height * height);
  return {
    yaw: Math.max(-90, Math.min(90, (tx - 0.5) * 180)),
    pitch: Math.max(-90, Math.min(90, (ty - 0.58) * 220)),
    roll,
  };
}
