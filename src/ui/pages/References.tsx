import { useEffect, useRef, useState } from 'react';
import { analyzeReference, CONSENT_LABEL, DEFAULT_FRAMING, renderFramed, type ConsentKind, type Framing } from '../../reference/ReferenceAnalyzer';
import { useApp, type RefItem } from '../AppContext';
import { Card, Icon, Notice, Pill, Slider } from '../components/ui';

const ACCEPT = 'image/jpeg,image/png,image/webp,image/bmp';
const MAX_BYTES = 25 * 1024 * 1024;

export function References() {
  const { refs, setRefs, activeRefId, activateRef, settings, update, persistRef, setPage } = useApp();
  const [selId, setSelId] = useState<string | null>(activeRefId ?? refs[0]?.id ?? null);
  const [drag, setDrag] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const bitmaps = useRef(new Map<string, ImageBitmap>());
  const previewRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<HTMLInputElement>(null);
  const sel = refs.find((r) => r.id === selId) ?? null;

  const patch = (id: string, p: Partial<RefItem>) => setRefs((cur) => cur.map((r) => (r.id === id ? { ...r, ...p } : r)));

  const validate = (f: File): string | null => {
    if (!ACCEPT.split(',').includes(f.type)) return `Formato não suportado (${f.type || 'desconhecido'}). Use JPG, PNG, WEBP ou BMP.`;
    if (f.size > MAX_BYTES) return 'Arquivo maior que 25 MB.';
    return null;
  };

  const importFiles = (files: FileList | null) => {
    setErr(null);
    if (!files?.length) return;
    const added: RefItem[] = [];
    for (const f of Array.from(files)) {
      const problem = validate(f);
      if (problem) {
        setErr(`${f.name}: ${problem}`);
        continue;
      }
      added.push({ id: crypto.randomUUID(), name: f.name, blob: f, url: URL.createObjectURL(f), framing: { ...DEFAULT_FRAMING }, consent: null, status: 'nova', persisted: false });
    }
    if (added.length) {
      setRefs((cur) => [...cur, ...added]);
      setSelId(added[0].id);
    }
  };

  const replaceFile = (files: FileList | null) => {
    const f = files?.[0];
    if (!f || !sel) return;
    const problem = validate(f);
    if (problem) return setErr(problem);
    URL.revokeObjectURL(sel.url);
    bitmaps.current.delete(sel.id);
    patch(sel.id, { name: f.name, blob: f, url: URL.createObjectURL(f), framing: { ...DEFAULT_FRAMING }, status: 'nova', report: undefined, prepared: undefined });
    if (activeRefId === sel.id) activateRef(null);
  };

  const remove = async (r: RefItem) => {
    if (r.persisted) await persistRef(r, false);
    URL.revokeObjectURL(r.url);
    bitmaps.current.delete(r.id);
    setRefs((cur) => cur.filter((x) => x.id !== r.id));
    if (activeRefId === r.id) activateRef(null);
    if (selId === r.id) setSelId(null);
  };

  const getBitmap = async (r: RefItem) => {
    let bmp = bitmaps.current.get(r.id);
    if (!bmp) {
      bmp = await createImageBitmap(r.blob);
      bitmaps.current.set(r.id, bmp);
    }
    return bmp;
  };

  // Prévia do enquadramento em tempo real
  useEffect(() => {
    let cancelled = false;
    if (!sel || !previewRef.current) return;
    getBitmap(sel)
      .then((bmp) => {
        if (cancelled || !previewRef.current) return;
        const c = renderFramed(bmp, sel.framing, 900);
        previewRef.current.replaceChildren(c);
      })
      .catch(() => setErr('Não foi possível decodificar esta imagem.'));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel?.id, sel?.url, sel?.framing]);

  const setFraming = (f: Partial<Framing>) => {
    if (!sel) return;
    patch(sel.id, { framing: { ...sel.framing, ...f }, status: sel.status === 'analisando' ? sel.status : 'nova', prepared: undefined });
    if (activeRefId === sel.id) activateRef(null);
  };

  const analyze = async () => {
    if (!sel) return;
    setErr(null);
    patch(sel.id, { status: 'analisando', error: undefined });
    try {
      const bmp = await getBitmap(sel);
      const canvas = renderFramed(bmp, sel.framing);
      const result = await analyzeReference(canvas);
      if ('mesh' in result) patch(sel.id, { status: 'pronta', report: result.report, prepared: result });
      else patch(sel.id, { status: 'incompatível', report: result.report, prepared: undefined });
    } catch (e) {
      patch(sel.id, { status: 'erro', error: (e as Error).message });
    }
  };

  const confirm = () => {
    if (!sel?.prepared || !sel.consent) return;
    activateRef(sel.id);
    update((s) => ({ ...s, transform: { ...s.transform, mode: 'reference' } }));
    setPage('studio');
  };

  return (
    <div className="fade-in">
      <div className="grid-2" style={{ alignItems: 'start' }}>
        <div className="stack">
          <Card title="Importar imagem de referência">
            <div
              className={`dropzone ${drag ? 'drag' : ''}`}
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                importFiles(e.dataTransfer.files);
              }}
              role="button"
              tabIndex={0}
            >
              <Icon name="upload" size={26} />
              <p style={{ margin: '8px 0 2px', fontWeight: 600 }}>Arraste uma foto ou clique para escolher</p>
              <p className="small" style={{ margin: 0 }}>JPG, PNG, WEBP ou BMP até 25 MB · a imagem fica só na memória</p>
            </div>
            <input ref={fileRef} type="file" accept={ACCEPT} multiple hidden onChange={(e) => importFiles(e.target.files)} />
            <input ref={replaceRef} type="file" accept={ACCEPT} hidden onChange={(e) => replaceFile(e.target.files)} />
            {err && <div style={{ marginTop: 12 }}><Notice tone="bad">{err}</Notice></div>}
          </Card>

          <Card title="Referências desta sessão" extra={<small>{refs.length}</small>}>
            {refs.length === 0 ? (
              <p className="small muted" style={{ margin: 0 }}>Nenhuma imagem importada.</p>
            ) : (
              <div className="ref-list">
                {refs.map((r) => (
                  <div key={r.id} className={`ref-item ${selId === r.id ? 'on' : ''}`} onClick={() => setSelId(r.id)}>
                    <img src={r.url} alt={r.name} />
                    {activeRefId === r.id && <span className="tag ok">EM USO</span>}
                    {r.persisted && activeRefId !== r.id && <span className="tag">SALVA</span>}
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Notice tone="info">
            Use apenas fotos suas, de personagens, ou de pessoas que <b>autorizaram expressamente</b> o uso da imagem. Tudo que sair do modo transformado leva a marca “CONTEÚDO SINTÉTICO”.
            Este aplicativo não deve ser usado para enganar verificações de identidade.
          </Notice>
        </div>

        <div className="stack">
          {!sel ? (
            <Card>
              <p className="muted" style={{ margin: 0 }}>Selecione ou importe uma imagem para visualizar, enquadrar e analisar.</p>
            </Card>
          ) : (
            <>
              <Card
                title={sel.name}
                extra={
                  <Pill tone={sel.status === 'pronta' ? 'ok' : sel.status === 'incompatível' || sel.status === 'erro' ? 'bad' : sel.status === 'analisando' ? 'info' : 'neutral'}>
                    {sel.status}
                  </Pill>
                }
              >
                <div className="ref-preview" ref={previewRef} />
                <div className="grid-2" style={{ marginTop: 14 }}>
                  <Slider label="Zoom" value={sel.framing.zoom} min={1} max={3} format={(v) => `${v.toFixed(2)}×`} onChange={(v) => setFraming({ zoom: v })} />
                  <Slider label="Rotação" value={sel.framing.rotation} min={-30} max={30} step={0.5} format={(v) => `${v.toFixed(1)}°`} onChange={(v) => setFraming({ rotation: v })} />
                  <Slider label="Horizontal" value={sel.framing.offsetX} min={-1} max={1} disabled={sel.framing.zoom <= 1} format={(v) => v.toFixed(2)} onChange={(v) => setFraming({ offsetX: v })} />
                  <Slider label="Vertical" value={sel.framing.offsetY} min={-1} max={1} disabled={sel.framing.zoom <= 1} format={(v) => v.toFixed(2)} onChange={(v) => setFraming({ offsetY: v })} />
                </div>
                <div className="row" style={{ marginTop: 14 }}>
                  <button className="btn primary" disabled={sel.status === 'analisando'} onClick={analyze}>
                    {sel.status === 'analisando' ? <div className="spin" /> : <Icon name="sparkles" />} Analisar imagem
                  </button>
                  <button className="btn" onClick={() => setFraming({ ...DEFAULT_FRAMING })}>Restaurar enquadramento</button>
                  <span className="spacer" />
                  <button className="btn" onClick={() => replaceRef.current?.click()} title="Substituir arquivo"><Icon name="refresh" /> Substituir</button>
                  <button className="btn danger" onClick={() => remove(sel)} title="Remover"><Icon name="trash" /> Remover</button>
                </div>
                {sel.error && <div style={{ marginTop: 12 }}><Notice tone="bad">Falha na análise: {sel.error}</Notice></div>}
              </Card>

              {sel.report && (
                <Card title="Relatório da imagem" extra={<small>{sel.report.analyzeMs.toFixed(0)} ms</small>}>
                  <table className="table">
                    <tbody>
                      {sel.report.items.map((it) => (
                        <tr key={it.label}>
                          <td>{it.label}</td>
                          <td style={{ textAlign: 'right' }}>
                            <Pill tone={it.verdict === 'bom' ? 'ok' : it.verdict === 'aceitável' ? 'warn' : 'bad'}>{it.value}</Pill>
                            {it.hint && it.verdict !== 'bom' && <div className="small faint" style={{ marginTop: 4 }}>{it.hint}</div>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div style={{ marginTop: 12 }}>
                    {sel.report.compatible ? (
                      <Notice tone="ok">Compatível com a transformação por referência.</Notice>
                    ) : (
                      <Notice tone="bad">Não compatível: {sel.report.problems.join(' · ') || 'é preciso um rosto nítido, de frente e sem obstruções.'}</Notice>
                    )}
                  </div>
                </Card>
              )}

              {sel.status === 'pronta' && (
                <Card title="Autorização de uso">
                  <div className="stack">
                    {(Object.keys(CONSENT_LABEL) as ConsentKind[]).map((k) => (
                      <label key={k} className="row" style={{ cursor: 'pointer' }}>
                        <input type="radio" name={`consent-${sel.id}`} checked={sel.consent === k} onChange={() => patch(sel.id, { consent: k })} />
                        <span>{CONSENT_LABEL[k]}</span>
                      </label>
                    ))}
                    {settings.privacy.persistReferences ? (
                      <label className="row small muted" style={{ cursor: 'pointer' }}>
                        <input type="checkbox" checked={sel.persisted} onChange={(e) => void persistRef(sel, e.target.checked)} />
                        Manter esta imagem neste dispositivo (fica no navegador, nunca é enviada)
                      </label>
                    ) : (
                      <span className="small faint">A imagem será descartada ao fechar o app. Para guardá-la, ative a opção na aba Privacidade.</span>
                    )}
                    <button className="btn primary lg" disabled={!sel.consent} onClick={confirm}>
                      <Icon name="check" /> Confirmar referência e ir ao Estúdio
                    </button>
                  </div>
                </Card>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
