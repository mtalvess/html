import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Settings } from '../core/settings';
import type { MediaItem } from '../export/media';
import { Pipeline, type PipelineState } from '../pipeline/Pipeline';
import { modelRegistry } from '../models/ModelRegistry';
import { DEFAULT_FRAMING, type ConsentKind, type Framing, type PreparedReference, type ReferenceReport } from '../reference/ReferenceAnalyzer';
import { SettingsStore, Vault } from '../storage/stores';
import { filesFromTransfer, isWebImageDrag } from '../reference/imageImport';

export interface RefItem {
  id: string;
  name: string;
  blob: Blob;
  url: string;
  framing: Framing;
  consent: ConsentKind | null;
  status: 'nova' | 'analisando' | 'pronta' | 'incompatível' | 'erro';
  report?: ReferenceReport;
  prepared?: PreparedReference;
  error?: string;
  persisted: boolean;
}

interface StoredRef {
  id: string;
  name: string;
  blob: Blob;
  framing: Framing;
  consent: ConsentKind | null;
}

export type Page = 'studio' | 'references' | 'quality' | 'diagnostics' | 'models' | 'privacy';

interface Ctx {
  pipeline: Pipeline;
  state: PipelineState;
  settings: Settings;
  update: (fn: (s: Settings) => Settings) => void;
  page: Page;
  setPage: (p: Page) => void;
  refs: RefItem[];
  setRefs: (fn: (r: RefItem[]) => RefItem[]) => void;
  activeRefId: string | null;
  activateRef: (id: string | null) => void;
  media: MediaItem[];
  addMedia: (m: MediaItem) => void;
  removeMedia: (id: string) => void;
  clearSessionData: () => void;
  persistRef: (r: RefItem, persist: boolean) => Promise<void>;
  /** Arquivos soltos/colados em qualquer lugar da janela, à espera da aba Referências. */
  incoming: { files: File[]; webDrag: boolean; at: number } | null;
  consumeIncoming: () => void;
}

const AppCtx = createContext<Ctx | null>(null);

export function useApp(): Ctx {
  const c = useContext(AppCtx);
  if (!c) throw new Error('AppContext ausente');
  return c;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(() => SettingsStore.load());
  const pipelineRef = useRef<Pipeline | null>(null);
  if (!pipelineRef.current) pipelineRef.current = new Pipeline(settings);
  const pipeline = pipelineRef.current;
  const [state, setState] = useState<PipelineState>(pipeline.state);
  const [page, setPage] = useState<Page>('studio');
  const [refs, setRefsState] = useState<RefItem[]>([]);
  const [activeRefId, setActiveRefId] = useState<string | null>(null);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [incoming, setIncoming] = useState<Ctx['incoming']>(null);

  // Soltar imagem em QUALQUER lugar da janela (ou colar com Ctrl+V) vai para Referências.
  // Sem isto, soltar fora da área marcada faz o navegador trocar o app pela foto.
  useEffect(() => {
    const over = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files') || isWebImageDrag(e.dataTransfer)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      e.preventDefault();
      if ((e as DragEvent & { ftsHandled?: boolean }).ftsHandled) return;
      const files = filesFromTransfer(e.dataTransfer);
      setIncoming({ files, webDrag: !files.length && isWebImageDrag(e.dataTransfer), at: Date.now() });
      setPage('references');
    };
    const paste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      const files = filesFromTransfer(e.clipboardData);
      if (!files.length) return;
      e.preventDefault();
      setIncoming({ files, webDrag: false, at: Date.now() });
      setPage('references');
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    window.addEventListener('paste', paste);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
      window.removeEventListener('paste', paste);
    };
  }, []);
  const consumeIncoming = useCallback(() => setIncoming(null), []);

  useEffect(() => pipeline.subscribe(setState), [pipeline]);

  // Gancho de inspeção só para os testes automatizados (ativado com #teste na URL).
  useEffect(() => {
    if (location.hash.includes('teste')) (window as unknown as { __fts: unknown }).__fts = { pipeline, registry: modelRegistry };
  }, [pipeline]);

  // Salva preferências (somente configurações) e repassa ao pipeline
  useEffect(() => {
    SettingsStore.save(settings);
    pipeline.updateSettings(settings);
  }, [settings, pipeline]);

  // Referências persistidas só existem se o usuário optou por guardá-las
  useEffect(() => {
    if (!settings.privacy.persistReferences) return;
    Vault.getAll<StoredRef>('references')
      .then((list) =>
        setRefsState((cur) => [
          ...cur,
          ...list
            .filter((s) => !cur.some((c) => c.id === s.id))
            .map((s) => ({ ...s, url: URL.createObjectURL(s.blob), status: 'nova' as const, persisted: true, framing: s.framing ?? DEFAULT_FRAMING })),
        ]),
      )
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Encerramento correto: libera a câmera e para gravações ao fechar a aba
  useEffect(() => {
    const onUnload = () => void pipeline.endSession();
    window.addEventListener('pagehide', onUnload);
    return () => window.removeEventListener('pagehide', onUnload);
  }, [pipeline]);

  const update = useCallback((fn: (s: Settings) => Settings) => setSettings((s) => fn(s)), []);
  const setRefs = useCallback((fn: (r: RefItem[]) => RefItem[]) => setRefsState(fn), []);

  const activateRef = useCallback(
    (id: string | null) => {
      setActiveRefId(id);
      const r = id ? refs.find((x) => x.id === id) : null;
      pipeline.setReference(r?.prepared ?? null);
    },
    [refs, pipeline],
  );

  const addMedia = useCallback((m: MediaItem) => setMedia((cur) => [m, ...cur]), []);
  const removeMedia = useCallback((id: string) => {
    setMedia((cur) => {
      const it = cur.find((m) => m.id === id);
      if (it) URL.revokeObjectURL(it.url);
      return cur.filter((m) => m.id !== id);
    });
  }, []);

  const clearSessionData = useCallback(() => {
    setMedia((cur) => {
      cur.forEach((m) => URL.revokeObjectURL(m.url));
      return [];
    });
    setRefsState((cur) => {
      cur.forEach((r) => URL.revokeObjectURL(r.url));
      return [];
    });
    setActiveRefId(null);
    pipeline.setReference(null);
  }, [pipeline]);

  const persistRef = useCallback(async (r: RefItem, persist: boolean) => {
    if (persist) await Vault.put<StoredRef>('references', { id: r.id, name: r.name, blob: r.blob, framing: r.framing, consent: r.consent });
    else await Vault.delete('references', r.id);
    setRefsState((cur) => cur.map((x) => (x.id === r.id ? { ...x, persisted: persist } : x)));
  }, []);

  const value = useMemo<Ctx>(
    () => ({ pipeline, state, settings, update, page, setPage, refs, setRefs, activeRefId, activateRef, media, addMedia, removeMedia, clearSessionData, persistRef, incoming, consumeIncoming }),
    [pipeline, state, settings, update, page, refs, setRefs, activeRefId, activateRef, media, addMedia, removeMedia, clearSessionData, persistRef, incoming, consumeIncoming],
  );
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
