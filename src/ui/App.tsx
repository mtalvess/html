import { useEffect, useRef } from 'react';
import { AppProvider, useApp, type Page } from './AppContext';
import { Icon, Pill } from './components/ui';
import { Diagnostics } from './pages/Diagnostics';
import { Models } from './pages/Models';
import { Privacy } from './pages/Privacy';
import { Quality } from './pages/Quality';
import { References } from './pages/References';
import { Studio } from './pages/Studio';

const NAV: { id: Page; label: string; icon: string; title: string; sub: string }[] = [
  { id: 'studio', label: 'Estúdio', icon: 'studio', title: 'Estúdio', sub: 'Câmera ao vivo e transformação em tempo real, processada neste dispositivo.' },
  { id: 'references', label: 'Referências', icon: 'image', title: 'Referências', sub: 'Importe, enquadre e analise imagens de referência autorizadas.' },
  { id: 'quality', label: 'Qualidade', icon: 'sliders', title: 'Qualidade e desempenho', sub: 'Ajustes visuais, integração com a cena, câmera, preservação e exportação.' },
  { id: 'diagnostics', label: 'Diagnóstico', icon: 'pulse', title: 'Diagnóstico', sub: 'Testes reais de compatibilidade e capacidade deste dispositivo.' },
  { id: 'models', label: 'Modelos', icon: 'cube', title: 'Modelos locais', sub: 'Recursos de IA instalados, integridade, licenças e importação.' },
  { id: 'privacy', label: 'Privacidade', icon: 'shield', title: 'Privacidade e segurança', sub: 'O que é processado, onde, o que é guardado — e como apagar tudo.' },
];

function Shell() {
  const { page, setPage, state } = useApp();
  const mainRef = useRef<HTMLElement>(null);
  const cur = NAV.find((n) => n.id === page)!;
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 }); // em navegadores recentes scrollTo retorna Promise: não pode virar "cleanup"
  }, [page]);

  const camOn = state.camera.status === 'active';
  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark"><Icon name="face" /></div>
          <div>
            <div className="brand-name">Face Transform</div>
            <div className="brand-sub">Studio · local</div>
          </div>
        </div>
        {NAV.map((n) => (
          <button key={n.id} className={`nav-item ${page === n.id ? 'active' : ''}`} onClick={() => setPage(n.id)} aria-current={page === n.id ? 'page' : undefined}>
            <Icon name={n.icon} /> {n.label}
          </button>
        ))}
        <div className="sidebar-foot">
          <div className="row" style={{ marginBottom: 6 }}>
            <Pill tone={camOn ? 'ok' : 'neutral'} live={camOn}>{camOn ? 'Câmera ativa' : 'Câmera desligada'}</Pill>
          </div>
          <b>100% local.</b> Sem nuvem, sem APIs, sem telemetria.
        </div>
      </aside>
      <main className="main" ref={mainRef}>
        <div className="page-head">
          <div>
            <h1 className="page-title">{cur.title}</h1>
            <p className="page-sub">{cur.sub}</p>
          </div>
          <div className="row">
            {state.running && <Pill tone="info" live>Transformação ativa</Pill>}
            {state.recording && <Pill className="rec-badge" live>Gravando</Pill>}
          </div>
        </div>
        {page === 'studio' && <Studio />}
        {page === 'references' && <References />}
        {page === 'quality' && <Quality />}
        {page === 'diagnostics' && <Diagnostics />}
        {page === 'models' && <Models />}
        {page === 'privacy' && <Privacy />}
      </main>
      <nav className="tabbar">
        {NAV.map((n) => (
          <button key={n.id} className={page === n.id ? 'active' : ''} onClick={() => setPage(n.id)}>
            <Icon name={n.icon} />
            {n.label}
          </button>
        ))}
      </nav>
    </div>
  );
}

export function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}
