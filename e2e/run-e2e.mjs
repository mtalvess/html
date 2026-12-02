// Teste ponta a ponta: executável real + Chromium real + câmera simulada com vídeo de rosto.
// Uso: node e2e/run-e2e.mjs   (requer release/face-transform-studio-linux e e2e/fixtures/face.y4m)
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require('playwright');
} catch {
  playwright = createRequire('/opt/node-tools/')('playwright');
}
const root = new URL('..', import.meta.url).pathname;
const out = join(root, 'e2e/out');
mkdirSync(out, { recursive: true });
const video = join(root, 'e2e/fixtures/face.y4m');
const portrait = join(root, 'e2e/fixtures/portrait.jpg');
const refBlue = join(root, 'e2e/fixtures/referencia-azul.jpg'); // mesma foto com vermelho ×0,6 e azul ×1,25
const bin = join(root, 'release/face-transform-studio-linux');
for (const f of [video, portrait, refBlue, bin]) if (!existsSync(f)) throw new Error(`Faltando: ${f}`);

const results = [];
let failed = 0;
async function step(name, fn) {
  const t0 = Date.now();
  try {
    const info = await fn();
    results.push({ name, ok: true, ms: Date.now() - t0, info });
    console.log(`✓ ${name}${info ? ` — ${typeof info === 'string' ? info : JSON.stringify(info)}` : ''}`);
  } catch (e) {
    failed++;
    results.push({ name, ok: false, ms: Date.now() - t0, error: String(e?.message ?? e) });
    console.log(`✗ ${name} — ${e?.message ?? e}`);
  }
}
const assert = (c, msg) => {
  if (!c) throw new Error(msg);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn(bin, ['--sem-navegador'], { stdio: ['ignore', 'pipe', 'pipe'] });
await new Promise((res, rej) => {
  server.stdout.on('data', (d) => String(d).includes('rodando') && res());
  server.on('exit', (c) => rej(new Error(`servidor saiu (${c})`)));
  setTimeout(() => rej(new Error('servidor não iniciou')), 10000);
});
const BASE = 'http://127.0.0.1:47615/';

const browser = await playwright.chromium.launch({
  args: [
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    `--use-file-for-fake-video-capture=${video}`,
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--enable-precise-memory-info',
  ],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true });
await context.grantPermissions(['camera'], { origin: BASE.slice(0, -1) });
const page = await context.newPage();
const requests = [];
const consoleErrors = [];
page.on('request', (r) => requests.push(r.url()));
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));

const S = () => page.evaluate(() => {
  const p = window.__fts.pipeline;
  const s = p.state;
  return { cam: s.camera.status, w: s.camera.width, h: s.camera.height, running: s.running, track: s.tracking.status, presence: s.tracking.presence, fps: s.perf.fps, capFps: s.perf.captureFps, proc: s.perf.procMs, lat: s.perf.latencyMs, latSrc: s.perf.latencySource, occ: s.occlusion, hands: s.hands, modules: Object.fromEntries(Object.entries(s.modules).map(([k, v]) => [k, v.status])), level: s.params.level, recoveries: s.camera.recoveries, stages: s.perf.stages, mem: s.perf.memoryMB, yaw: s.tracking.pose.yaw };
});
async function waitFor(fn, ms, what) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < ms) {
    last = await fn();
    if (last) return last;
    await sleep(250);
  }
  throw new Error(`tempo esgotado: ${what}`);
}

await step('Abre o app servido pelo executável (CSP via cabeçalho)', async () => {
  const resp = await page.goto(`${BASE}#teste`);
  const csp = resp.headers()['content-security-policy'];
  assert(csp && csp.includes("connect-src 'self'"), 'CSP ausente no cabeçalho');
  await page.getByRole('heading', { name: 'Estúdio' }).waitFor();
  return 'CSP ativa';
});

await step('Liga a câmera e recebe quadros reais', async () => {
  await page.getByRole('button', { name: 'Ligar câmera' }).click();
  await waitFor(async () => (await S()).cam === 'active', 15000, 'câmera ativa');
  await sleep(1500);
  const s = await S();
  assert(s.w === 640 && s.h === 480, `resolução inesperada ${s.w}x${s.h}`);
  return `${s.w}×${s.h}, ${s.capFps.toFixed(0)} FPS capturados`;
});

await step('Inicia a transformação: carrega 3 modelos locais', async () => {
  await page.getByRole('button', { name: 'Iniciar', exact: true }).click();
  const s = await waitFor(async () => {
    const x = await S();
    return x.modules.face === 'ativo' && x.modules.segmenter === 'ativo' && x.modules.hand === 'ativo' ? x : null;
  }, 90000, 'módulos ativos');
  const delegates = await page.evaluate(() => Object.fromEntries([...window.__fts.registry.states.entries()].map(([k, v]) => [k, `${v.delegate} ${Math.round(v.loadMs)}ms`])));
  return { modules: s.modules, delegates };
});

await step('Rastreia o rosto continuamente', async () => {
  const s = await waitFor(async () => {
    const x = await S();
    return x.track === 'rastreando' && x.presence > 0.8 ? x : null;
  }, 30000, 'rastreamento');
  return `presença ${s.presence.toFixed(2)}, giro ${s.yaw.toFixed(1)}°`;
});

let occSamples = [];
await step('Preserva objeto que passa na frente do rosto (oclusão dinâmica)', async () => {
  const t0 = Date.now();
  while (Date.now() - t0 < 12000) {
    occSamples.push((await S()).occ);
    await sleep(200);
  }
  const max = Math.max(...occSamples);
  const min = Math.min(...occSamples);
  assert(max > 0.08, `objeto não foi detectado como oclusor (máx ${max.toFixed(3)})`);
  assert(min < max * 0.5, `máscara não acompanhou a saída do objeto (mín ${min.toFixed(3)})`);
  return `cobertura do rosto: mín ${(min * 100).toFixed(1)}% · máx ${(max * 100).toFixed(1)}%`;
});

await step('Screenshot avatar Robô no instante com objeto na frente', async () => {
  // espera o objeto estar presente para registrar a oclusão no avatar
  await waitFor(async () => (await S()).occ > 0.1, 25000, 'objeto presente');
  await page.locator('.stage').screenshot({ path: join(out, 'studio-robo-oclusao.png') });
  await waitFor(async () => (await S()).occ < 0.02, 25000, 'objeto ausente');
  await sleep(300);
  await page.screenshot({ path: join(out, 'studio-robo.png') });
});

for (const [label, id] of [['Felino', 'felino'], ['Alien', 'alien'], ['Máscara veneziana', 'mascara']]) {
  await step(`Avatar ${label}`, async () => {
    await page.getByRole('button', { name: new RegExp(`^${label}`) }).click();
    await sleep(900);
    await page.locator('.stage').screenshot({ path: join(out, `avatar-${id}.png`) });
  });
}

await step('Efeitos (neon, cartoon, holograma, mosaico)', async () => {
  await page.getByRole('radio', { name: 'Efeito' }).click();
  for (const [label, id] of [['Malha neon', 'neon'], ['Cartoon', 'cartoon'], ['Holograma', 'holograma'], ['Mosaico', 'pixel']]) {
    await page.getByRole('button', { name: new RegExp(`^${label}`) }).click();
    await sleep(900);
    await page.locator('.stage').screenshot({ path: join(out, `efeito-${id}.png`) });
  }
  const s = await S();
  assert(s.modules.renderer === 'ativo', 'renderer caiu');
});

await step('Visualização original / dividida', async () => {
  await page.getByRole('button', { name: 'Comparar lado a lado' }).click();
  await sleep(700);
  await page.locator('.stage').screenshot({ path: join(out, 'comparacao-dividida.png') });
  await page.getByRole('button', { name: 'Comparar lado a lado' }).click();
  await page.getByRole('radio', { name: 'Avatar' }).click();
  await page.getByRole('button', { name: /^Robô/ }).click();
});

await step('Captura de imagem com marca de conteúdo sintético', async () => {
  await page.getByRole('button', { name: 'Capturar imagem' }).click();
  await page.locator('.thumb').first().waitFor({ timeout: 5000 });
  const tag = await page.locator('.thumb .tag').first().innerText();
  assert(tag.includes('SINTÉTICO'), `marcação inesperada: ${tag}`);
  const dl = page.waitForEvent('download');
  await page.locator('.thumb .btn[title="Exportar"]').first().click();
  const d = await dl;
  const p = join(out, 'captura-exportada.png');
  await d.saveAs(p);
  return d.suggestedFilename();
});

await step('Gravação de vídeo (3 s) com prévia e exportação', async () => {
  await page.getByRole('button', { name: 'Gravar' }).click();
  await sleep(3200);
  await page.locator('.toolbar .rec-on').click();
  await page.locator('.modal video').waitFor({ timeout: 8000 });
  const size = await page.evaluate(() => document.querySelector('.modal .small.muted')?.textContent);
  const dl = page.waitForEvent('download');
  await page.locator('.modal .btn.primary').click();
  const d = await dl;
  await d.saveAs(join(out, d.suggestedFilename()));
  await page.locator('.modal button[aria-label="Fechar"]').click();
  return `${d.suggestedFilename()} · ${size}`;
});

await step('Desempenho medido (FPS, latência, etapas)', async () => {
  const s = await S();
  assert(s.fps > 1, `FPS muito baixo: ${s.fps}`);
  return { fps: +s.fps.toFixed(1), captureFps: +s.capFps.toFixed(1), procMs: +s.proc.toFixed(1), latencyMs: s.lat && +s.lat.toFixed(1), latencySource: s.latSrc, level: s.level, stages: Object.fromEntries(Object.entries(s.stages).map(([k, v]) => [k, +v.toFixed(1)])), memoryMB: s.mem && +s.mem.toFixed(0) };
});

await step('Recuperação: câmera desconectada reconecta sozinha', async () => {
  const before = (await S()).recoveries;
  await page.evaluate(() => window.__fts.pipeline.camera.simulateDisconnect());
  await waitFor(async () => {
    const x = await S();
    return x.cam === 'active' && x.recoveries > before;
  }, 20000, 'reconexão');
  await waitFor(async () => (await S()).track === 'rastreando', 15000, 'rastreamento após reconexão');
  return 'reconectou e voltou a rastrear';
});

await step('Recuperação: perda de contexto da GPU', async () => {
  const ok = await page.evaluate(() => window.__fts.pipeline.renderer.simulateContextLoss());
  assert(ok, 'extensão WEBGL_lose_context indisponível');
  await sleep(200);
  const during = (await S()).modules.renderer;
  await waitFor(async () => (await S()).modules.renderer === 'ativo', 10000, 'renderer ativo');
  return `durante: ${during} → depois: ativo`;
});

await step('Arrastar e soltar: fora da área, arquivo sem tipo (.jfif) e imagem de site', async () => {
  const { readFileSync } = await import('node:fs');
  const b64 = readFileSync(portrait).toString('base64');
  // Solta no PALCO do Estúdio (fora da área de importação), com tipo vazio como o Windows às vezes envia
  const dropped = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], 'minha-foto.jfif', { type: '' }));
    const target = document.querySelector('.main');
    target.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
    const ev = new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true });
    target.dispatchEvent(ev);
    return { prevented: ev.defaultPrevented, url: location.href };
  }, b64);
  assert(dropped.prevented, 'o navegador não foi impedido de abrir a imagem no lugar do app');
  await page.getByRole('heading', { name: 'Referências', exact: true }).waitFor({ timeout: 5000 });
  await page.getByText('Compatível com a transformação por referência.').waitFor({ timeout: 90000 });
  const items = await page.locator('.ref-item').count();
  assert(items >= 1, 'imagem não entrou na lista');
  // Imagem arrastada de um site (sem arquivo): mensagem explicativa
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData('text/uri-list', 'https://exemplo.invalid/foto.jpg');
    document.querySelector('.dropzone').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await page.getByText(/Salvar imagem como/).waitFor({ timeout: 5000 });
  // limpa para o próximo passo
  await page.getByRole('button', { name: 'Remover' }).click();
  return `${items} imagem(ns) importada(s) e analisada(s) automaticamente`;
});

await step('Referência: importa, exige autorização e MODIFICA o rosto (medido em pixels)', async () => {
  await page.getByRole('button', { name: 'Referências' }).first().click();
  await page.locator('input[type=file][multiple]').setInputFiles(refBlue);
  await page.getByText('Compatível com a transformação por referência.').waitFor({ timeout: 90000 });
  await page.screenshot({ path: join(out, 'referencias-relatorio.png'), fullPage: true });
  const confirm = page.getByRole('button', { name: /Confirmar referência/ });
  assert(await confirm.isDisabled(), 'confirmação deveria exigir autorização');
  await page.getByText('A foto é minha').click();
  await confirm.click();
  await page.getByRole('heading', { name: 'Estúdio' }).waitFor();
  // Desliga o casamento de cor para que a cor trocada da referência apareça como está
  await page.evaluate(() => {
    const pl = window.__fts.pipeline;
    pl.updateSettings({ ...pl.settings, quality: { ...pl.settings.quality, colorMatch: 0, lightMatch: 0 } });
  });
  await waitFor(async () => (await S()).track === 'rastreando', 20000, 'rastreando');
  await sleep(2500);
  // Média de cor no centro do rosto (pontos do nariz/bochechas), lida do quadro exibido
  const sample = () => page.evaluate(() => {
    const pl = window.__fts.pipeline;
    const o = pl.output;
    const c = document.createElement('canvas');
    c.width = o.width; c.height = o.height;
    const x = c.getContext('2d');
    x.drawImage(o, 0, 0);
    const w = o.width, h = o.height;
    const d = x.getImageData(Math.round(w * 0.42), Math.round(h * 0.38), Math.round(w * 0.16), Math.round(h * 0.16)).data;
    let r = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; b += d[i + 2]; n++; }
    return { r: r / n, b: b / n };
  });
  const transformed = await sample();
  await page.locator('.stage').screenshot({ path: join(out, 'modo-referencia.png') });
  await page.getByRole('button', { name: 'Alternar original e transformado' }).click();
  await sleep(800);
  const original = await sample();
  await page.getByRole('button', { name: 'Alternar original e transformado' }).click();
  const has = await page.evaluate(() => window.__fts.pipeline.renderer.hasReference);
  assert(has, 'referência não carregada no renderizador');
  const ratioO = original.r / original.b;
  const ratioT = transformed.r / transformed.b;
  assert(ratioT < ratioO * 0.75, `a referência não foi aplicada: cor do rosto quase igual à original (R/B ${ratioO.toFixed(2)} → ${ratioT.toFixed(2)})`);
  return `original R${original.r.toFixed(0)}/B${original.b.toFixed(0)} → transformado R${transformed.r.toFixed(0)}/B${transformed.b.toFixed(0)}`;
});

await step('Diagnóstico: TESTAR MEU DISPOSITIVO', async () => {
  await page.getByRole('button', { name: 'Diagnóstico' }).first().click();
  await page.getByRole('button', { name: 'TESTAR MEU DISPOSITIVO' }).click();
  await page.getByText('Configuração sugerida', { exact: true }).waitFor({ timeout: 180000 });
  await page.screenshot({ path: join(out, 'diagnostico.png'), fullPage: true });
  const rows = await page.locator('.check-row').count();
  const fails = await page.locator('.check-ico.falha').count();
  return `${rows} verificações, ${fails} falha(s) apontada(s)`;
});

await step('Modelos: integridade SHA-256 e rejeição de arquivo inválido', async () => {
  await page.getByRole('button', { name: 'Modelos' }).first().click();
  const btns = page.getByRole('button', { name: 'Verificar integridade' });
  for (let i = 0; i < (await btns.count()); i++) await btns.nth(i).click();
  await waitFor(async () => (await page.getByText(/íntegro \(SHA-256 confere/).count()) === 3, 20000, '3 modelos íntegros');
  await page.locator('input[type=file][accept=".task,.tflite,.onnx"]').setInputFiles({ name: 'modelo.onnx', mimeType: 'application/octet-stream', buffer: Buffer.from([0x08, 0x07, 0x12, 0x00]) });
  await page.getByText(/sem executor|não inclui executor/).waitFor({ timeout: 5000 });
  await page.locator('input[type=file][accept=".task,.tflite,.onnx"]').setInputFiles({ name: 'falso.task', mimeType: 'application/octet-stream', buffer: Buffer.from('não sou um modelo') });
  await page.getByText(/Formato não reconhecido/).waitFor({ timeout: 5000 });
  await page.screenshot({ path: join(out, 'modelos.png'), fullPage: true });
  return '3 íntegros; .onnx e arquivo falso recusados';
});

await step('Privacidade: zero requisições externas e CSP bloqueando saída', async () => {
  await page.getByRole('button', { name: 'Privacidade' }).first().click();
  await page.getByRole('button', { name: 'Testar bloqueio de saída' }).click();
  await page.getByText('bloqueado pela CSP').waitFor({ timeout: 5000 });
  const external = requests.filter((u) => !u.startsWith('http://127.0.0.1:47615/') && !u.startsWith('blob:') && !u.startsWith('data:') && !u.includes('teste-privacidade.invalid'));
  assert(external.length === 0, `requisições externas: ${external.join(', ')}`);
  await page.screenshot({ path: join(out, 'privacidade.png'), fullPage: true });
  return `${requests.length} requisições, todas locais`;
});

await step('Encerrar sessão libera a câmera', async () => {
  await page.getByRole('button', { name: 'Encerrar sessão e liberar a câmera' }).click();
  await waitFor(async () => (await S()).cam === 'idle', 5000, 'câmera liberada');
  const live = await page.evaluate(() => !!window.__fts.pipeline.camera.track);
  assert(!live, 'trilha de vídeo ainda existe');
});

await step('Layout de celular (390×844)', async () => {
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await m.grantPermissions(['camera'], { origin: BASE.slice(0, -1) });
  const mp = await m.newPage();
  await mp.goto(`${BASE}#teste`);
  await mp.getByRole('button', { name: 'Ligar câmera' }).click();
  await sleep(2500);
  const overflow = await mp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  await mp.screenshot({ path: join(out, 'celular.png') });
  await m.close();
  assert(!overflow, 'rolagem horizontal no celular');
});

await step('Sem erros de console', async () => {
  // O runtime WASM do MediaPipe escreve avisos informativos ("INFO: ...") no canal de erro.
  const relevant = consoleErrors.filter((e) => !/teste-privacidade\.invalid|Content Security Policy|^INFO: |^W\d{4} /.test(e));
  assert(relevant.length === 0, relevant.slice(0, 5).join(' | '));
  return `${consoleErrors.length} mensagem(ns) esperada(s) do teste de CSP`;
});

await browser.close();
server.kill();
writeFileSync(join(out, 'resultado.json'), JSON.stringify({ when: new Date().toISOString(), failed, results }, null, 2));
console.log(`\n${results.length - failed}/${results.length} etapas aprovadas`);
process.exit(failed ? 1 : 0);
