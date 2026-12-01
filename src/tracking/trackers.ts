import type { FaceLandmarker, HandLandmarker } from '@mediapipe/tasks-vision';
import { Ema, OneEuroArray } from './OneEuroFilter';
import { poseFromLandmarks, poseFromMatrix, type HeadPose } from './faceGeometry';

export type TrackingStatus = 'parado' | 'procurando' | 'rastreando' | 'perdido';

export interface FaceFrame {
  present: boolean;
  /** 478×3 normalizados e suavizados (x,y em 0..1 do quadro; z relativo). */
  landmarks: Float32Array;
  blend: Record<string, number>;
  pose: HeadPose; // derivada da imagem (coerente com o desenho 2D)
  pose3d: HeadPose | null; // derivada da matriz do MediaPipe
  /** 0..1 — opacidade da transformação (sobe ao achar o rosto, desce ao perder). */
  presence: number;
  status: TrackingStatus;
  lostMs: number;
  inferMs: number;
  motion: number; // deslocamento médio por quadro (fração do quadro)
}

/**
 * Rastreamento facial contínuo com estabilização (One-Euro), detecção de perda e
 * transição suave: quando o rosto some a transformação esmaece para o vídeo original
 * em vez de "congelar"; quando volta, reaparece suavemente.
 */
export class FaceTracker {
  private filter = new OneEuroArray();
  private lastTs = -1;
  private lastSeen = 0;
  private presence = new Ema(0.25);
  private prev: Float32Array | null = null;
  private motionEma = new Ema(0.3);
  frame: FaceFrame = {
    present: false,
    landmarks: new Float32Array(478 * 3),
    blend: {},
    pose: { yaw: 0, pitch: 0, roll: 0 },
    pose3d: null,
    presence: 0,
    status: 'parado',
    lostMs: 0,
    inferMs: 0,
    motion: 0,
  };

  constructor(public task: FaceLandmarker) {}

  setSmoothing(s: number): void {
    this.filter.setSmoothing(s);
  }

  reset(): void {
    this.filter.reset();
    this.prev = null;
    this.presence.reset();
    this.frame = { ...this.frame, present: false, presence: 0, status: 'procurando' };
  }

  detect(video: HTMLVideoElement, now: number, aspect: number): FaceFrame {
    const ts = Math.max(now, this.lastTs + 1);
    this.lastTs = ts;
    const t0 = performance.now();
    const res = this.task.detectForVideo(video, ts);
    const inferMs = performance.now() - t0;
    const f = this.frame;
    f.inferMs = inferMs;
    const lm = res.faceLandmarks?.[0];
    if (lm && lm.length >= 468) {
      const arr = f.landmarks.length === lm.length * 3 ? f.landmarks : new Float32Array(lm.length * 3);
      for (let i = 0; i < lm.length; i++) {
        arr[i * 3] = lm[i].x;
        arr[i * 3 + 1] = lm[i].y;
        arr[i * 3 + 2] = lm[i].z;
      }
      // Após perda longa, não interpola do lugar antigo (evita "deslizar" pela tela).
      if (now - this.lastSeen > 400) this.filter.reset();
      this.filter.filter(arr, now);
      if (this.prev && this.prev.length === arr.length) {
        let d = 0;
        for (let i = 0; i < arr.length; i += 3 * 8) d += Math.hypot(arr[i] - this.prev[i], arr[i + 1] - this.prev[i + 1]);
        f.motion = this.motionEma.push(d / Math.ceil(arr.length / 24));
      }
      this.prev = arr.slice();
      f.landmarks = arr;
      f.present = true;
      f.lostMs = 0;
      this.lastSeen = now;
      const cats = res.faceBlendshapes?.[0]?.categories ?? [];
      const blend: Record<string, number> = {};
      for (const c of cats) blend[c.categoryName] = c.score;
      f.blend = blend;
      f.pose = poseFromLandmarks(arr, aspect);
      const m = res.facialTransformationMatrixes?.[0]?.data;
      f.pose3d = m ? poseFromMatrix(m) : null;
      f.status = 'rastreando';
    } else {
      f.present = false;
      f.lostMs = this.lastSeen ? now - this.lastSeen : now;
      f.status = this.lastSeen && f.lostMs < 1500 ? 'perdido' : 'procurando';
    }
    f.presence = this.presence.push(f.present ? 1 : 0);
    if (f.presence < 0.01) f.presence = 0;
    return f;
  }

  close(): void {
    try {
      this.task.close();
    } catch {
      /* já fechado */
    }
  }
}

export interface HandFrame {
  hands: Float32Array[]; // cada mão: 21×2 (x,y normalizados)
  inferMs: number;
  updatedAt: number;
}

export class HandTracker {
  private lastTs = -1;
  frame: HandFrame = { hands: [], inferMs: 0, updatedAt: 0 };

  constructor(public task: HandLandmarker) {}

  detect(video: HTMLVideoElement, now: number): HandFrame {
    const ts = Math.max(now, this.lastTs + 1);
    this.lastTs = ts;
    const t0 = performance.now();
    const res = this.task.detectForVideo(video, ts);
    this.frame = {
      hands: (res.landmarks ?? []).map((h) => {
        const a = new Float32Array(h.length * 2);
        h.forEach((p, i) => {
          a[i * 2] = p.x;
          a[i * 2 + 1] = p.y;
        });
        return a;
      }),
      inferMs: performance.now() - t0,
      updatedAt: now,
    };
    return this.frame;
  }

  close(): void {
    try {
      this.task.close();
    } catch {
      /* já fechado */
    }
  }
}
