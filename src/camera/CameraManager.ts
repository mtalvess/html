import type { CameraSettings } from '../core/settings';

export type CameraStatus = 'idle' | 'requesting' | 'active' | 'paused' | 'error' | 'recovering';

export interface CameraInfo {
  deviceId: string;
  label: string;
  facing?: string;
}

export interface CameraState {
  status: CameraStatus;
  error?: string;
  errorKind?: 'permission' | 'not-found' | 'busy' | 'constraints' | 'insecure' | 'unsupported' | 'unknown';
  devices: CameraInfo[];
  activeDeviceId?: string;
  activeLabel?: string;
  width: number;
  height: number;
  frameRate: number;
  capabilities?: { zoom?: { min: number; max: number; step: number }; torch?: boolean; facingModes?: string[] };
  recoveries: number;
}

type Listener = (s: CameraState) => void;

/**
 * Componente real de câmera: abre o dispositivo com getUserMedia, troca entre câmeras,
 * aplica resolução/FPS/zoom, detecta desconexões e reconecta sozinho com espera progressiva.
 */
export class CameraManager {
  readonly video: HTMLVideoElement;
  private stream: MediaStream | null = null;
  private listeners = new Set<Listener>();
  private recoverTimer: number | null = null;
  private recoverAttempt = 0;
  private wantActive = false;
  private lastSettings: CameraSettings | null = null;
  state: CameraState = { status: 'idle', devices: [], width: 0, height: 0, frameRate: 0, recoveries: 0 };

  constructor() {
    this.video = document.createElement('video');
    this.video.playsInline = true;
    this.video.muted = true;
    this.video.autoplay = true;
    this.video.setAttribute('playsinline', '');
    if (navigator.mediaDevices?.addEventListener) {
      navigator.mediaDevices.addEventListener('devicechange', () => void this.onDeviceChange());
    }
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    fn(this.state);
    return () => this.listeners.delete(fn);
  }

  private set(patch: Partial<CameraState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l(this.state);
  }

  static isSupported(): boolean {
    return !!navigator.mediaDevices?.getUserMedia;
  }

  async permissionState(): Promise<PermissionState | 'unknown'> {
    try {
      const st = await navigator.permissions.query({ name: 'camera' as PermissionName });
      return st.state;
    } catch {
      return 'unknown';
    }
  }

  async listDevices(): Promise<CameraInfo[]> {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const all = await navigator.mediaDevices.enumerateDevices();
    const cams = all
      .filter((d) => d.kind === 'videoinput')
      .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Câmera ${i + 1}` }));
    this.set({ devices: cams });
    return cams;
  }

  get isActive(): boolean {
    return !!this.stream && this.stream.getVideoTracks().some((t) => t.readyState === 'live');
  }

  get track(): MediaStreamTrack | null {
    return this.stream?.getVideoTracks()[0] ?? null;
  }

  async start(settings: CameraSettings): Promise<void> {
    this.lastSettings = settings;
    this.wantActive = true;
    if (!window.isSecureContext) {
      this.set({ status: 'error', errorKind: 'insecure', error: 'A câmera só funciona em contexto seguro (localhost ou HTTPS).' });
      return;
    }
    if (!CameraManager.isSupported()) {
      this.set({ status: 'error', errorKind: 'unsupported', error: 'Este navegador não oferece acesso à câmera (MediaDevices).' });
      return;
    }
    this.stopTracks();
    this.set({ status: 'requesting', error: undefined, errorKind: undefined });
    const video: MediaTrackConstraints = {
      width: { ideal: settings.width },
      height: { ideal: settings.height },
      frameRate: { ideal: settings.fps, max: Math.max(settings.fps, 30) },
    };
    if (settings.deviceId) video.deviceId = { exact: settings.deviceId };
    else video.facingMode = settings.facingMode;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
    } catch (e) {
      // Se a câmera escolhida sumiu, tenta qualquer câmera antes de desistir.
      const err = e as DOMException;
      if (settings.deviceId && (err.name === 'NotFoundError' || err.name === 'OverconstrainedError')) {
        try {
          this.stream = await navigator.mediaDevices.getUserMedia({ video: { width: video.width, height: video.height }, audio: false });
        } catch (e2) {
          this.fail(e2 as DOMException);
          return;
        }
      } else {
        this.fail(err);
        return;
      }
    }
    const track = this.stream!.getVideoTracks()[0];
    track.addEventListener('ended', () => this.onTrackEnded());
    track.addEventListener('mute', () => this.set({ status: this.wantActive ? 'recovering' : this.state.status }));
    track.addEventListener('unmute', () => this.isActive && this.set({ status: 'active' }));
    this.video.srcObject = this.stream;
    try {
      await this.video.play();
    } catch {
      /* autoplay mudo é permitido; se falhar, o primeiro clique do usuário retoma */
    }
    await new Promise<void>((res) => {
      if (this.video.readyState >= 2) return res();
      const done = () => res();
      this.video.addEventListener('loadeddata', done, { once: true });
      setTimeout(done, 3000);
    });
    this.recoverAttempt = 0;
    const s = track.getSettings();
    const caps = (track.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { zoom?: { min: number; max: number; step: number }; torch?: boolean };
    await this.listDevices();
    this.set({
      status: 'active',
      activeDeviceId: s.deviceId,
      activeLabel: track.label,
      width: s.width ?? this.video.videoWidth,
      height: s.height ?? this.video.videoHeight,
      frameRate: s.frameRate ?? 0,
      capabilities: { zoom: caps.zoom, torch: caps.torch, facingModes: caps.facingMode as string[] | undefined },
    });
    if (settings.zoom !== 1) void this.applyZoom(settings.zoom);
  }

  private fail(err: DOMException): void {
    const map: Record<string, [CameraState['errorKind'], string]> = {
      NotAllowedError: ['permission', 'Permissão da câmera negada. Libere a câmera no ícone de cadeado da barra de endereço e clique em "Tentar novamente".'],
      SecurityError: ['permission', 'O navegador bloqueou a câmera por política de segurança.'],
      NotFoundError: ['not-found', 'Nenhuma câmera encontrada. Conecte uma webcam e clique em "Tentar novamente".'],
      NotReadableError: ['busy', 'A câmera está em uso por outro programa (Zoom, Teams, OBS...). Feche-o e tente de novo.'],
      AbortError: ['busy', 'A câmera não pôde ser iniciada (dispositivo ocupado ou com falha).'],
      OverconstrainedError: ['constraints', 'A câmera não suporta a resolução/FPS pedidos. Reduza a resolução.'],
    };
    const [kind, msg] = map[err.name] ?? ['unknown', `Falha na câmera: ${err.message || err.name}`];
    this.set({ status: 'error', errorKind: kind, error: msg });
    // Ocupada/abortada costuma ser temporário: agenda nova tentativa.
    if (kind === 'busy') this.scheduleRecovery();
  }

  private onTrackEnded(): void {
    if (!this.wantActive) return;
    this.set({ status: 'recovering', error: 'A câmera foi desconectada. Tentando reconectar...' });
    this.scheduleRecovery();
  }

  private async onDeviceChange(): Promise<void> {
    await this.listDevices();
    if (this.wantActive && !this.isActive && this.state.status !== 'requesting') this.scheduleRecovery(true);
  }

  private scheduleRecovery(immediate = false): void {
    if (this.recoverTimer !== null || !this.lastSettings) return;
    const delay = immediate ? 300 : Math.min(8000, 500 * 2 ** this.recoverAttempt++);
    this.recoverTimer = window.setTimeout(async () => {
      this.recoverTimer = null;
      if (!this.wantActive || !this.lastSettings) return;
      this.set({ recoveries: this.state.recoveries + 1 });
      await this.start(this.lastSettings);
      if (!this.isActive && this.recoverAttempt < 6) this.scheduleRecovery();
    }, delay);
  }

  /** Reinício manual ou pelo watchdog (sem perder a configuração). */
  async restart(): Promise<void> {
    if (this.lastSettings) await this.start(this.lastSettings);
  }

  async applyZoom(zoom: number): Promise<boolean> {
    const track = this.track;
    const cap = this.state.capabilities?.zoom;
    if (!track || !cap) return false;
    const z = Math.max(cap.min, Math.min(cap.max, cap.min + (zoom - 1) * ((cap.max - cap.min) / 2)));
    try {
      await track.applyConstraints({ advanced: [{ zoom: z } as MediaTrackConstraintSet] });
      return true;
    } catch {
      return false;
    }
  }

  pause(): void {
    if (this.track) this.track.enabled = false;
    this.video.pause();
    this.set({ status: 'paused' });
  }

  async resume(): Promise<void> {
    if (!this.isActive) return this.restart();
    if (this.track) this.track.enabled = true;
    await this.video.play().catch(() => undefined);
    this.set({ status: 'active' });
  }

  private stopTracks(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  /** Libera a câmera de verdade (a luz da webcam apaga). */
  stop(): void {
    this.wantActive = false;
    if (this.recoverTimer !== null) clearTimeout(this.recoverTimer);
    this.recoverTimer = null;
    this.stopTracks();
    this.set({ status: 'idle', activeDeviceId: undefined, width: 0, height: 0, frameRate: 0 });
  }

  /** Para testes de recuperação: encerra a trilha como se o cabo tivesse sido puxado. */
  simulateDisconnect(): void {
    const t = this.track;
    if (!t) return;
    t.stop();
    this.onTrackEnded();
  }
}
