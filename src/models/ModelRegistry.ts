import { FaceLandmarker, FilesetResolver, HandLandmarker, ImageSegmenter } from '@mediapipe/tasks-vision';

type WasmFileset = Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>;
import { Vault } from '../storage/stores';
import { detectModelFormat, sha256Hex, type FormatInfo, type ModelSlot } from './modelValidation';

export interface ManifestModel {
  id: string;
  slot: ModelSlot;
  name: string;
  file: string;
  size: number;
  sha256: string;
  license: string;
  licenseUrl: string;
  requirements: string;
  source: string;
}

export interface Manifest {
  runtime: { name: string; version: string; license: string };
  models: ManifestModel[];
}

export interface ImportedModel {
  id: string;
  slot: ModelSlot;
  fileName: string;
  size: number;
  sha256: string;
  format: FormatInfo;
  declaredLicense: string;
  bytes: Uint8Array;
  persisted: boolean;
  importedAt: number;
}

export type LoadStatus = 'não carregado' | 'carregando' | 'pronto' | 'falhou';
export type Delegate = 'GPU' | 'CPU';

export interface SlotState {
  slot: ModelSlot;
  source: 'embutido' | 'importado';
  modelName: string;
  status: LoadStatus;
  delegate?: Delegate;
  loadMs?: number;
  error?: string;
  integrity?: 'verificado' | 'divergente' | 'não verificado';
}

export const SLOT_LABEL: Record<ModelSlot, string> = {
  face: 'Rastreamento facial',
  hand: 'Rastreamento de mãos',
  segmenter: 'Segmentação de cena',
};

type Listener = () => void;

/**
 * Registro central de modelos: sabe de onde vem cada modelo (embutido ou importado),
 * verifica integridade por SHA-256, cria as tarefas MediaPipe (GPU com queda para CPU)
 * e mantém o estado real de carregamento de cada "slot". Trocar um modelo não exige
 * reconstruir o resto do sistema: o pipeline pede a tarefa ao registro.
 */
export class ModelRegistry {
  manifest: Manifest | null = null;
  imported = new Map<ModelSlot, ImportedModel>();
  states = new Map<ModelSlot, SlotState>();
  private fileset: Promise<WasmFileset> | null = null;
  private bytesCache = new Map<string, Uint8Array>();
  private listeners = new Set<Listener>();
  forceCpu = false;
  /** true quando o diagnóstico mediu GPU × CPU e escolheu (vale para esta sessão). */
  delegateMeasured = false;
  lastDelegate: Delegate | null = null;

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit(): void {
    for (const l of this.listeners) l();
  }

  async init(): Promise<void> {
    if (this.manifest) return;
    const res = await fetch('./models/manifest.json');
    if (!res.ok) throw new Error('Manifesto de modelos ausente (execute "npm run models").');
    this.manifest = (await res.json()) as Manifest;
    try {
      const saved = await Vault.getAll<ImportedModel>('models');
      for (const m of saved) this.imported.set(m.slot, { ...m, persisted: true });
    } catch {
      /* IndexedDB indisponível */
    }
    for (const slot of ['face', 'hand', 'segmenter'] as ModelSlot[]) {
      this.states.set(slot, {
        slot,
        source: this.imported.has(slot) ? 'importado' : 'embutido',
        modelName: this.imported.get(slot)?.fileName ?? this.builtin(slot)?.name ?? '—',
        status: 'não carregado',
        integrity: 'não verificado',
      });
    }
    this.emit();
  }

  builtin(slot: ModelSlot): ManifestModel | undefined {
    return this.manifest?.models.find((m) => m.slot === slot);
  }

  private patch(slot: ModelSlot, p: Partial<SlotState>): void {
    const cur = this.states.get(slot);
    if (cur) this.states.set(slot, { ...cur, ...p });
    this.emit();
  }

  getFileset(): Promise<WasmFileset> {
    if (!this.fileset) {
      this.fileset = FilesetResolver.forVisionTasks(new URL('./wasm', document.baseURI).href).catch((e) => {
        this.fileset = null;
        throw e;
      });
    }
    return this.fileset;
  }

  async builtinBytes(m: ManifestModel): Promise<Uint8Array> {
    const cached = this.bytesCache.get(m.id);
    if (cached) return cached;
    const res = await fetch(`./models/${m.file}`);
    if (!res.ok) throw new Error(`Arquivo de modelo ausente: ${m.file}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    this.bytesCache.set(m.id, bytes);
    return bytes;
  }

  /** Confere o SHA-256 do arquivo embutido com o manifesto gerado na instalação. */
  async verifyBuiltin(slot: ModelSlot): Promise<{ ok: boolean; expected: string; actual: string; size: number }> {
    const m = this.builtin(slot);
    if (!m) throw new Error('Modelo não listado no manifesto');
    const bytes = await this.builtinBytes(m);
    const actual = await sha256Hex(bytes);
    const ok = actual === m.sha256 && bytes.byteLength === m.size;
    if (!this.imported.has(slot)) this.patch(slot, { integrity: ok ? 'verificado' : 'divergente' });
    return { ok, expected: m.sha256, actual, size: bytes.byteLength };
  }

  async slotBytes(slot: ModelSlot): Promise<Uint8Array> {
    const imp = this.imported.get(slot);
    if (imp) return imp.bytes;
    const m = this.builtin(slot);
    if (!m) throw new Error(`Sem modelo para ${SLOT_LABEL[slot]}`);
    return this.builtinBytes(m);
  }

  private async create<T>(slot: ModelSlot, factory: (fs: WasmFileset, bytes: Uint8Array, d: Delegate) => Promise<T>, track = true): Promise<T> {
    if (track) this.patch(slot, { status: 'carregando', error: undefined });
    const t0 = performance.now();
    try {
      const fs = await this.getFileset();
      const bytes = await this.slotBytes(slot);
      let task: T;
      let delegate: Delegate = this.forceCpu ? 'CPU' : 'GPU';
      try {
        task = await factory(fs, bytes, delegate);
      } catch (gpuErr) {
        if (delegate === 'CPU') throw gpuErr;
        console.warn(`[modelos] GPU indisponível para ${slot}, usando CPU`, gpuErr);
        delegate = 'CPU';
        task = await factory(fs, bytes, delegate);
      }
      if (track) this.patch(slot, { status: 'pronto', delegate, loadMs: performance.now() - t0 });
      this.lastDelegate = delegate;
      return task;
    } catch (e) {
      if (track) this.patch(slot, { status: 'falhou', error: (e as Error).message ?? String(e) });
      throw e;
    }
  }

  createFace(mode: 'VIDEO' | 'IMAGE', numFaces = 1): Promise<FaceLandmarker> {
    return this.create('face', (fs, bytes, delegate) =>
      FaceLandmarker.createFromOptions(fs, {
        baseOptions: { modelAssetBuffer: bytes, delegate },
        runningMode: mode,
        numFaces,
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: true,
        minFaceDetectionConfidence: 0.5,
        minFacePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      }),
      mode === 'VIDEO',
    );
  }

  createHand(): Promise<HandLandmarker> {
    return this.create('hand', (fs, bytes, delegate) =>
      HandLandmarker.createFromOptions(fs, {
        baseOptions: { modelAssetBuffer: bytes, delegate },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      }),
    );
  }

  createSegmenter(mode: 'VIDEO' | 'IMAGE' = 'VIDEO'): Promise<ImageSegmenter> {
    return this.create('segmenter', async (fs, bytes, delegate) => {
      const seg = await ImageSegmenter.createFromOptions(fs, {
        baseOptions: { modelAssetBuffer: bytes, delegate },
        runningMode: mode,
        outputCategoryMask: true,
        outputConfidenceMasks: false,
      });
      return seg;
    }, mode === 'VIDEO');
  }

  /** Importa um arquivo do usuário, valida formato e (opcionalmente) persiste no cofre local. */
  async importModel(slot: ModelSlot, file: File, declaredLicense: string, persist: boolean): Promise<ImportedModel> {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const format = detectModelFormat(bytes, file.name);
    const model: ImportedModel = {
      id: `import-${slot}`,
      slot,
      fileName: file.name,
      size: bytes.byteLength,
      sha256: await sha256Hex(bytes),
      format,
      declaredLicense: declaredLicense.trim() || 'não informada',
      bytes,
      persisted: persist,
      importedAt: Date.now(),
    };
    if (!format.executable) return model; // o chamador mostra o motivo; nada é instalado
    this.imported.set(slot, model);
    if (persist) await Vault.put('models', model).catch(() => undefined);
    this.patch(slot, { source: 'importado', modelName: file.name, status: 'não carregado', integrity: 'não verificado' });
    return model;
  }

  async removeImported(slot: ModelSlot): Promise<void> {
    this.imported.delete(slot);
    await Vault.delete('models', `import-${slot}`).catch(() => undefined);
    this.patch(slot, { source: 'embutido', modelName: this.builtin(slot)?.name ?? '—', status: 'não carregado' });
  }

  markUnloaded(slot: ModelSlot): void {
    this.patch(slot, { status: 'não carregado', delegate: undefined });
  }
}

export const modelRegistry = new ModelRegistry();
