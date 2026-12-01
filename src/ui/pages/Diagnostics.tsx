import { useState } from 'react';
import { applyRecommendation, runDeviceTest, type DeviceReport } from '../../diagnostics/DeviceTest';
import { MODE_INFO } from '../../performance/Governor';
import { useApp } from '../AppContext';
import { Card, Icon, Notice, Pill } from '../components/ui';

const ICON = { ok: '✓', aviso: '!', falha: '×', info: 'i' } as const;

export function Diagnostics() {
  const { pipeline, settings, update, state } = useApp();
  const [running, setRunning] = useState(false);
  const [step, setStep] = useState('');
  const [progress, setProgress] = useState(0);
  const [report, setReport] = useState<DeviceReport | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [applied, setApplied] = useState(false);

  const run = async () => {
    setErr(null);
    setApplied(false);
    setRunning(true);
    setReport(null);
    const wasRunning = state.running;
    if (wasRunning) pipeline.stopTransform(); // evita disputar GPU com o teste
    try {
      const r = await runDeviceTest(pipeline, settings, (s, f) => {
        setStep(s);
        setProgress(f);
      });
      setReport(r);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setRunning(false);
      setProgress(1);
    }
  };

  const groups = report ? [...new Set(report.checks.map((c) => c.group))] : [];
  const mods = state.modules;

  return (
    <div className="fade-in stack">
      <Card>
        <div className="row">
          <div>
            <b style={{ fontSize: 16 }}>Teste completo do dispositivo</b>
            <div className="muted small">Abre a câmera, mede FPS real, qualidade da imagem, GPU, integridade dos modelos e tempo de inferência. Leva ~20 s.</div>
          </div>
          <span className="spacer" />
          <button className="btn primary lg" onClick={run} disabled={running}>
            {running ? <div className="spin" /> : <Icon name="pulse" />} TESTAR MEU DISPOSITIVO
          </button>
        </div>
        {running && (
          <div style={{ marginTop: 14 }}>
            <div className="progress"><div style={{ width: `${progress * 100}%` }} /></div>
            <div className="small muted" style={{ marginTop: 6 }}>{step}…</div>
          </div>
        )}
        {err && <div style={{ marginTop: 12 }}><Notice tone="bad">O teste falhou: {err}</Notice></div>}
      </Card>

      <Card title="Estado dos módulos agora">
        <div className="grid-3">
          {(Object.entries(mods) as [string, (typeof mods)['face']][]).map(([k, m]) => (
            <div key={k} className="row">
              <Pill tone={m.status === 'ativo' ? 'ok' : m.status === 'falhou' ? 'bad' : m.status === 'desligado' ? 'neutral' : 'warn'}>{m.status}</Pill>
              <span>{{ face: 'Rosto', hand: 'Mãos', segmenter: 'Segmentação', renderer: 'Composição GPU' }[k]}</span>
              {m.restarts > 0 && <span className="small faint">({m.restarts} reinícios)</span>}
            </div>
          ))}
        </div>
      </Card>

      {report && (
        <>
          <div className="grid-2" style={{ alignItems: 'start' }}>
            <Card title="Resultado" extra={<small>{(report.durationMs / 1000).toFixed(1)} s</small>}>
              <div className="stack">
                {report.compatible ? <Notice tone="ok">Dispositivo compatível com o estúdio.</Notice> : <Notice tone="bad">Há itens que impedem o funcionamento completo. Veja os problemas abaixo.</Notice>}
                {report.problems.length > 0 && (
                  <div>
                    <b className="small">Problemas identificados</b>
                    <ul className="small muted" style={{ margin: '6px 0 0', paddingLeft: 18 }}>{report.problems.map((p) => <li key={p}>{p}</li>)}</ul>
                  </div>
                )}
                {report.limitations.length > 0 && (
                  <div>
                    <b className="small">Limitações deste dispositivo</b>
                    <ul className="small muted" style={{ margin: '6px 0 0', paddingLeft: 18 }}>{report.limitations.map((p) => <li key={p}>{p}</li>)}</ul>
                  </div>
                )}
              </div>
            </Card>
            <Card title="Configuração sugerida">
              <div className="stack">
                <div className="row">
                  <Pill tone="info">{MODE_INFO[report.recommendation.mode].label}</Pill>
                  <Pill>{report.recommendation.width}×{report.recommendation.height}</Pill>
                  <Pill>{report.recommendation.targetFps} FPS</Pill>
                </div>
                <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>{report.recommendation.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
                <button className="btn primary" disabled={applied} onClick={() => { update((s) => applyRecommendation(s, report.recommendation)); setApplied(true); }}>
                  <Icon name="check" /> {applied ? 'Configuração aplicada' : 'Aplicar configuração sugerida'}
                </button>
              </div>
            </Card>
          </div>
          {groups.map((g) => (
            <Card key={g} title={g}>
              {report.checks.filter((c) => c.group === g).map((c, i) => (
                <div className="check-row" key={i}>
                  <span className={`check-ico ${c.status}`}>{ICON[c.status]}</span>
                  <div>
                    <div>{c.label}</div>
                    {c.detail && <div className="small faint">{c.detail}</div>}
                  </div>
                  <div className="val">{c.value}</div>
                </div>
              ))}
            </Card>
          ))}
        </>
      )}
    </div>
  );
}
