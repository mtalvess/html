import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { DEFAULT_SETTINGS, mergeSettings } from '../src/core/settings';
import { Governor, LEVELS } from '../src/performance/Governor';
import { OneEuroArray, Ema } from '../src/tracking/OneEuroFilter';
import { FACE_OVAL, LIPS_INNER, convexHull, pointInPolygon, poseFromLandmarks, poseFromMatrix } from '../src/tracking/faceGeometry';
import { buildReferenceMesh } from '../src/transform/referenceMesh';
import { colorStats, computeImageMetrics, interpretMetrics } from '../src/quality/imageMetrics';
import { detectModelFormat, zipEntryNames, formatBytes } from '../src/models/modelValidation';

const canonical: number[] = JSON.parse(readFileSync(new URL('./fixtures/canonical_landmarks.json', import.meta.url), 'utf8')).landmarks;

describe('configurações', () => {
  it('mescla mantendo padrões e descartando tipos errados', () => {
    const s = mergeSettings(DEFAULT_SETTINGS, { quality: { exposure: 0.5, contrast: 'x' }, camera: { deviceId: 'abc' }, lixo: 1 });
    expect(s.quality.exposure).toBe(0.5);
    expect(s.quality.contrast).toBe(DEFAULT_SETTINGS.quality.contrast);
    expect(s.camera.deviceId).toBe('abc');
    expect((s as unknown as Record<string, unknown>).lixo).toBeUndefined();
  });
  it('entrada inválida volta ao padrão', () => {
    expect(mergeSettings(DEFAULT_SETTINGS, null)).toEqual(DEFAULT_SETTINGS);
  });
});

describe('filtro One-Euro', () => {
  it('reduz tremor de um sinal parado com ruído', () => {
    const f = new OneEuroArray();
    f.setSmoothing(0.8);
    let rawVar = 0;
    let outVar = 0;
    let seed = 1;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.02;
    for (let i = 0; i < 300; i++) {
      const raw = 0.5 + rnd();
      const v = f.filter(new Float32Array([raw]), i * 33)[0];
      if (i > 30) {
        rawVar += (raw - 0.5) ** 2;
        outVar += (v - 0.5) ** 2;
      }
    }
    expect(outVar).toBeLessThan(rawVar * 0.25);
  });
  it('acompanha um movimento rápido com pouco atraso quando a estabilidade é baixa', () => {
    const f = new OneEuroArray();
    f.setSmoothing(0.1);
    let v = 0;
    for (let i = 0; i < 20; i++) v = f.filter(new Float32Array([i < 5 ? 0 : 1]), i * 33)[0];
    expect(v).toBeGreaterThan(0.95);
  });
  it('EMA converge', () => {
    const e = new Ema(0.5);
    for (let i = 0; i < 20; i++) e.push(10);
    expect(e.value).toBeCloseTo(10, 3);
  });
});

describe('governador adaptativo', () => {
  it('reduz carga quando falta FPS e sobe quando há folga', () => {
    const g = new Governor('adaptive', 30);
    const start = g.params.level;
    g.update({ fps: 12, procMs: 60, captureFps: 30 });
    const d = g.update({ fps: 12, procMs: 60, captureFps: 30 });
    expect(d.changed).toBe(true);
    expect(g.params.level).toBe(start + 1);
    for (let i = 0; i < 20; i++) g.update({ fps: 30, procMs: 5, captureFps: 30 });
    expect(g.params.level).toBeLessThan(start + 1);
  });
  it('não passa do último nível', () => {
    const g = new Governor('adaptive', 30);
    for (let i = 0; i < 100; i++) g.update({ fps: 2, procMs: 400, captureFps: 30 });
    expect(g.params.level).toBe(LEVELS.length - 1);
  });
  it('meta limitada pelo FPS real da câmera', () => {
    const g = new Governor('adaptive', 60);
    const lvl = g.params.level;
    for (let i = 0; i < 10; i++) g.update({ fps: 15, procMs: 10, captureFps: 15 });
    expect(g.params.level).toBeLessThanOrEqual(lvl);
  });
  it('modos fixos não mudam sozinhos', () => {
    const g = new Governor('quality', 30);
    for (let i = 0; i < 10; i++) g.update({ fps: 2, procMs: 400, captureFps: 30 });
    expect(g.params.level).toBe(0);
  });
});

describe('geometria facial', () => {
  it('ponto em polígono e casco convexo', () => {
    const sq = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
    expect(pointInPolygon({ x: 0.5, y: 0.5 }, sq)).toBe(true);
    expect(pointInPolygon({ x: 1.5, y: 0.5 }, sq)).toBe(false);
    expect(convexHull([...sq, { x: 0.5, y: 0.5 }])).toHaveLength(4);
  });
  it('rosto canônico de frente tem pose ~0', () => {
    const p = poseFromLandmarks(canonical, 1);
    expect(Math.abs(p.roll)).toBeLessThan(3);
    expect(Math.abs(p.yaw)).toBeLessThan(8);
  });
  it('matriz identidade = pose zero; rotação em Z = roll', () => {
    const id = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    expect(poseFromMatrix(id)).toEqual({ yaw: -0, pitch: 0, roll: 0 });
    const a = (20 * Math.PI) / 180;
    const rz = [Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    expect(poseFromMatrix(rz).roll).toBeCloseTo(20, 3);
  });
});

describe('malha de referência', () => {
  const mesh = buildReferenceMesh(canonical, 1, 0.5);
  it('triangula o rosto inteiro', () => {
    expect(mesh.indices.length % 3).toBe(0);
    expect(mesh.indices.length / 3).toBeGreaterThan(700);
  });
  it('separa olhos e boca para manter olhos/boca ao vivo', () => {
    expect(mesh.eyeIndices.length).toBeGreaterThan(0);
    expect(mesh.mouthIndices.length).toBeGreaterThan(0);
    const mouth = new Set(LIPS_INNER);
    for (const i of mesh.mouthIndices) expect(mouth.has(i)).toBe(true);
  });
  it('borda do rosto é transparente e o centro opaco', () => {
    for (const i of FACE_OVAL) expect(mesh.alpha[i]).toBe(0);
    expect(mesh.alpha[1]).toBe(1); // ponta do nariz
  });
  it('UV corresponde aos landmarks da referência', () => {
    expect(mesh.uvs[2]).toBeCloseTo(canonical[3], 5);
  });
});

describe('métricas de imagem', () => {
  const make = (w: number, h: number, f: (x: number, y: number) => number) => {
    const d = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = f(x, y);
      const p = (y * w + x) * 4;
      d[p] = d[p + 1] = d[p + 2] = v;
      d[p + 3] = 255;
    }
    return d;
  };
  it('imagem nítida tem mais nitidez que a borrada', () => {
    const sharp = computeImageMetrics(make(64, 64, (x, y) => ((x >> 2) + (y >> 2)) % 2 ? 220 : 40), 64, 64);
    const flat = computeImageMetrics(make(64, 64, (x) => 100 + x), 64, 64);
    expect(sharp.sharpness).toBeGreaterThan(flat.sharpness * 10);
  });
  it('detecta imagem escura', () => {
    const dark = computeImageMetrics(make(32, 32, () => 20), 32, 32);
    const r = interpretMetrics(dark).find((x) => x.label === 'Iluminação')!;
    expect(r.verdict).toBe('ruim');
  });
  it('ruído aumenta a estimativa de ruído', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) % 40;
    const clean = computeImageMetrics(make(64, 64, () => 128), 64, 64);
    const noisy = computeImageMetrics(make(64, 64, () => 108 + rnd()), 64, 64);
    expect(noisy.noise).toBeGreaterThan(clean.noise + 3);
  });
  it('estatística de cor', () => {
    const s = colorStats([1, 0, 0, 0, 0, 1]);
    expect(s.mean).toEqual([0.5, 0, 0.5]);
    expect(s.std[0]).toBeCloseTo(0.5, 3);
  });
});

describe('validação de modelos', () => {
  it('reconhece TFLite pela assinatura', () => {
    const b = new Uint8Array([0x1c, 0, 0, 0, 0x54, 0x46, 0x4c, 0x33, 0, 0]);
    expect(detectModelFormat(b).format).toBe('tflite');
  });
  it('reconhece pacote .task (ZIP com .tflite)', () => {
    const name = new TextEncoder().encode('face_detector.tflite');
    const hdr = new Uint8Array(30 + name.length + 4);
    const dv = new DataView(hdr.buffer);
    dv.setUint32(0, 0x04034b50, true);
    dv.setUint32(18, 4, true);
    dv.setUint16(26, name.length, true);
    hdr.set(name, 30);
    expect(zipEntryNames(hdr)).toEqual(['face_detector.tflite']);
    const info = detectModelFormat(hdr);
    expect(info.format).toBe('mediapipe-task');
    expect(info.executable).toBe(true);
  });
  it('ONNX é reconhecido mas não executável; lixo é recusado', () => {
    expect(detectModelFormat(new Uint8Array([8, 7, 18]), 'm.onnx')).toMatchObject({ format: 'onnx', executable: false });
    expect(detectModelFormat(new TextEncoder().encode('olá'), 'x.task')).toMatchObject({ format: 'desconhecido', executable: false });
  });
  it('formata tamanhos', () => {
    expect(formatBytes(3758596)).toBe('3.6 MB');
  });
});

import { looksLikeImage, rejectReason } from '../src/reference/imageImport';

describe('importação de imagem de referência', () => {
  it('aceita pela extensão quando o Windows não informa o tipo', () => {
    expect(looksLikeImage('foto.jfif', '')).toBe(true);
    expect(looksLikeImage('foto.JPG', '')).toBe(true);
    expect(looksLikeImage('foto.webp', 'application/octet-stream')).toBe(true);
    expect(rejectReason('foto.jpeg', '', 1000)).toBeNull();
  });
  it('aceita pelo tipo mesmo sem extensão (imagem colada)', () => {
    expect(rejectReason('image', 'image/png', 1000)).toBeNull();
  });
  it('recusa com mensagem clara', () => {
    expect(rejectReason('foto.heic', 'image/heic', 1000)).toMatch(/HEIC/);
    expect(rejectReason('doc.pdf', 'application/pdf', 1000)).toMatch(/não suportado/);
    expect(rejectReason('a.png', 'image/png', 30 * 1024 * 1024)).toMatch(/25 MB/);
    expect(rejectReason('a.png', 'image/png', 0)).toMatch(/vazio/);
  });
});
