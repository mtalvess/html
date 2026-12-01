/** Tipos e valores padrão de configuração. Somente preferências — nunca imagens. */

export type PerfMode = 'balanced' | 'quality' | 'fluid' | 'eco' | 'adaptive';
export type TransformMode = 'avatar' | 'reference' | 'effect';
export type ViewMode = 'transformed' | 'original' | 'split';

export interface CameraSettings {
  deviceId?: string;
  facingMode: 'user' | 'environment';
  width: number;
  height: number;
  fps: number;
  mirror: boolean;
  zoom: number; // 1..3 (zoom de visualização; usa zoom óptico se a câmera suportar)
  panX: number; // -1..1
  panY: number; // -1..1
}

export interface TransformSettings {
  mode: TransformMode;
  avatarId: string;
  effectId: string;
  intensity: number; // 0..1
  keepLiveEyes: boolean;
  keepLiveMouth: boolean;
}

export interface QualitySettings {
  exposure: number; // -1..1 (EV aproximado)
  contrast: number; // -1..1
  brightness: number; // -1..1
  temperature: number; // -1 (frio) .. 1 (quente)
  saturation: number; // -1..1
  sharpen: number; // 0..1
  denoise: number; // 0..1
  colorMatch: number; // 0..1 adaptação de tom da camada à cena
  lightMatch: number; // 0..1 adaptação da luz lateral
  shadows: number; // 0..1 integração de sombra
  edgeSoftness: number; // 0..1
  smoothing: number; // 0..1 estabilidade (anti-tremor) vs resposta
}

export interface CompositionSettings {
  preserveHands: boolean;
  preserveObjects: boolean;
  preserveAccessories: boolean;
  occlusionSensitivity: number; // 0..1
}

export interface PerformanceSettings {
  mode: PerfMode;
  targetFps: number;
}

export interface ExportSettings {
  imageFormat: 'image/png' | 'image/jpeg' | 'image/webp';
  imageQuality: number; // 0.5..1
  videoBitrateMbps: number; // 1..16
}

export interface PrivacySettings {
  persistReferences: boolean;
}

export interface Settings {
  version: 1;
  camera: CameraSettings;
  transform: TransformSettings;
  quality: QualitySettings;
  composition: CompositionSettings;
  performance: PerformanceSettings;
  export: ExportSettings;
  privacy: PrivacySettings;
}

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  camera: { facingMode: 'user', width: 1280, height: 720, fps: 30, mirror: true, zoom: 1, panX: 0, panY: 0 },
  transform: { mode: 'avatar', avatarId: 'robo', effectId: 'neon', intensity: 1, keepLiveEyes: true, keepLiveMouth: true },
  quality: {
    exposure: 0, contrast: 0, brightness: 0, temperature: 0, saturation: 0,
    sharpen: 0.2, denoise: 0.15, colorMatch: 0.8, lightMatch: 0.6, shadows: 0.5, edgeSoftness: 0.5, smoothing: 0.5,
  },
  composition: { preserveHands: true, preserveObjects: true, preserveAccessories: true, occlusionSensitivity: 0.5 },
  performance: { mode: 'adaptive', targetFps: 30 },
  export: { imageFormat: 'image/png', imageQuality: 0.92, videoBitrateMbps: 6 },
  privacy: { persistReferences: false },
};

/** Mescla profunda tolerante: campos desconhecidos são descartados, ausentes recebem padrão. */
export function mergeSettings(base: Settings, patch: unknown): Settings {
  if (!patch || typeof patch !== 'object') return structuredClone(base);
  const out = structuredClone(base) as unknown as Record<string, Record<string, unknown>>;
  const p = patch as Record<string, unknown>;
  for (const section of Object.keys(out)) {
    if (section === 'version') continue;
    const src = p[section];
    if (!src || typeof src !== 'object') continue;
    for (const key of Object.keys(out[section])) {
      const v = (src as Record<string, unknown>)[key];
      if (v !== undefined && typeof v === typeof out[section][key]) out[section][key] = v;
    }
    // deviceId é opcional (ausente no padrão)
    if (section === 'camera' && typeof (src as Record<string, unknown>).deviceId === 'string') {
      out.camera.deviceId = (src as Record<string, unknown>).deviceId;
    }
  }
  return out as unknown as Settings;
}
