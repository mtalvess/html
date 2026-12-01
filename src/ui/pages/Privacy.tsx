import { useEffect, useState } from 'react';
import { networkAudit, probeExternalBlocked, wipeAllLocalData, type NetworkEntry } from '../../privacy/privacy';
import { releaseAnalyzer } from '../../reference/ReferenceAnalyzer';
import { Vault } from '../../storage/stores';
import { useApp } from '../AppContext';
import { Card, Icon, Notice, Pill, Toggle } from '../components/ui';
import { formatBytes } from '../../models/modelValidation';

const TABLE: [string, string, string][] = [
  ['Vídeo da câmera', 'Neste dispositivo (navegador)', 'Nunca. Cada quadro é descartado após ser desenhado.'],
  ['Pontos do rosto e das mãos', 'Neste dispositivo', 'Nunca. Geometria temporária, sobrescrita a cada quadro. Não há banco de rostos nem identificação.'],
  ['Imagem de referência', 'Neste dispositivo', 'Somente em memória. Fica guardada no navegador apenas se você marcar "manter" (opção abaixo).'],
  ['Capturas e gravações', 'Neste dispositivo', 'Somente em memória até você clicar em Exportar. Nada é gravado automaticamente.'],
  ['Configurações', 'Neste dispositivo', 'Sim, no armazenamento local do navegador (apenas preferências, sem imagens).'],
  ['Modelos importados', 'Neste dispositivo', 'Só se você marcar "Guardar no dispositivo".'],
];

export function Privacy() {
  const { settings, update, clearSessionData, pipeline, state } = useApp();
  const [net, setNet] = useState<NetworkEntry[]>([]);
  const [probe, setProbe] = useState<string | null>(null);
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const refresh = () => {
    setNet(networkAudit());
    void Vault.estimate().then(setUsage);
  };
  useEffect(refresh, []);

  const external = net.filter((n) => !n.local);
  const hosts = [...new Set(net.map((n) => n.host))];

  return (
    <div className="fade-in stack">
      <Notice tone="info">
        Todo o processamento acontece neste dispositivo. O aplicativo não usa APIs externas, não tem telemetria, não cria banco de rostos e não identifica pessoas.
        Abaixo você pode conferir essas afirmações com testes reais.
      </Notice>
      <Card title="O que é processado, onde, e o que fica guardado">
        <table className="table">
          <thead><tr><th>Dado</th><th>Onde é processado</th><th>É armazenado?</th></tr></thead>
          <tbody>{TABLE.map(([a, b, c]) => <tr key={a}><td><b>{a}</b></td><td className="muted">{b}</td><td className="muted">{c}</td></tr>)}</tbody>
        </table>
      </Card>

      <div className="grid-2" style={{ alignItems: 'start' }}>
        <Card title="Auditoria de rede (desde que o app abriu)" extra={<button className="btn ghost" onClick={refresh}><Icon name="refresh" /></button>}>
          <div className="stack">
            <div className="row">
              <Pill tone={external.length ? 'bad' : 'ok'}>{external.length ? `${external.length} requisição(ões) externa(s)` : 'Nenhuma requisição externa'}</Pill>
              <span className="small muted">{net.length} recursos carregados de: {hosts.join(', ') || '—'}</span>
            </div>
            {external.length > 0 && (
              <ul className="small mono" style={{ margin: 0, paddingLeft: 18 }}>{external.map((e, i) => <li key={i}>{e.url}</li>)}</ul>
            )}
            <div className="row">
              <button className="btn" onClick={async () => setProbe(await probeExternalBlocked())}><Icon name="shield" /> Testar bloqueio de saída</button>
              {probe && <Pill tone={probe.startsWith('bloqueado') ? 'ok' : 'warn'}>{probe}</Pill>}
            </div>
            <span className="small faint">O teste tenta acessar um endereço reservado que não existe e verifica se a política de segurança (CSP) bloqueou a tentativa — nenhum servidor é contatado.</span>
          </div>
        </Card>

        <Card title="Armazenamento e limpeza">
          <div className="stack">
            <Toggle
              label="Permitir guardar referências neste dispositivo"
              hint="Desligado = imagens só existem enquanto o app está aberto"
              checked={settings.privacy.persistReferences}
              onChange={(v) => update((s) => ({ ...s, privacy: { ...s.privacy, persistReferences: v } }))}
            />
            <div className="small muted">Espaço usado pelo app no navegador: {usage ? `${formatBytes(usage.usage)}` : 'não informado'}</div>
            <button className="btn" onClick={() => { clearSessionData(); setDone('Capturas, gravações e referências da sessão foram apagadas da memória.'); }}>
              <Icon name="trash" /> Apagar dados desta sessão
            </button>
            <button className="btn" disabled={state.camera.status === 'idle' && !state.running} onClick={async () => { await pipeline.endSession(); await releaseAnalyzer(); setDone('Sessão encerrada: câmera liberada e modelos descarregados da memória.'); }}>
              <Icon name="power" /> Encerrar sessão e liberar a câmera
            </button>
            <button className="btn danger" onClick={async () => {
              await pipeline.endSession();
              clearSessionData();
              await releaseAnalyzer();
              await wipeAllLocalData();
              update((s) => ({ ...s, privacy: { persistReferences: false } }));
              refresh();
              setDone('Tudo apagado: configurações, referências guardadas, modelos importados e dados da sessão.');
            }}>
              <Icon name="trash" /> Apagar tudo deste dispositivo
            </button>
            {done && <Notice tone="ok">{done}</Notice>}
          </div>
        </Card>
      </div>

      <Card title="Medidas de segurança e seus limites">
        <ul className="small muted" style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6 }}>
          <li><b>Política de segurança (CSP)</b>: o navegador só permite conexões com o próprio aplicativo (<span className="mono">connect-src 'self'</span>). Limite: extensões do navegador instaladas por você não são controladas pelo app.</li>
          <li><b>Servidor local</b>: o FaceTransformStudio.exe escuta só em 127.0.0.1 (não acessível por outros aparelhos da rede) e encerra sozinho quando o app é fechado.</li>
          <li><b>Câmera</b>: só é aberta por ação sua; o indicador “Câmera ativa” fica visível enquanto estiver em uso; ao encerrar a sessão ou fechar o app a câmera é liberada (a luz da webcam apaga).</li>
          <li><b>Conteúdo sintético</b>: capturas e gravações do modo transformado recebem a marca “CONTEÚDO SINTÉTICO”, que não pode ser desativada. Limite: uma marca visível pode ser recortada por terceiros.</li>
          <li><b>Uso responsável</b>: o app não é ferramenta de verificação de identidade e não deve ser usado para enganar sistemas de verificação ou pessoas.</li>
          <li><b>Sem garantia absoluta</b>: nenhum software é invulnerável. O app reduz riscos, mas a segurança do seu computador (sistema atualizado, antivírus, extensões confiáveis) continua importante.</li>
        </ul>
      </Card>
    </div>
  );
}
