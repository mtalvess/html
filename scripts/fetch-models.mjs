// Baixa (uma única vez, na preparação) os modelos locais e copia o runtime WASM.
// Depois disso o app funciona 100% offline: nada é buscado em tempo de execução.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const modelsDir = join(root, 'public/models');
const wasmDir = join(root, 'public/wasm');
mkdirSync(modelsDir, { recursive: true });
mkdirSync(wasmDir, { recursive: true });

const MODELS = [
  {
    id: 'face_landmarker',
    slot: 'face',
    name: 'Face Landmarker (478 pontos + 52 expressões + pose)',
    file: 'face_landmarker.task',
    url: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
    license: 'Apache-2.0',
    licenseUrl: 'https://developers.google.com/mediapipe/solutions/vision/face_landmarker#models',
    requirements: 'WebGL2 recomendado (GPU). Funciona em CPU com menos FPS.',
  },
  {
    id: 'hand_landmarker',
    slot: 'hand',
    name: 'Hand Landmarker (21 pontos por mão)',
    file: 'hand_landmarker.task',
    url: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
    license: 'Apache-2.0',
    licenseUrl: 'https://developers.google.com/mediapipe/solutions/vision/hand_landmarker#models',
    requirements: 'WebGL2 recomendado. Executado em intervalos pelo motor de desempenho.',
  },
  {
    id: 'selfie_multiclass',
    slot: 'segmenter',
    name: 'Selfie Multiclass 256×256 (fundo, cabelo, pele, rosto, roupa, acessórios)',
    file: 'selfie_multiclass_256x256.tflite',
    url: 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite',
    license: 'Apache-2.0',
    licenseUrl: 'https://developers.google.com/mediapipe/solutions/vision/image_segmenter#multiclass-model',
    requirements: 'WebGL2 recomendado. Modelo float32 de ~16 MB.',
  },
];

for (const m of MODELS) {
  const dest = join(modelsDir, m.file);
  if (!existsSync(dest)) {
    process.stdout.write(`Baixando ${m.file}... `);
    const res = await fetch(m.url);
    if (!res.ok) throw new Error(`Falha ao baixar ${m.url}: HTTP ${res.status}`);
    writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
    console.log('ok');
  }
  const buf = readFileSync(dest);
  m.size = statSync(dest).size;
  m.sha256 = createHash('sha256').update(buf).digest('hex');
}

const wasmSrc = join(root, 'node_modules/@mediapipe/tasks-vision/wasm');
for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) copyFileSync(join(wasmSrc, f), join(wasmDir, f));

const pkg = JSON.parse(readFileSync(join(root, 'node_modules/@mediapipe/tasks-vision/package.json'), 'utf8'));
writeFileSync(
  join(modelsDir, 'manifest.json'),
  JSON.stringify({ runtime: { name: '@mediapipe/tasks-vision', version: pkg.version, license: pkg.license }, models: MODELS.map(({ url, ...rest }) => ({ ...rest, source: url })) }, null, 2),
);
console.log('Manifesto gravado em public/models/manifest.json');
