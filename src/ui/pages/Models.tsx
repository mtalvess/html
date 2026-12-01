import { HandLandmarker } from '@mediapipe/tasks-vision';
import { useEffect, useReducer, useRef, useState } from 'react';
import { modelRegistry, SLOT_LABEL } from '../../models/ModelRegistry';
import { formatBytes, type ModelSlot } from '../../models/modelValidation';
import { useApp } from '../AppContext';
import { Card, Icon, Notice, Pill, Toggle } from '../components/ui';

const SLOTS: ModelSlot[] = ['face', 'segmenter', 'hand'];

export function Models() {
  const { pipeline, state } = useApp();
  const [, force] = useReducer((x: number) => x + 1, 0);
  const [initErr, setInitErr] = useState<string | null>(null);
  const [verify, setVerify] = useState<Record<string, string>>({});
  const [slot, setSlot] = useState<ModelSlot>('face');
  const [license, setLicense] = useState('');
  const [persist, setPersist] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad' | 'warn'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    modelRegistry.init().then(force).catch((e) => setInitErr((e as Error).message));
    return modelRegistry.subscribe(force);
  }, []);

  const doVerify = async (s: ModelSlot) => {
    setVerify((v) => ({ ...v, [s]: 'verificando…' }));
    try {
      const r = await modelRegistry.verifyBuiltin(s);
      setVerify((v) => ({ ...v, [s]: r.ok ? `íntegro (SHA-256 confere, ${formatBytes(r.size)})` : `DIVERGENTE: esperado ${r.expected.slice(0, 12)}…, obtido ${r.actual.slice(0, 12)}…` }));
    } catch (e) {
      setVerify((v) => ({ ...v, [s]: `falha: ${(e as Error).message}` }));
    }
  };

  /** Importa e prova o modelo carregando-o de verdade e rodando uma inferência. */
  const doImport = async (file: File) => {
    setMsg(null);
    setBusy(true);
    try {
      const m = await modelRegistry.importModel(slot, file, license, persist);
      if (!m.format.executable) {
        setMsg({ tone: 'bad', text: `${file.name}: ${m.format.detail} Nada foi instalado.` });
        return;
      }
      const probe = document.createElement('canvas');
      probe.width = probe.height = 256;
      probe.getContext('2d')!.fillRect(0, 0, 256, 256);
      try {
        if (slot === 'face') {
          const t = await modelRegistry.createFace('IMAGE', 1);
          t.detect(probe);
          t.close();
        } else if (slot === 'segmenter') {
          const t = await modelRegistry.createSegmenter('IMAGE');
          const labels = t.getLabels();
          t.segment(probe).close?.();
          t.close();
          if (labels.length && labels.length !== 6) throw new Error(`o modelo tem ${labels.length} classes; o compositor exige as 6 classes do selfie multiclass`);
        } else {
          
          const t = await HandLandmarker.createFromOptions(await modelRegistry.getFileset(), { baseOptions: { modelAssetBuffer: m.bytes }, runningMode: 'IMAGE' });
          t.detect(probe);
          t.close();
        }
      } catch (e) {
        await modelRegistry.removeImported(slot);
        setMsg({ tone: 'bad', text: `Modelo rejeitado: não executou no slot "${SLOT_LABEL[slot]}" (${(e as Error).message}). O modelo embutido foi mantido.` });
        return;
      }
      setMsg({
        tone: 'ok',
        text: `${file.name} carregou e executou com sucesso. ${state.running ? 'Clique em "Reiniciar rastreamento" no Estúdio para usá-lo.' : 'Será usado na próxima transformação.'} Licença informada: ${m.declaredLicense}.`,
      });
    } catch (e) {
      setMsg({ tone: 'bad', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const man = modelRegistry.manifest;
  return (
    <div className="fade-in stack">
      {initErr && <Notice tone="bad">{initErr}</Notice>}
      {man && (
        <Notice tone="info">
          Runtime local: <b>{man.runtime.name} {man.runtime.version}</b> ({man.runtime.license}). Modelos e runtime estão dentro do aplicativo e funcionam offline.
          O coletor de estatísticas de uso que acompanha esta versão do runtime é desativado no build e bloqueado pela política de segurança.
        </Notice>
      )}
      <div className="grid-3" style={{ alignItems: 'start' }}>
        {SLOTS.map((s) => {
          const st = modelRegistry.states.get(s);
          const b = modelRegistry.builtin(s);
          const imp = modelRegistry.imported.get(s);
          return (
            <Card key={s} title={SLOT_LABEL[s]} extra={st && <Pill tone={st.status === 'pronto' ? 'ok' : st.status === 'falhou' ? 'bad' : st.status === 'carregando' ? 'info' : 'neutral'}>{st.status}</Pill>}>
              <div className="stack small">
                <div><span className="faint">Em uso: </span>{imp ? `${imp.fileName} (importado)` : b?.name}</div>
                {st?.delegate && <div><span className="faint">Executando em: </span>{st.delegate}{st.loadMs ? ` · carregado em ${st.loadMs.toFixed(0)} ms` : ''}</div>}
                {st?.error && <div style={{ color: 'var(--bad)' }}>{st.error}</div>}
                {imp ? (
                  <>
                    <div><span className="faint">Formato: </span>{imp.format.detail}</div>
                    <div><span className="faint">Tamanho: </span>{formatBytes(imp.size)}</div>
                    <div className="mono" style={{ wordBreak: 'break-all' }}>SHA-256 {imp.sha256}</div>
                    <div><span className="faint">Licença: </span>{imp.declaredLicense} <span className="faint">(informada por você, não verificada)</span></div>
                    <div><span className="faint">Guardado no dispositivo: </span>{imp.persisted ? 'sim' : 'não (só nesta sessão)'}</div>
                    <button className="btn danger" onClick={() => modelRegistry.removeImported(s)}><Icon name="trash" /> Remover e voltar ao embutido</button>
                  </>
                ) : b ? (
                  <>
                    <div><span className="faint">Formato: </span>{b.file.endsWith('.task') ? 'pacote MediaPipe (.task)' : 'TensorFlow Lite (.tflite)'}</div>
                    <div><span className="faint">Tamanho: </span>{formatBytes(b.size)}</div>
                    <div><span className="faint">Licença: </span>{b.license} · <span className="faint">origem oficial MediaPipe</span></div>
                    <div><span className="faint">Requisitos: </span>{b.requirements}</div>
                    <div className="mono" style={{ wordBreak: 'break-all' }}>SHA-256 {b.sha256}</div>
                    <button className="btn" onClick={() => doVerify(s)}><Icon name="check" /> Verificar integridade</button>
                    {verify[s] && <div className={verify[s].startsWith('íntegro') ? '' : 'faint'} style={{ color: verify[s].startsWith('íntegro') ? 'var(--ok)' : undefined }}>{verify[s]}</div>}
                  </>
                ) : null}
              </div>
            </Card>
          );
        })}
      </div>

      <Card title="Importar ou substituir um modelo">
        <div className="stack">
          <p className="small muted" style={{ margin: 0 }}>
            Aceita pacotes MediaPipe <b>.task</b> e modelos <b>.tflite</b> compatíveis com o slot escolhido. O formato é identificado pela assinatura binária, e o
            modelo só é aceito depois de carregar e executar uma inferência de teste. Arquivos <b>.onnx</b> são reconhecidos, mas esta versão não tem executor ONNX.
            Verifique a licença do modelo antes de usá-lo.
          </p>
          <div className="grid-3">
            <label className="field">
              <span className="field-head">Slot</span>
              <select value={slot} onChange={(e) => setSlot(e.target.value as ModelSlot)}>
                {SLOTS.map((s) => <option key={s} value={s}>{SLOT_LABEL[s]}</option>)}
              </select>
            </label>
            <label className="field">
              <span className="field-head">Licença do modelo</span>
              <input type="text" placeholder="ex.: Apache-2.0" value={license} onChange={(e) => setLicense(e.target.value)} />
            </label>
            <div className="field">
              <span className="field-head">&nbsp;</span>
              <Toggle label="Guardar no dispositivo" checked={persist} onChange={setPersist} />
            </div>
          </div>
          <div className="row">
            <button className="btn primary" disabled={busy} onClick={() => fileRef.current?.click()}>
              {busy ? <div className="spin" /> : <Icon name="upload" />} Escolher arquivo de modelo
            </button>
            <button className="btn" disabled={!state.running} onClick={() => pipeline.restartTracking()}><Icon name="refresh" /> Recarregar módulos ativos</button>
          </div>
          <input ref={fileRef} type="file" accept=".task,.tflite,.onnx" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void doImport(f); }} />
          {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
        </div>
      </Card>
    </div>
  );
}
