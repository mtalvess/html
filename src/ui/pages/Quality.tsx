import type { PerfMode, QualitySettings, Settings } from '../../core/settings';
import { DEFAULT_SETTINGS } from '../../core/settings';
import { LEVELS, MODE_INFO } from '../../performance/Governor';
import { useApp } from '../AppContext';
import { Card, Segmented, Slider, Toggle, pct, signed } from '../components/ui';

const RES = [
  { label: '640×480', w: 640, h: 480 },
  { label: '960×540', w: 960, h: 540 },
  { label: '1280×720 (HD)', w: 1280, h: 720 },
  { label: '1920×1080 (Full HD)', w: 1920, h: 1080 },
];

export function Quality() {
  const { settings, update, state } = useApp();
  const q = settings.quality;
  const setQ = (k: keyof QualitySettings) => (v: number) => update((s) => ({ ...s, quality: { ...s.quality, [k]: v } }));
  const setC = <K extends keyof Settings['composition']>(k: K, v: Settings['composition'][K]) => update((s) => ({ ...s, composition: { ...s.composition, [k]: v } }));
  const cam = state.camera;

  return (
    <div className="fade-in grid-2" style={{ alignItems: 'start' }}>
      <div className="stack">
        <Card title="Imagem" extra={<button className="btn ghost" onClick={() => update((s) => ({ ...s, quality: { ...DEFAULT_SETTINGS.quality } }))}>Restaurar</button>}>
          <div className="stack">
            <Slider label="Exposição" value={q.exposure} min={-1} max={1} format={signed} onChange={setQ('exposure')} />
            <Slider label="Brilho" value={q.brightness} min={-1} max={1} format={signed} onChange={setQ('brightness')} />
            <Slider label="Contraste" value={q.contrast} min={-1} max={1} format={signed} onChange={setQ('contrast')} />
            <Slider label="Temperatura de cor" value={q.temperature} min={-1} max={1} format={(v) => (v < -0.02 ? `fria ${signed(v)}` : v > 0.02 ? `quente ${signed(v)}` : 'neutra')} onChange={setQ('temperature')} />
            <Slider label="Saturação" value={q.saturation} min={-1} max={1} format={signed} onChange={setQ('saturation')} />
            <Slider label="Nitidez" value={q.sharpen} min={0} max={1} format={pct} onChange={setQ('sharpen')} />
            <Slider label="Redução de ruído" value={q.denoise} min={0} max={1} format={pct} onChange={setQ('denoise')} />
          </div>
        </Card>
        <Card title="Integração da transformação">
          <div className="stack">
            <Slider label="Adaptação de tom à pele/cena" value={q.colorMatch} min={0} max={1} format={pct} onChange={setQ('colorMatch')} />
            <Slider label="Adaptação à iluminação ambiente" value={q.lightMatch} min={0} max={1} format={pct} onChange={setQ('lightMatch')} />
            <Slider label="Integração de sombras" value={q.shadows} min={0} max={1} format={pct} onChange={setQ('shadows')} />
            <Slider label="Suavidade das bordas" value={q.edgeSoftness} min={0} max={1} format={pct} onChange={setQ('edgeSoftness')} />
            <Slider label="Estabilidade temporal (anti-tremor)" value={q.smoothing} min={0} max={1} format={pct} onChange={setQ('smoothing')} />
            <Toggle label="Manter olhos ao vivo" hint="Modo referência: olhar e piscadas reais aparecem através da transformação" checked={settings.transform.keepLiveEyes} onChange={(v) => update((s) => ({ ...s, transform: { ...s.transform, keepLiveEyes: v } }))} />
            <Toggle label="Manter interior da boca ao vivo" hint="Dentes e língua reais ao falar" checked={settings.transform.keepLiveMouth} onChange={(v) => update((s) => ({ ...s, transform: { ...s.transform, keepLiveMouth: v } }))} />
          </div>
        </Card>
        <Card title="Preservação de cena">
          <div className="stack">
            <Toggle label="Preservar mãos e dedos" hint="Segmentação de pele + landmarks das mãos" checked={settings.composition.preserveHands} onChange={(v) => setC('preserveHands', v)} />
            <Toggle label="Preservar objetos na frente do rosto" hint="Celular, copo, microfone…" checked={settings.composition.preserveObjects} onChange={(v) => setC('preserveObjects', v)} />
            <Toggle label="Preservar óculos e acessórios" checked={settings.composition.preserveAccessories} onChange={(v) => setC('preserveAccessories', v)} />
            <Slider label="Sensibilidade da preservação" value={settings.composition.occlusionSensitivity} min={0} max={1} format={pct} onChange={(v) => setC('occlusionSensitivity', v)} />
            <span className="small faint">Fundo, roupas e cenário nunca são alterados: só a região do rosto recebe a transformação.</span>
          </div>
        </Card>
      </div>

      <div className="stack">
        <Card title="Desempenho" extra={<small>parâmetros atuais: escala {pct(state.params.renderScale)} · seg. 1/{state.params.segInterval} · mãos 1/{state.params.handInterval}</small>}>
          <div className="stack">
            <Segmented<PerfMode>
              value={settings.performance.mode}
              onChange={(m) => update((s) => ({ ...s, performance: { ...s.performance, mode: m } }))}
              options={(Object.keys(MODE_INFO) as PerfMode[]).map((m) => ({ value: m, label: MODE_INFO[m].label }))}
            />
            <span className="small muted">{MODE_INFO[settings.performance.mode].description}</span>
            <Slider label="Meta de FPS" value={settings.performance.targetFps} min={12} max={60} step={1} format={(v) => `${v} FPS`} onChange={(v) => update((s) => ({ ...s, performance: { ...s.performance, targetFps: v } }))} />
            <table className="table">
              <thead><tr><th>Nível</th><th>Escala</th><th>Segmentação</th><th>Mãos</th><th>Pós</th></tr></thead>
              <tbody>
                {LEVELS.map((l) => (
                  <tr key={l.level} style={{ color: l.level === state.params.level ? 'var(--text)' : 'var(--faint)', fontWeight: l.level === state.params.level ? 600 : 400 }}>
                    <td>{l.level}{l.level === state.params.level ? ' ●' : ''}</td><td>{pct(l.renderScale)}</td><td>1 a cada {l.segInterval}</td><td>1 a cada {l.handInterval}</td><td>{l.postFx}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="Câmera" extra={<small>{cam.activeLabel ?? 'nenhuma ativa'}</small>}>
          <div className="stack">
            <label className="field">
              <span className="field-head">Dispositivo</span>
              <select value={settings.camera.deviceId ?? ''} onChange={(e) => update((s) => ({ ...s, camera: { ...s.camera, deviceId: e.target.value || undefined } }))}>
                <option value="">Automático ({settings.camera.facingMode === 'user' ? 'frontal' : 'traseira'})</option>
                {cam.devices.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label}</option>)}
              </select>
            </label>
            <Segmented
              value={settings.camera.facingMode}
              onChange={(v) => update((s) => ({ ...s, camera: { ...s.camera, facingMode: v, deviceId: undefined } }))}
              options={[{ value: 'user', label: 'Frontal' }, { value: 'environment', label: 'Traseira' }]}
            />
            <label className="field">
              <span className="field-head">Resolução pedida <b>{cam.width ? `entregue: ${cam.width}×${cam.height}` : ''}</b></span>
              <select value={`${settings.camera.width}x${settings.camera.height}`} onChange={(e) => {
                const r = RES.find((x) => `${x.w}x${x.h}` === e.target.value)!;
                update((s) => ({ ...s, camera: { ...s.camera, width: r.w, height: r.h } }));
              }}>
                {RES.map((r) => <option key={r.label} value={`${r.w}x${r.h}`}>{r.label}</option>)}
              </select>
            </label>
            <label className="field">
              <span className="field-head">FPS pedido <b>{cam.frameRate ? `entregue: ${cam.frameRate.toFixed(0)}` : ''}</b></span>
              <select value={settings.camera.fps} onChange={(e) => update((s) => ({ ...s, camera: { ...s.camera, fps: Number(e.target.value) } }))}>
                {[15, 24, 30, 60].map((f) => <option key={f} value={f}>{f} FPS</option>)}
              </select>
            </label>
            <Toggle label="Espelhar câmera frontal" checked={settings.camera.mirror} onChange={(v) => update((s) => ({ ...s, camera: { ...s.camera, mirror: v } }))} />
          </div>
        </Card>
        <Card title="Exportação">
          <div className="stack">
            <Segmented
              value={settings.export.imageFormat}
              onChange={(v) => update((s) => ({ ...s, export: { ...s.export, imageFormat: v } }))}
              options={[{ value: 'image/png', label: 'PNG' }, { value: 'image/jpeg', label: 'JPG' }, { value: 'image/webp', label: 'WEBP' }]}
            />
            <Slider label="Qualidade da imagem (JPG/WEBP)" value={settings.export.imageQuality} min={0.5} max={1} format={pct} disabled={settings.export.imageFormat === 'image/png'} onChange={(v) => update((s) => ({ ...s, export: { ...s.export, imageQuality: v } }))} />
            <Slider label="Taxa de bits do vídeo" value={settings.export.videoBitrateMbps} min={1} max={16} step={0.5} format={(v) => `${v} Mbps`} onChange={(v) => update((s) => ({ ...s, export: { ...s.export, videoBitrateMbps: v } }))} />
          </div>
        </Card>
      </div>
    </div>
  );
}
