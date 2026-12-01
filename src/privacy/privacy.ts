import { SettingsStore, Vault } from '../storage/stores';

export interface NetworkEntry {
  url: string;
  host: string;
  local: boolean;
  type: string;
  bytes: number;
}

/**
 * Auditoria real de rede: lista todo recurso que a página buscou desde que abriu
 * (Resource Timing API). Com a CSP do lançador, qualquer destino externo é bloqueado;
 * esta lista permite ao usuário conferir isso por conta própria.
 */
export function networkAudit(): NetworkEntry[] {
  const out: NetworkEntry[] = [];
  for (const e of performance.getEntriesByType('resource') as PerformanceResourceTiming[]) {
    let host = '';
    try {
      const u = new URL(e.name);
      host = u.protocol === 'data:' || u.protocol === 'blob:' ? u.protocol : u.host;
    } catch {
      host = '?';
    }
    out.push({
      url: e.name.length > 120 ? `${e.name.slice(0, 117)}...` : e.name,
      host,
      local: host === location.host || host === 'data:' || host === 'blob:',
      type: e.initiatorType,
      bytes: e.transferSize || e.encodedBodySize || 0,
    });
  }
  return out;
}

/**
 * Verifica de verdade se a política de segurança bloqueia conexões externas, sem
 * contatar ninguém: o destino usa o domínio reservado ".invalid" (nunca resolve) e
 * o teste observa o evento de violação de CSP disparado pelo navegador.
 */
export async function probeExternalBlocked(): Promise<'bloqueado pela CSP' | 'sem CSP (modo de desenvolvimento)'> {
  let violated = false;
  const onViolation = (e: SecurityPolicyViolationEvent) => {
    if (e.blockedURI.includes('teste-privacidade.invalid')) violated = true;
  };
  document.addEventListener('securitypolicyviolation', onViolation);
  try {
    await fetch('https://teste-privacidade.invalid/', { mode: 'no-cors', cache: 'no-store' });
  } catch {
    /* esperado: bloqueado ou domínio inexistente */
  }
  await new Promise((r) => setTimeout(r, 50));
  document.removeEventListener('securitypolicyviolation', onViolation);
  return violated ? 'bloqueado pela CSP' : 'sem CSP (modo de desenvolvimento)';
}

/** Apaga tudo que este app pode ter guardado no navegador. */
export async function wipeAllLocalData(): Promise<void> {
  SettingsStore.clear();
  await Vault.clearAll();
  try {
    sessionStorage.clear();
  } catch {
    /* ignore */
  }
  if ('caches' in window) {
    for (const k of await caches.keys()) await caches.delete(k);
  }
}
