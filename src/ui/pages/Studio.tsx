import { useEffect, useRef, useState } from 'react';
import type { PerfMode, TransformMode, ViewMode } from '../../core/settings';
import { downloadItem, pickVideoMime, type MediaItem } from '../../export/media';
import { MODE_INFO } from '../../performance/Governor';
import { EFFECT_IDS } from '../../render/Renderer';
import { AVATARS } from '../../transform/avatars';
import { useApp } from '../AppContext';
import { Card, Icon, Notice, Pill, Segmented, Slider, pct } from '../components/ui';

const EFFECT_INFO: Record<string, { name: string; description: string }> = {
  neon: { name: 'Malha neon', description: 'Rosto escurecido com a malha 3D luminosa.' },
  cartoon: { name: 'Cartoon', description: 'Cores posterizadas e contornos desenhados.' },
  holograma: { name: 'Holograma', description: 'Projeção ciano com linhas de varredura.' },
  pixel: { name: 'Mosaico', description: 'Pixeliza só o rosto (útil para anonimizar).' },
};

const TRACK_TONE = { rastreando: 'ok', perdido: 'warn', procurando: 'warn', parado: 'neutral' } as const;

function fmtTime(ms: number) {
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function Studio() {
  const { pipeline, state, settings, update, setPage, refs, activeRefId, media, addMedia, removeMedia } = useApp();
  const stageRef = useRef<HTMLDivElement>(null);
  const holderRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<ViewMode>(pipeline.viewMode);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<MediaItem | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const cam = state.camera;
  const camActive = cam.status === 'active' || cam.status === 'paused';
  const activeRef = refs.find((r) => r.id === activeRefId);
  const t = settings.transform;

  useEffect(() => {
    const h = holderRef.current;
    if (h && pipeline.output.parentElement !== h) h.appendChild(pipeline.output);
  }, [pipeline]);

  useEffect(() => {
    pipeline.viewMode = view;
  }, [view, pipeline]);

  const run = async (fn: () => Promise<unknown> | unknown) => {
    setErr(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const switchCamera = () => {
    const devs = cam.devices;
    if (devs.length > 1) {
      const i = devs.findIndex((d) => d.deviceId === cam.activeDeviceId);
      const next = devs[(i + 1) % devs.length];
      update((s) => ({ ...s, camera: { ...s.camera, deviceId: next.deviceId } }));
    } else {
      update((s) => ({ ...s, camera: { ...s.camera, deviceId: undefined, facingMode: s.camera.facingMode === 'user' ? 'environment' : 'user' } }));
    }
  };

  const fullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void stageRef.current?.requestFullscreen?.().catch(() => setErr('Tela cheia não permitida neste navegador.'));
  };

  const capture = () => run(async () => addMedia(await pipeline.capture()));
  const toggleRecord = () =>
    run(async () => {
      if (state.recording) {
        const item = await pipeline.stopRecording();
        if (item) {
          addMedia(item);
          setPreview(item);
        }
      } else pipeline.startRecording();
    });

  const setMode = (mode: TransformMode) => update((s) => ({ ...s, transform: { ...s.transform, mode } }));
  const referenceBlocked = t.mode === 'reference' && !state.referenceReady;
  const canRecord = !!pickVideoMime();
  const perf = state.perf;

  return (
    <div className="studio fade-in">
      <div>
        <div className="stage-wrap" ref={stageRef}>
        <div className="stage" style={camActive && cam.width && cam.height ? { aspectRatio: `${cam.width} / ${cam.height}` } : undefined}>
          <div ref={holderRef} className="stage-holder" style={{ display: camActive ? 'block' : 'none' }} />
          {!camActive && (
            <div className="stage-empty">
              <div>
                <div className="big-icon">{cam.status === 'requesting' || cam.status === 'recovering' ? <div className="spin" /> : <Icon name="camera" />}</div>
                <h3>{cam.status === 'error' ? 'Câmera indisponível' : cam.status === 'requesting' ? 'Aguardando permissão da câmera…' : cam.status === 'recovering' ? 'Reconectando a câmera…' : 'Câmera desligada'}</h3>
                <p>{cam.error ?? 'A imagem é processada somente neste dispositivo. Nada é enviado para a internet.'}</p>
                <button className="btn primary lg" disabled={busy || cam.status === 'requesting'} onClick={() => run(() => pipeline.startCamera())}>
                  <Icon name="camera" /> {cam.status === 'error' ? 'Tentar novamente' : 'Ligar câmera'}
                </button>
              </div>
            </div>
          )}
          {camActive && (
            <>
              <div className="hud">
                <Pill tone={cam.status === 'paused' ? 'warn' : 'ok'} live={cam.status === 'active'}>
                  {cam.status === 'paused' ? 'Pausado' : 'Câmera ativa'}
                </Pill>
                {state.running && <Pill tone={TRACK_TONE[state.tracking.status]}>Rastreamento: {state.tracking.status}</Pill>}
                {state.running && state.hands > 0 && <Pill tone="info">{state.hands} mão(s) preservada(s)</Pill>}
                <div className="hud-right">
                  <Pill tone={perf.fps >= 24 ? 'ok' : perf.fps >= 14 ? 'warn' : 'bad'}>{perf.fps.toFixed(0)} FPS</Pill>
                  {state.recording && <Pill className="rec-badge" live>REC {fmtTime(state.recordMs)}</Pill>}
                </div>
              </div>
            </>
          )}
        </div>
        {camActive && (
              <div className="toolbar" role="toolbar" aria-label="Controles do estúdio">
                {state.running ? (
                  <button className="btn" onClick={() => pipeline.stopTransform()} title="Parar transformação">
                    <Icon name="stop" /> Parar
                  </button>
                ) : referenceBlocked ? (
                  <button className="btn primary" onClick={() => setPage('references')} title="O modo Referência precisa de uma imagem confirmada">
                    <Icon name="image" /> Escolher referência
                  </button>
                ) : (
                  <button className="btn primary" disabled={busy} onClick={() => run(() => pipeline.startTransform())} title="Iniciar transformação">
                    {busy ? <div className="spin" /> : <Icon name="play" />} {busy ? 'Carregando IA…' : 'Iniciar'}
                  </button>
                )}
                <button className="btn icon" onClick={() => (state.paused ? run(() => pipeline.resume()) : pipeline.pause())} title={state.paused ? 'Retomar' : 'Pausar'} aria-label={state.paused ? 'Retomar' : 'Pausar'}>
                  <Icon name={state.paused ? 'play' : 'pause'} />
                </button>
                <span className="sep" />
                <button className={`btn icon ${view === 'original' ? 'active' : ''}`} onClick={() => setView(view === 'original' ? 'transformed' : 'original')} title="Ver original / transformado" aria-label="Alternar original e transformado">
                  <Icon name="eye" />
                </button>
                <button className={`btn icon ${view === 'split' ? 'active' : ''}`} onClick={() => setView(view === 'split' ? 'transformed' : 'split')} title="Comparação lado a lado" aria-label="Comparar lado a lado">
                  <Icon name="split" />
                </button>
                <button className="btn icon" onClick={switchCamera} title="Trocar câmera" aria-label="Trocar câmera">
                  <Icon name="switch" />
                </button>
                <button className="btn icon" onClick={fullscreen} title="Tela cheia" aria-label="Tela cheia">
                  <Icon name="full" />
                </button>
                <span className="sep" />
                <button className="btn icon" onClick={capture} title="Capturar imagem" aria-label="Capturar imagem">
                  <Icon name="camera" />
                </button>
                <button className={`btn ${state.recording ? 'rec-on' : ''}`} disabled={!canRecord} onClick={toggleRecord} title={canRecord ? 'Gravar vídeo' : 'Gravação não suportada neste navegador'}>
                  <Icon name={state.recording ? 'stop' : 'rec'} /> {state.recording ? 'Parar' : 'Gravar'}
                </button>
              </div>
        )}
        </div>

        {err && <div style={{ marginTop: 12 }}><Notice tone="bad">{err}</Notice></div>}
        {state.running && !state.fallbackOriginal && state.modules.face.status === 'ativo' && state.tracking.status === 'procurando' && (
          <div style={{ marginTop: 12 }}>
            <Notice tone="info">Transformação ligada, procurando seu rosto… Fique de frente para a câmera e com luz no rosto. A transformação aparece assim que o rosto for encontrado.</Notice>
          </div>
        )}
        {state.running && (state.modules.face.status === 'falhou' || state.modules.face.status === 'carregando' || state.modules.face.status === 'recuperando') && (
          <div style={{ marginTop: 12 }}>
            <Notice tone={state.modules.face.status === 'falhou' ? 'bad' : 'info'}>
              Rastreamento facial: {state.modules.face.status}{state.modules.face.error ? ` — ${state.modules.face.error}` : ''}
            </Notice>
          </div>
        )}
        {state.fallbackOriginal && state.running && (
          <div style={{ marginTop: 12 }}>
            <Notice tone="warn">O rastreamento facial não está disponível, então o vídeo original está sendo exibido. Use “Reiniciar rastreamento” ou veja a aba Diagnóstico.</Notice>
          </div>
        )}
        {state.modules.renderer.status !== 'ativo' && (
          <div style={{ marginTop: 12 }}>
            <Notice tone="warn">Composição por GPU: {state.modules.renderer.error ?? state.modules.renderer.status}. Mostrando o vídeo original.</Notice>
          </div>
        )}

        <div className="metrics">
          <div className="metric"><div className="k">Quadros/s</div><div className="v">{perf.fps.toFixed(1)}<small>câm. {perf.captureFps.toFixed(0)}</small></div></div>
          <div className="metric"><div className="k">Latência</div><div className="v">{perf.latencyMs === null ? '—' : perf.latencyMs.toFixed(0)}<small>ms · {perf.latencySource}</small></div></div>
          <div className="metric"><div className="k">Processamento</div><div className="v">{perf.procMs.toFixed(1)}<small>ms · p95 {perf.p95Ms.toFixed(0)}</small></div></div>
          <div className="metric"><div className="k">Resolução</div><div className="v">{cam.width ? `${cam.width}×${cam.height}` : '—'}<small>{pct(state.params.renderScale)}</small></div></div>
        </div>

        <div className="grid-2" style={{ marginTop: 14 }}>
          <Card title="Rastreamento ao vivo" extra={<small>{state.running ? `presença ${pct(state.tracking.presence)}` : 'parado'}</small>}>
            <div className="bars">
              {[
                ['Giro', (state.tracking.pose.yaw + 60) / 120, `${state.tracking.pose.yaw.toFixed(0)}°`],
                ['Inclinação', (state.tracking.pose.pitch + 60) / 120, `${state.tracking.pose.pitch.toFixed(0)}°`],
                ['Rotação', (state.tracking.pose.roll + 60) / 120, `${state.tracking.pose.roll.toFixed(0)}°`],
                ['Piscar (D)', state.tracking.blinkA, pct(state.tracking.blinkA)],
                ['Piscar (E)', state.tracking.blinkB, pct(state.tracking.blinkB)],
                ['Boca', state.tracking.jaw, pct(state.tracking.jaw)],
                ['Sorriso', state.tracking.smile, pct(state.tracking.smile)],
                ['Sobrancelha', state.tracking.brow, pct(state.tracking.brow)],
                ['Oclusão', state.occlusion, pct(state.occlusion)],
              ].map(([k, v, s]) => (
                <div className="bar" key={k as string}>
                  <span>{k}</span>
                  <div className="bar-track"><div className="bar-fill" style={{ width: `${Math.max(0, Math.min(1, v as number)) * 100}%` }} /></div>
                  <span style={{ textAlign: 'right' }}>{s}</span>
                </div>
              ))}
            </div>
          </Card>
          <Card title="Tempo por etapa" extra={<small>{perf.bottleneck ? `gargalo: ${perf.bottleneck}` : ''}</small>}>
            <div className="bars">
              {([
                ['Rosto', perf.stages.face],
                ['Segmentação', perf.stages.seg],
                ['Mãos', perf.stages.hands],
                ['Máscara', perf.stages.mask],
                ['Camada', perf.stages.layer],
                ['GPU', perf.stages.render],
              ] as [string, number][]).map(([k, v]) => (
                <div className="bar" key={k}>
                  <span>{k}</span>
                  <div className="bar-track"><div className="bar-fill" style={{ width: `${Math.min(100, (v / 33) * 100)}%` }} /></div>
                  <span style={{ textAlign: 'right' }}>{v.toFixed(1)}</span>
                </div>
              ))}
            </div>
            <p className="small faint" style={{ marginBottom: 0 }}>
              Carga do pipeline na thread principal: {pct(perf.load)} · quadros perdidos: {perf.droppedFrames}
              {perf.memoryMB !== null && ` · memória JS ${perf.memoryMB.toFixed(0)} MB`}
            </p>
          </Card>
        </div>

        <Card title="Capturas e gravações desta sessão" extra={<small>ficam só na memória até você baixar</small>} className="gallery-card">
          {media.length === 0 ? (
            <p className="muted small" style={{ margin: 0 }}>Nada capturado. Nada é salvo automaticamente.</p>
          ) : (
            <div className="gallery">
              {media.map((m) => (
                <div className="thumb" key={m.id}>
                  {m.kind === 'imagem' ? <img src={m.url} alt="Captura" onClick={() => setPreview(m)} /> : <video src={m.url} muted onClick={() => setPreview(m)} />}
                  <span className="tag">{m.synthetic ? 'SINTÉTICO' : 'ORIGINAL'} · {m.kind}</span>
                  <div className="thumb-bar">
                    <button className="btn" onClick={() => downloadItem(m)} title="Exportar"><Icon name="download" /></button>
                    <button className="btn" onClick={() => setPreview(m)} title="Ver"><Icon name="eye" /></button>
                    <button className="btn danger" onClick={() => removeMedia(m.id)} title="Excluir"><Icon name="trash" /></button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="stack">
        <Card title="Transformação">
          <div className="stack">
            <Segmented<TransformMode>
              value={t.mode}
              onChange={setMode}
              label="Tipo de transformação"
              options={[
                { value: 'avatar', label: 'Avatar' },
                { value: 'effect', label: 'Efeito' },
                { value: 'reference', label: 'Referência' },
              ]}
            />
            {t.mode === 'avatar' && (
              <div className="choices">
                {AVATARS.map((a) => (
                  <button key={a.id} className={`choice ${t.avatarId === a.id ? 'on' : ''}`} onClick={() => update((s) => ({ ...s, transform: { ...s.transform, avatarId: a.id } }))}>
                    <b>{a.name}</b>
                    <span>{a.description}</span>
                  </button>
                ))}
              </div>
            )}
            {t.mode === 'effect' && (
              <div className="choices">
                {EFFECT_IDS.map((id) => (
                  <button key={id} className={`choice ${t.effectId === id ? 'on' : ''}`} onClick={() => update((s) => ({ ...s, transform: { ...s.transform, effectId: id } }))}>
                    <b>{EFFECT_INFO[id].name}</b>
                    <span>{EFFECT_INFO[id].description}</span>
                  </button>
                ))}
              </div>
            )}
            {t.mode === 'reference' && (
              <div className="stack">
                {activeRef?.prepared ? (
                  <div className="row">
                    <img src={activeRef.url} alt="" style={{ width: 54, height: 54, objectFit: 'cover', borderRadius: 10 }} />
                    <div>
                      <b>{activeRef.name}</b>
                      <div className="small muted">Referência confirmada</div>
                    </div>
                  </div>
                ) : (
                  <Notice tone="info">Escolha e confirme uma imagem de referência (com autorização da pessoa retratada).</Notice>
                )}
                <button className="btn" onClick={() => setPage('references')}>
                  <Icon name="image" /> {activeRef ? 'Alterar referência' : 'Escolher referência'}
                </button>
              </div>
            )}
            <Slider label="Intensidade" value={t.intensity} min={0} max={1} format={pct} onChange={(v) => update((s) => ({ ...s, transform: { ...s.transform, intensity: v } }))} />
            <Slider label="Estabilidade (anti-tremor)" value={settings.quality.smoothing} min={0} max={1} format={pct} onChange={(v) => update((s) => ({ ...s, quality: { ...s.quality, smoothing: v } }))} />
            <Slider label="Adaptação à luz da cena" value={settings.quality.lightMatch} min={0} max={1} format={pct} onChange={(v) => update((s) => ({ ...s, quality: { ...s.quality, lightMatch: v } }))} />
          </div>
        </Card>

        <Card title="Desempenho" extra={<small>nível {state.params.level}</small>}>
          <div className="stack">
            <select value={settings.performance.mode} onChange={(e) => update((s) => ({ ...s, performance: { ...s.performance, mode: e.target.value as PerfMode } }))} aria-label="Modo de desempenho">
              {(Object.keys(MODE_INFO) as PerfMode[]).map((m) => (
                <option key={m} value={m}>{MODE_INFO[m].label}</option>
              ))}
            </select>
            <span className="small muted">{MODE_INFO[settings.performance.mode].description}</span>
          </div>
        </Card>

        <Card title="Enquadramento">
          <div className="stack">
            <Slider label={cam.capabilities?.zoom ? 'Zoom (óptico da câmera)' : 'Zoom de visualização'} value={settings.camera.zoom} min={1} max={3} format={(v) => `${v.toFixed(2)}×`} onChange={(v) => update((s) => ({ ...s, camera: { ...s.camera, zoom: v } }))} />
            <Slider label="Posição horizontal" value={settings.camera.panX} min={-1} max={1} disabled={settings.camera.zoom <= 1 || !!cam.capabilities?.zoom} format={(v) => v.toFixed(2)} onChange={(v) => update((s) => ({ ...s, camera: { ...s.camera, panX: v } }))} />
            <Slider label="Posição vertical" value={settings.camera.panY} min={-1} max={1} disabled={settings.camera.zoom <= 1 || !!cam.capabilities?.zoom} format={(v) => v.toFixed(2)} onChange={(v) => update((s) => ({ ...s, camera: { ...s.camera, panX: s.camera.panX, panY: v } }))} />
          </div>
        </Card>

        <Card title="Sessão">
          <div className="stack">
            <button className="btn" disabled={!state.running} onClick={() => run(() => pipeline.restartTracking())}><Icon name="refresh" /> Reiniciar rastreamento</button>
            <button className="btn" disabled={!camActive} onClick={() => run(() => pipeline.camera.restart())}><Icon name="camera" /> Reiniciar câmera</button>
            <button className="btn danger" disabled={!camActive && !state.running} onClick={() => run(() => pipeline.endSession())}><Icon name="power" /> Encerrar sessão</button>
          </div>
        </Card>

        <Card title="Registro de eventos" extra={<small>{state.events.length}</small>}>
          <div className="log">
            {state.events.length === 0 && <span className="small faint">Sem eventos.</span>}
            {state.events.map((e, i) => (
              <div className={`log-item ${e.level}`} key={i}>
                <span className="faint">{new Date(e.at).toLocaleTimeString().slice(0, 8)}</span>
                <span>{e.message}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {preview && (
        <div className="modal-back" onClick={() => setPreview(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="row" style={{ marginBottom: 12 }}>
              <b>{preview.kind === 'imagem' ? 'Imagem capturada' : `Vídeo gravado (${fmtTime(preview.durationMs ?? 0)})`}</b>
              <span className="spacer" />
              <button className="btn ghost icon" onClick={() => setPreview(null)} aria-label="Fechar"><Icon name="x" /></button>
            </div>
            {preview.kind === 'imagem' ? <img src={preview.url} alt="Prévia" /> : <video src={preview.url} controls autoPlay />}
            {preview.synthetic && (
              <div style={{ marginTop: 12 }}>
                <Notice tone="warn">Este arquivo contém <b>conteúdo sintético</b> e leva a marca “CONTEÚDO SINTÉTICO”. Ao compartilhar, informe que a imagem foi alterada.</Notice>
              </div>
            )}
            <div className="row" style={{ marginTop: 12 }}>
              <span className="small muted">{preview.width}×{preview.height} · {(preview.blob.size / 1024 / 1024).toFixed(2)} MB · {preview.mime}</span>
              <span className="spacer" />
              <button className="btn danger" onClick={() => { removeMedia(preview.id); setPreview(null); }}><Icon name="trash" /> Excluir</button>
              <button className="btn primary" onClick={() => downloadItem(preview)}><Icon name="download" /> Exportar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
