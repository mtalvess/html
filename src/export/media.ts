/** Captura de imagem e gravação de vídeo — sempre por ação explícita do usuário. */

export interface MediaItem {
  id: string;
  kind: 'imagem' | 'vídeo';
  blob: Blob;
  url: string;
  createdAt: number;
  width: number;
  height: number;
  durationMs?: number;
  synthetic: boolean;
  mime: string;
}

export const WATERMARK = 'CONTEÚDO SINTÉTICO · Face Transform Studio';

export function pickVideoMime(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const candidates = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4;codecs=avc1', 'video/mp4'];
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? null;
}

export async function captureImage(canvas: HTMLCanvasElement, mime: string, quality: number, synthetic: boolean): Promise<MediaItem> {
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, mime, quality));
  if (!blob) throw new Error('O navegador não conseguiu gerar a imagem.');
  return {
    id: crypto.randomUUID(),
    kind: 'imagem',
    blob,
    url: URL.createObjectURL(blob),
    createdAt: Date.now(),
    width: canvas.width,
    height: canvas.height,
    synthetic,
    mime: blob.type || mime,
  };
}

export class Recorder {
  private rec: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;
  private synthetic = false;
  get recording(): boolean {
    return this.rec?.state === 'recording';
  }
  get elapsedMs(): number {
    return this.recording ? performance.now() - this.startedAt : 0;
  }

  start(canvas: HTMLCanvasElement, fps: number, bitrateMbps: number, synthetic: boolean): void {
    const mime = pickVideoMime();
    if (!mime) throw new Error('Gravação não suportada neste navegador (MediaRecorder ausente).');
    const stream = canvas.captureStream(Math.max(15, Math.min(60, Math.round(fps))));
    this.chunks = [];
    this.synthetic = synthetic;
    this.rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: Math.round(bitrateMbps * 1_000_000) });
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.rec.start(500);
    this.startedAt = performance.now();
  }

  stop(width: number, height: number): Promise<MediaItem | null> {
    const rec = this.rec;
    if (!rec || rec.state === 'inactive') return Promise.resolve(null);
    const duration = performance.now() - this.startedAt;
    return new Promise((resolve) => {
      rec.onstop = () => {
        rec.stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(this.chunks, { type: rec.mimeType });
        this.chunks = [];
        this.rec = null;
        resolve({
          id: crypto.randomUUID(),
          kind: 'vídeo',
          blob,
          url: URL.createObjectURL(blob),
          createdAt: Date.now(),
          width,
          height,
          durationMs: duration,
          synthetic: this.synthetic,
          mime: rec.mimeType,
        });
      };
      rec.stop();
    });
  }
}

export function downloadItem(item: MediaItem): void {
  const ext = item.mime.includes('png') ? 'png' : item.mime.includes('jpeg') ? 'jpg' : item.mime.includes('webp') ? 'webp' : item.mime.includes('mp4') ? 'mp4' : 'webm';
  const d = new Date(item.createdAt);
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;
  const a = document.createElement('a');
  a.href = item.url;
  a.download = `${item.synthetic ? 'sintetico' : 'original'}-${stamp}.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
