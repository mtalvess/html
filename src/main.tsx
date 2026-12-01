import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './ui/styles.css';

/** Barreira final: um erro de interface não fecha o app; oferece recarregar sem perder configurações. */
class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[interface]', error, info.componentStack);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ display: 'grid', placeItems: 'center', height: '100%', padding: 24, textAlign: 'center' }}>
        <div className="card" style={{ maxWidth: 520 }}>
          <h2 style={{ marginTop: 0 }}>Algo deu errado na interface</h2>
          <p className="muted">{this.state.error.message}</p>
          <p className="small faint">Suas configurações estão salvas. Nenhuma imagem foi enviada para fora deste dispositivo.</p>
          <div className="row" style={{ justifyContent: 'center' }}>
            <button className="btn" onClick={() => this.setState({ error: null })}>Tentar continuar</button>
            <button className="btn primary" onClick={() => location.reload()}>Recarregar o app</button>
          </div>
        </div>
      </div>
    );
  }
}

/**
 * Sinal de vida para o lançador .exe (fora do React: um erro de interface não derruba o servidor).
 * Só é ativado quando o app está sendo servido pelo lançador.
 */
async function launcherHeartbeat() {
  try {
    const r = await fetch('./__ping', { cache: 'no-store' });
    if (!r.ok || (await r.text()) !== 'face-transform-studio') return;
  } catch {
    return;
  }
  const beat = () => fetch('./__heartbeat', { method: 'POST', cache: 'no-store' }).catch(() => undefined);
  void beat();
  setInterval(beat, 5000);
  window.addEventListener('pagehide', () => navigator.sendBeacon?.('./__bye'));
}
void launcherHeartbeat();

window.addEventListener('unhandledrejection', (e) => console.warn('[promessa não tratada]', e.reason));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Boundary>
      <App />
    </Boundary>
  </StrictMode>,
);
