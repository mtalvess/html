import { CameraManager, type CameraState } from '../camera/CameraManager';
import { OcclusionMask } from '../composition/OcclusionMask';
import type { Settings, ViewMode } from '../core/settings';
import { Recorder, WATERMARK, captureImage, type MediaItem } from '../export/media';
import { modelRegistry } from '../models/ModelRegistry';
import { Governor, type RuntimeParams } from '../performance/Governor';
import { PerfMonitor, type PerfSnapshot, type StageTimes } from '../performance/PerfMonitor';
import { ColorSampler } from '../quality/ColorSampler';
import type { PreparedReference } from '../reference/ReferenceAnalyzer';
import { Renderer, type EffectId } from '../render/Renderer';
import { SceneSegmenter, type SegFrame } from '../segmentation/SceneSegmenter';
import { FaceTracker, HandTracker, type FaceFrame, type HandFrame } from '../tracking/trackers';
import { AvatarRenderer } from '../transform/avatars';
import { buildReferenceMesh } from '../transform/referenceMesh';

export type ModuleName = 'face' | 'hand' | 'segmenter' | 'renderer';
export type ModuleStatus = 'desligado' | 'carregando' | 'ativo' | 'falhou' | 'recuperando';

export interface ModuleHealth {
  status: ModuleStatus;
  error?: string;
  restarts: number;
}

export interface PipelineEvent {
  at: number;
  level: 'info' | 'aviso' | 'erro';
  message: string;
}

export interface PipelineState {
  running: boolean; // transformação ligada
  paused: boolean;
  camera: CameraState;
  modules: Record<ModuleName, ModuleHealth>;
  tracking: Pick<FaceFrame, 'status' | 'presence' | 'pose' | 'pose3d' | 'motion' | 'lostMs'> & { blinkA: number; blinkB: number; jaw: number; smile: number; brow: number };
  hands: number;
  occlusion: number;
  perf: PerfSnapshot;
  params: RuntimeParams;
  recording: boolean;
  recordMs: number;
  referenceReady: boolean;
  fallbackOriginal: boolean; // transformação falhou → mostrando original
  events: PipelineEvent[];
}

const MODULES: ModuleName[] = ['face', 'hand', 'segmenter', 'renderer'];

/**
 * Orquestra câmera → rastreamento → segmentação → máscara → camada → composição → saída.
 * Cada módulo roda isolado em try/catch: se um falha, ele é reiniciado com espera
 * progressiva e o restante continua (sem mãos/segmentação a transformação segue;
 * sem rastreamento ou GPU, o vídeo original é mostrado).
 */
export class Pipeline {
  readonly camera = new CameraManager();
  readonly renderer = new Renderer();
  readonly output: HTMLCanvasElement;
  private octx: CanvasRenderingContext2D;
  private mask = new OcclusionMask();
  private avatar = new AvatarRenderer();
  private sampler = new ColorSampler();
  private perf = new PerfMonitor();
  private governor: Governor;
  private recorder = new Recorder();
  private face: FaceTracker | null = null;
  private hand: HandTracker | null = null;
  private seg: SceneSegmenter | null = null;
  private segFrame: SegFrame | null = null;
  private handFrame: HandFrame = { hands: [], inferMs: 0, updatedAt: 0 };
  private frameNo = 0;
  private lastVideoTime = -1;
  private loopHandle: number | null = null;
  private useRvfc = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
  private tickTimer: number | null = null;
  private listeners = new Set<(s: PipelineState) => void>();
  private moduleRetry: Partial<Record<ModuleName, number>> = {};
  // Proteção contra GPU que carrega o modelo mas não detecta nada (alguns drivers no Windows)
  private faceLoadedAt = 0;
  private faceEverSeen = false;
  private faceDelegateFallbackDone = false;
  private watchdogStrikes = 0;
  private watchVideoTime = -1;
  settings: Settings;
  state: PipelineState;

  constructor(settings: Settings) {
    this.settings = settings;
    this.output = document.createElement('canvas');
    this.output.className = 'stage-canvas';
    this.octx = this.output.getContext('2d')!;
    this.governor = new Governor(settings.performance.mode, settings.performance.targetFps);
    const mod = (): ModuleHealth => ({ status: 'desligado', restarts: 0 });
    this.state = {
      running: false,
      paused: false,
      camera: this.camera.state,
      modules: { face: mod(), hand: mod(), segmenter: mod(), renderer: { status: this.renderer.ready ? 'ativo' : 'falhou', error: this.renderer.error ?? undefined, restarts: 0 } },
      tracking: { status: 'parado', presence: 0, pose: { yaw: 0, pitch: 0, roll: 0 }, pose3d: null, motion: 0, lostMs: 0, blinkA: 0, blinkB: 0, jaw: 0, smile: 0, brow: 0 },
      hands: 0,
      occlusion: 0,
      perf: this.perf.snapshot,
      params: this.governor.params,
      recording: false,
      recordMs: 0,
      referenceReady: false,
      fallbackOriginal: false,
      events: [],
    };
    this.camera.subscribe((c) => {
      const prev = this.state.camera.status;
      this.state.camera = c;
      if (prev !== c.status && c.status === 'active') this.log('info', `Câmera ativa: ${c.activeLabel ?? ''} ${c.width}×${c.height}`);
      if (prev !== c.status && c.status === 'error') this.log('erro', c.error ?? 'Falha na câmera');
      if (prev !== c.status && c.status === 'recovering') this.log('aviso', 'Câmera desconectada: reconectando');
      this.emit();
    });
    this.renderer.onContextChange = (lost) => {
      this.setModule('renderer', lost ? 'recuperando' : 'ativo', lost ? 'Contexto da GPU perdido' : undefined);
      this.log(lost ? 'aviso' : 'info', lost ? 'GPU reiniciada pelo sistema: mostrando vídeo original' : 'GPU recuperada');
    };
    this.tickTimer = window.setInterval(() => this.tick(), 1000);
  }

  subscribe(fn: (s: PipelineState) => void): () => void {
    this.listeners.add(fn);
    fn(this.state);
    return () => this.listeners.delete(fn);
  }
  private emit(): void {
    this.state = { ...this.state };
    for (const l of this.listeners) l(this.state);
  }
  log(level: PipelineEvent['level'], message: string): void {
    this.state.events = [{ at: Date.now(), level, message }, ...this.state.events].slice(0, 60);
    this.emit();
  }
  private setModule(m: ModuleName, status: ModuleStatus, error?: string): void {
    const cur = this.state.modules[m];
    this.state.modules = { ...this.state.modules, [m]: { ...cur, status, error } };
    this.emit();
  }

  updateSettings(s: Settings): void {
    const prev = this.settings;
    this.settings = s;
    if (prev.performance.mode !== s.performance.mode || prev.performance.targetFps !== s.performance.targetFps) {
      this.state.params = this.governor.setMode(s.performance.mode, s.performance.targetFps);
      this.log('info', `Modo de desempenho: ${s.performance.mode}`);
    }
    this.face?.setSmoothing(s.quality.smoothing);
    if (prev.camera.zoom !== s.camera.zoom) void this.camera.applyZoom(s.camera.zoom);
    const camChanged = (['deviceId', 'facingMode', 'width', 'height', 'fps'] as const).some((k) => prev.camera[k] !== s.camera[k]);
    if (camChanged && this.camera.isActive) void this.startCamera();
  }

  // ---------- Câmera ----------
  async startCamera(): Promise<void> {
    await this.camera.start(this.settings.camera);
    if (this.camera.isActive) this.startLoop();
  }

  stopCamera(): void {
    this.stopLoop();
    this.camera.stop();
    this.clearOutput();
  }

  // ---------- Módulos ----------
  private async loadModule(m: ModuleName): Promise<void> {
    this.setModule(m, this.state.modules[m].restarts ? 'recuperando' : 'carregando');
    try {
      if (m === 'face') {
        this.face?.close();
        this.face = new FaceTracker(await modelRegistry.createFace('VIDEO', 1));
        this.faceLoadedAt = performance.now();
        this.faceEverSeen = false;
        this.face.setSmoothing(this.settings.quality.smoothing);
      } else if (m === 'hand') {
        this.hand?.close();
        this.hand = new HandTracker(await modelRegistry.createHand());
      } else if (m === 'segmenter') {
        this.seg?.close();
        const seg = new SceneSegmenter(await modelRegistry.createSegmenter('VIDEO'));
        if (!seg.isCompatible()) {
          seg.close();
          throw new Error(`Modelo de segmentação incompatível: ${seg.labels.length} classes (esperado 6)`);
        }
        this.seg = seg;
      }
      this.setModule(m, 'ativo');
      this.moduleRetry[m] = 0;
    } catch (e) {
      this.setModule(m, 'falhou', (e as Error).message);
      this.log('erro', `Módulo ${m} falhou ao carregar: ${(e as Error).message}`);
      throw e;
    }
  }

  /** Reinicia um módulo com falha sem derrubar os demais (espera progressiva). */
  private scheduleModuleRestart(m: ModuleName, err: unknown): void {
    if (m === 'face') this.face = null;
    if (m === 'hand') this.hand = null;
    if (m === 'segmenter') this.seg = null;
    const attempt = (this.moduleRetry[m] ?? 0) + 1;
    this.moduleRetry[m] = attempt;
    this.state.modules[m] = { ...this.state.modules[m], restarts: this.state.modules[m].restarts + 1 };
    this.setModule(m, 'recuperando', (err as Error)?.message ?? String(err));
    this.log('aviso', `Módulo ${m} falhou durante a execução; reiniciando (tentativa ${attempt})`);
    if (attempt > 5) {
      this.setModule(m, 'falhou', 'Falhou repetidamente; desativado nesta sessão. Use "Reiniciar rastreamento".');
      return;
    }
    window.setTimeout(() => {
      if (this.state.running) void this.loadModule(m).catch(() => this.scheduleModuleRestart(m, new Error('recarga falhou')));
    }, Math.min(10000, 400 * 2 ** attempt));
  }

  /**
   * Se o rosto nunca foi encontrado 6 s depois de carregar o modelo em GPU, testa a mesma
   * imagem na CPU. Se a CPU encontra um rosto, a GPU deste computador está devolvendo
   * resultados vazios: passa todos os modelos para CPU (uma vez por sessão).
   */
  private checkGpuNoDetection(): void {
    if (this.faceEverSeen || this.faceDelegateFallbackDone || !this.faceLoadedAt) return;
    if (performance.now() - this.faceLoadedAt < 6000) return;
    if (modelRegistry.states.get('face')?.delegate !== 'GPU') return;
    this.faceDelegateFallbackDone = true;
    const v = this.camera.video;
    void (async () => {
      let cpuFinds = false;
      try {
        const prev = modelRegistry.forceCpu;
        modelRegistry.forceCpu = true;
        const probe = await modelRegistry.createFace('IMAGE', 1);
        modelRegistry.forceCpu = prev;
        cpuFinds = probe.detect(v).faceLandmarks.length > 0;
        probe.close();
      } catch (e) {
        this.log('aviso', `Teste de rosto em CPU falhou: ${(e as Error).message}`);
      }
      if (cpuFinds && !this.faceEverSeen && this.state.running) {
        this.log('aviso', 'A GPU deste computador não detectou o rosto, mas a CPU sim: passando a IA para CPU');
        modelRegistry.forceCpu = true;
        await this.restartTracking();
      } else if (!this.faceEverSeen) {
        this.log('aviso', 'Nenhum rosto encontrado. Fique de frente para a câmera, com o rosto bem iluminado.');
      }
    })();
  }

  async startTransform(): Promise<void> {
    if (this.state.running) return;
    if (!this.camera.isActive) await this.startCamera();
    if (!this.camera.isActive) return;
    this.state.running = true;
    this.state.fallbackOriginal = false;
    this.emit();
    await modelRegistry.init();
    if (this.renderer.isSoftwareGpu && !modelRegistry.forceCpu && !modelRegistry.delegateMeasured) {
      modelRegistry.forceCpu = true;
      this.log('aviso', `GPU emulada por software (${this.renderer.gpuInfo}): modelos em CPU (XNNPACK), que é mais rápido neste caso`);
    }
    const results = await Promise.allSettled([this.loadModule('face'), this.loadModule('segmenter'), this.loadModule('hand')]);
    if (results[0].status === 'rejected') {
      this.state.fallbackOriginal = true;
      this.log('erro', 'Sem rastreamento facial não há transformação: mostrando o vídeo original.');
    }
    if (results[1].status === 'rejected' || results[2].status === 'rejected') {
      this.log('aviso', 'Preservação de mãos/objetos reduzida: um dos módulos de cena não carregou.');
    }
    this.log('info', 'Transformação iniciada');
  }

  stopTransform(): void {
    if (!this.state.running) return;
    this.state.running = false;
    this.face?.close();
    this.hand?.close();
    this.seg?.close();
    this.face = this.hand = this.seg = null;
    this.segFrame = null;
    this.handFrame = { hands: [], inferMs: 0, updatedAt: 0 };
    this.mask.clear();
    this.sampler.reset();
    for (const m of ['face', 'hand', 'segmenter'] as ModuleName[]) {
      this.setModule(m, 'desligado');
      modelRegistry.markUnloaded(m as 'face' | 'hand' | 'segmenter');
    }
    this.state.tracking = { ...this.state.tracking, status: 'parado', presence: 0 };
    this.log('info', 'Transformação parada');
  }

  /** Recria o rastreador (zera o estado interno do MediaPipe e os filtros). */
  async restartTracking(): Promise<void> {
    this.moduleRetry = {};
    for (const m of ['face', 'hand', 'segmenter'] as ModuleName[]) this.state.modules[m] = { ...this.state.modules[m], restarts: 0 };
    if (!this.state.running) return;
    this.state.fallbackOriginal = false;
    this.sampler.reset();
    this.mask.clear();
    await Promise.allSettled([this.loadModule('face'), this.loadModule('hand'), this.loadModule('segmenter')]);
    this.log('info', 'Rastreamento reiniciado');
  }

  pause(): void {
    this.state.paused = true;
    this.camera.pause();
    this.emit();
  }
  async resume(): Promise<void> {
    this.state.paused = false;
    await this.camera.resume();
    this.startLoop();
    this.emit();
  }

  setReference(ref: PreparedReference | null): void {
    if (ref) this.renderer.setReference(ref.canvas, ref.mesh, ref.stats);
    else this.renderer.clearReference();
    this.state.referenceReady = !!ref;
    this.emit();
  }

  // ---------- Laço de vídeo ----------
  private startLoop(): void {
    if (this.loopHandle !== null) return;
    const v = this.camera.video;
    if (this.useRvfc) {
      const cb = (now: number, meta: VideoFrameCallbackMetadata) => {
        this.loopHandle = v.requestVideoFrameCallback(cb);
        this.perf.captured(meta.presentedFrames);
        this.process(now, meta.captureTime);
      };
      this.loopHandle = v.requestVideoFrameCallback(cb);
    } else {
      const cb = (now: number) => {
        this.loopHandle = requestAnimationFrame(cb);
        if (v.currentTime === this.lastVideoTime) return;
        this.lastVideoTime = v.currentTime;
        this.perf.captured();
        this.process(now);
      };
      this.loopHandle = requestAnimationFrame(cb);
    }
  }

  private stopLoop(): void {
    if (this.loopHandle === null) return;
    if (this.useRvfc) this.camera.video.cancelVideoFrameCallback(this.loopHandle);
    else cancelAnimationFrame(this.loopHandle);
    this.loopHandle = null;
  }

  private process(now: number, captureTime?: number): void {
    if (this.state.paused) return;
    const v = this.camera.video;
    const vw = v.videoWidth;
    const vh = v.videoHeight;
    if (!vw || !vh || v.readyState < 2) return;
    this.frameNo++;
    const s = this.settings;
    const params = this.governor.params;
    const st: StageTimes = { face: 0, hands: 0, seg: 0, mask: 0, layer: 0, render: 0, total: 0 };
    const tStart = performance.now();
    let face: FaceFrame | null = null;

    if (this.state.running) {
      // 1) Rastreamento facial — todo quadro
      if (this.face) {
        try {
          face = this.face.detect(v, now, vw / vh);
          if (face.present) this.faceEverSeen = true;
          else this.checkGpuNoDetection();
          st.face = face.inferMs;
        } catch (e) {
          this.face?.close();
          this.scheduleModuleRestart('face', e);
        }
      }
      // 2) Mãos e segmentação — espaçados pelo motor de desempenho
      const needScene = face?.present && (s.composition.preserveHands || s.composition.preserveObjects || s.composition.preserveAccessories);
      if (this.hand && needScene && s.composition.preserveHands && this.frameNo % params.handInterval === 0) {
        try {
          this.handFrame = this.hand.detect(v, now);
          st.hands = this.handFrame.inferMs;
        } catch (e) {
          this.hand?.close();
          this.scheduleModuleRestart('hand', e);
        }
      }
      if (now - this.handFrame.updatedAt > 600) this.handFrame = { hands: [], inferMs: 0, updatedAt: this.handFrame.updatedAt };
      let segUpdated = false;
      if (this.seg && needScene && this.frameNo % params.segInterval === 0) {
        try {
          this.segFrame = this.seg.segment(v, now);
          st.seg = this.segFrame?.inferMs ?? 0;
          segUpdated = true;
        } catch (e) {
          this.seg?.close();
          this.scheduleModuleRestart('segmenter', e);
        }
      }
      // 3) Máscara de oclusão
      if (face?.present && (segUpdated || st.hands > 0)) {
        const t = performance.now();
        this.mask.update(face, this.segFrame, this.handFrame, s.composition, s.transform.mode);
        st.mask = performance.now() - t;
      }
      // 4) Camada: amostra de cor (a cada 4 quadros), avatar ou malha genérica de efeitos
      const t = performance.now();
      if (face && (face.present || face.presence > 0)) {
        if (this.frameNo % 4 === 0) this.sampler.update(v, vw, vh, face.present ? face.landmarks : null);
        if (s.transform.mode === 'avatar') {
          const rw = Math.round(vw * params.renderScale);
          const rh = Math.round(vh * params.renderScale);
          this.avatar.draw(face, s.transform.avatarId, rw, rh, s.quality.shadows, now / 1000);
        } else if (s.transform.mode === 'effect' && !this.renderer.hasGenericMesh && face.present && Math.abs(face.pose.yaw) < 20) {
          this.renderer.setGenericMesh(buildReferenceMesh(face.landmarks, vw / vh, s.quality.edgeSoftness));
        }
      }
      st.layer = performance.now() - t;
    }

    // 5) Composição
    const tr = performance.now();
    const transformed = this.state.running && !this.state.fallbackOriginal && !!face;
    if (this.renderer.ready && !this.renderer.lost) {
      try {
        this.renderer.render({
          video: v,
          landmarks: face?.present || (face && face.presence > 0) ? face.landmarks : null,
          presence: transformed ? (face?.presence ?? 0) : 0,
          mode: s.transform.mode,
          effect: s.transform.effectId as EffectId,
          avatarCanvas: this.avatar.canvas,
          maskCanvas: this.mask.canvas,
          maskVersion: this.mask.version,
          view: this.viewMode,
          quality: s.quality,
          intensity: s.transform.intensity,
          occlusionStrength: s.composition.preserveHands || s.composition.preserveObjects || s.composition.preserveAccessories ? 1 : 0,
          keepLiveEyes: s.transform.keepLiveEyes,
          keepLiveMouth: s.transform.keepLiveMouth,
          mirror: s.camera.mirror && s.camera.facingMode === 'user',
          zoom: this.state.camera.capabilities?.zoom ? 1 : s.camera.zoom,
          panX: s.camera.panX,
          panY: s.camera.panY,
          params,
          live: this.sampler.live,
          ambient: this.sampler.ambient,
          time: now / 1000,
        });
        this.blitOutput(this.renderer.canvas, transformed && this.viewMode !== 'original' && (face?.presence ?? 0) > 0.01);
      } catch (e) {
        this.setModule('renderer', 'falhou', (e as Error).message);
        this.blitOriginal(v);
      }
    } else {
      this.blitOriginal(v);
    }
    st.render = performance.now() - tr;
    st.total = performance.now() - tStart;
    this.perf.frame(st, captureTime ? captureTime : undefined);

    if (face) {
      const b = face.blend;
      this.state.tracking = {
        status: face.status,
        presence: face.presence,
        pose: face.pose,
        pose3d: face.pose3d,
        motion: face.motion,
        lostMs: face.lostMs,
        blinkA: b.eyeBlinkRight ?? 0,
        blinkB: b.eyeBlinkLeft ?? 0,
        jaw: b.jawOpen ?? 0,
        smile: ((b.mouthSmileLeft ?? 0) + (b.mouthSmileRight ?? 0)) / 2,
        brow: b.browInnerUp ?? 0,
      };
    }
    this.state.hands = this.handFrame.hands.length;
    this.state.occlusion = this.mask.coverage;
  }

  viewMode: ViewMode = 'transformed';

  private syntheticOnScreen = false;

  private blitOutput(src: HTMLCanvasElement, synthetic: boolean): void {
    const o = this.output;
    if (o.width !== src.width || o.height !== src.height) {
      o.width = src.width;
      o.height = src.height;
    }
    this.octx.drawImage(src, 0, 0);
    this.syntheticOnScreen = synthetic;
    if (synthetic) this.drawWatermark();
  }

  private blitOriginal(v: HTMLVideoElement): void {
    const o = this.output;
    if (o.width !== v.videoWidth || o.height !== v.videoHeight) {
      o.width = v.videoWidth;
      o.height = v.videoHeight;
    }
    const c = this.octx;
    c.save();
    if (this.settings.camera.mirror && this.settings.camera.facingMode === 'user') {
      c.translate(o.width, 0);
      c.scale(-1, 1);
    }
    c.drawImage(v, 0, 0, o.width, o.height);
    c.restore();
    this.syntheticOnScreen = false;
  }

  private clearOutput(): void {
    this.octx.clearRect(0, 0, this.output.width, this.output.height);
  }

  /** Marca obrigatória de conteúdo sintético: entra em tudo que é exibido, capturado ou gravado. */
  private drawWatermark(): void {
    const c = this.octx;
    const h = this.output.height;
    const fs = Math.max(11, Math.round(h * 0.026));
    c.save();
    c.font = `600 ${fs}px Inter, system-ui, sans-serif`;
    const tw = c.measureText(WATERMARK).width;
    const pad = fs * 0.6;
    c.fillStyle = 'rgba(8,10,14,0.55)';
    c.beginPath();
    c.roundRect(pad, h - fs * 2.2 - pad * 0.4, tw + pad * 2, fs * 1.9, fs * 0.5);
    c.fill();
    c.fillStyle = 'rgba(255,255,255,0.92)';
    c.textBaseline = 'middle';
    c.fillText(WATERMARK, pad * 2, h - fs * 1.25 - pad * 0.4);
    c.restore();
  }

  // ---------- Saída ----------
  async capture(): Promise<MediaItem> {
    const e = this.settings.export;
    return captureImage(this.output, e.imageFormat, e.imageQuality, this.syntheticOnScreen);
  }

  startRecording(): void {
    this.recorder.start(this.output, Math.max(15, this.state.perf.fps || 30), this.settings.export.videoBitrateMbps, this.state.running);
    this.state.recording = true;
    this.log('info', 'Gravação iniciada pelo usuário');
  }

  async stopRecording(): Promise<MediaItem | null> {
    const item = await this.recorder.stop(this.output.width, this.output.height);
    this.state.recording = false;
    this.state.recordMs = 0;
    this.log('info', 'Gravação finalizada');
    this.emit();
    return item;
  }

  // ---------- Medição, governador e watchdog (1 Hz) ----------
  private tick(): void {
    const v = this.camera.video;
    const snap = this.perf.tick(this.output.width, this.output.height);
    this.state.perf = snap;
    if (this.state.running && this.camera.isActive && !this.state.paused) {
      const d = this.governor.update({ fps: snap.fps, procMs: snap.procMs, captureFps: snap.captureFps });
      if (d.changed) {
        this.state.params = d.params;
        this.log('info', `Motor adaptativo: ${d.reason} (nível ${d.params.level})`);
      }
    }
    this.state.recordMs = this.recorder.elapsedMs;
    // Watchdog: a câmera está "ativa" mas o vídeo parou de avançar → reinicia a câmera.
    // Mede o relógio do próprio vídeo (não o tempo de processamento): um quadro lento não é travamento.
    const live = this.camera.isActive && !this.state.paused;
    if (live && v.currentTime === this.watchVideoTime) this.watchdogStrikes++;
    else this.watchdogStrikes = 0;
    this.watchVideoTime = v.currentTime;
    if (live && this.watchdogStrikes >= 4) {
      this.watchdogStrikes = 0;
      this.log('aviso', 'A câmera parou de entregar imagens por 4 s: reiniciando a câmera (watchdog)');
      this.stopLoop();
      void this.camera.restart().then(() => this.camera.isActive && this.startLoop());
    } else if (this.camera.isActive && this.loopHandle === null && !this.state.paused) {
      this.startLoop();
    }
    this.emit();
  }

  /** Encerra tudo: para gravação, solta a câmera e libera os modelos da memória. */
  async endSession(): Promise<void> {
    if (this.recorder.recording) await this.stopRecording();
    this.stopTransform();
    this.stopCamera();
    this.state.paused = false;
    this.log('info', 'Sessão encerrada: câmera liberada e modelos descarregados');
  }

  destroy(): void {
    void this.endSession();
    if (this.tickTimer !== null) clearInterval(this.tickTimer);
  }

  modulesList(): ModuleName[] {
    return MODULES;
  }
}
