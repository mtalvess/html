import type { ImageSegmenter } from '@mediapipe/tasks-vision';

/** Classes do modelo selfie_multiclass_256x256. */
export const SEG_CLASS = {
  background: 0,
  hair: 1,
  bodySkin: 2, // mãos, braços, pescoço
  faceSkin: 3,
  clothes: 4,
  others: 5, // acessórios: óculos, chapéus, objetos
} as const;

export interface SegFrame {
  width: number;
  height: number;
  categories: Uint8Array; // uma classe por pixel
  inferMs: number;
  updatedAt: number;
}

export class SceneSegmenter {
  private lastTs = -1;
  frame: SegFrame | null = null;
  labels: string[] = [];

  constructor(public task: ImageSegmenter) {
    try {
      this.labels = task.getLabels();
    } catch {
      this.labels = [];
    }
  }

  /** O compositor depende das 6 classes do modelo multiclasse. */
  isCompatible(): boolean {
    return this.labels.length === 0 || this.labels.length === 6;
  }

  segment(video: HTMLVideoElement, now: number): SegFrame | null {
    const ts = Math.max(now, this.lastTs + 1);
    this.lastTs = ts;
    const t0 = performance.now();
    const res = this.task.segmentForVideo(video, ts);
    const mask = res.categoryMask;
    if (!mask) {
      res.close?.();
      return this.frame;
    }
    const data = mask.getAsUint8Array();
    const width = mask.width;
    const height = mask.height;
    const categories = this.frame && this.frame.categories.length === data.length ? this.frame.categories : new Uint8Array(data.length);
    categories.set(data);
    res.close?.();
    this.frame = { width, height, categories, inferMs: performance.now() - t0, updatedAt: now };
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
