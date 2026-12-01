import Delaunator from 'delaunator';
import { EYE_A, EYE_B, FACE_OVAL, LIPS_INNER, distToPolygon, pointInPolygon, type Pt } from '../tracking/faceGeometry';

/** Malha triangular construída uma vez a partir da imagem de referência. */
export interface ReferenceMesh {
  /** Índices de triângulos (sobre os 468 landmarks da malha, sem íris). */
  indices: Uint16Array;
  /** Triângulos dos olhos e da boca (separados para poderem ser ligados/desligados). */
  eyeIndices: Uint16Array;
  mouthIndices: Uint16Array;
  /** UV de cada landmark na imagem de referência (0..1). */
  uvs: Float32Array;
  /** Opacidade por vértice: 0 na borda do rosto → 1 no interior (borda suave). */
  alpha: Float32Array;
}

export const MESH_POINTS = 468;

/**
 * @param lm landmarks normalizados da referência (x,y,z intercalados, ≥468 pontos)
 * @param aspect largura/altura da imagem de referência (para distâncias corretas)
 * @param feather 0..1 largura da borda suave em fração da largura do rosto
 */
export function buildReferenceMesh(lm: ArrayLike<number>, aspect: number, feather = 0.5): ReferenceMesh {
  const coords = new Float64Array(MESH_POINTS * 2);
  const uvs = new Float32Array(MESH_POINTS * 2);
  const pts: Pt[] = [];
  for (let i = 0; i < MESH_POINTS; i++) {
    const x = lm[i * 3];
    const y = lm[i * 3 + 1];
    uvs[i * 2] = x;
    uvs[i * 2 + 1] = y;
    coords[i * 2] = x * aspect;
    coords[i * 2 + 1] = y;
    pts.push({ x: x * aspect, y });
  }
  const del = new Delaunator(coords);
  const oval = FACE_OVAL.map((i) => pts[i]);
  const eyeA = EYE_A.map((i) => pts[i]);
  const eyeB = EYE_B.map((i) => pts[i]);
  const mouth = LIPS_INNER.map((i) => pts[i]);
  const eyeSetA = new Set(EYE_A);
  const eyeSetB = new Set(EYE_B);
  const mouthSet = new Set(LIPS_INNER);

  const face: number[] = [];
  const eyes: number[] = [];
  const mouthTris: number[] = [];
  const t = del.triangles;
  for (let k = 0; k < t.length; k += 3) {
    const a = t[k];
    const b = t[k + 1];
    const c = t[k + 2];
    const cen: Pt = { x: (pts[a].x + pts[b].x + pts[c].x) / 3, y: (pts[a].y + pts[b].y + pts[c].y) / 3 };
    // Triângulos fora do contorno do rosto (concavidades do casco convexo) são descartados.
    if (!pointInPolygon(cen, oval)) continue;
    const all = (s: Set<number>) => s.has(a) && s.has(b) && s.has(c);
    if (all(eyeSetA) && pointInPolygon(cen, eyeA)) eyes.push(a, b, c);
    else if (all(eyeSetB) && pointInPolygon(cen, eyeB)) eyes.push(a, b, c);
    else if (all(mouthSet) && pointInPolygon(cen, mouth)) mouthTris.push(a, b, c);
    else face.push(a, b, c);
  }

  // Borda suave: alpha proporcional à distância até o contorno do rosto.
  let minX = Infinity;
  let maxX = -Infinity;
  for (const p of oval) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
  }
  const width = maxX - minX || 1;
  const band = width * (0.03 + 0.12 * Math.max(0, Math.min(1, feather)));
  const ovalSet = new Set(FACE_OVAL);
  const alpha = new Float32Array(MESH_POINTS);
  for (let i = 0; i < MESH_POINTS; i++) {
    if (ovalSet.has(i)) {
      alpha[i] = 0;
      continue;
    }
    const d = distToPolygon(pts[i], oval);
    const x = Math.min(1, d / band);
    alpha[i] = x * x * (3 - 2 * x); // smoothstep
  }
  return { indices: Uint16Array.from(face), eyeIndices: Uint16Array.from(eyes), mouthIndices: Uint16Array.from(mouthTris), uvs, alpha };
}
