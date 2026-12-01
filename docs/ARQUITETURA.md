# Face Transform Studio — Arquitetura e plano técnico

## 1. Decisão de plataforma

| Opção avaliada | Prós | Contras | Decisão |
|---|---|---|---|
| **App web (TypeScript + WebGL2 + MediaPipe WASM)** servido localmente | Roda em notebook e celular; câmera via `getUserMedia`; GPU via WebGL2; modelos rodam em WASM/GPU sem servidor; zero instalação de drivers | Sem acesso a CUDA; limite de memória do navegador; câmera exige contexto seguro (localhost ou HTTPS) | **Escolhida** |
| Electron | Janela própria | +150 MB, mesma engine Chromium, nada a ganhar em desempenho | Rejeitada: peso sem benefício |
| Python + OpenCV + ONNX Runtime nativo | Acesso a CUDA, modelos grandes | Instalação pesada (Python, drivers), não roda no celular, interface menos fluida | Rejeitada para o núcleo; caminho futuro para modelos neurais pesados |
| ONNX Runtime Web | Modelos ONNX arbitrários | +10–25 MB de WASM; não há modelo leve e licenciado para reencenação facial que rode a 30 FPS no navegador | Não incluído na v1 (ver §7) |

**Entrega no Windows:** um único `FaceTransformStudio.exe` (Go, ~45 MB) que embute o app, os modelos e o runtime WASM, abre um servidor só em `127.0.0.1`, aplica cabeçalhos de segurança (CSP) e abre o navegador. Nada é instalado; nada sai da máquina.

## 2. Tecnologias e justificativa

- **TypeScript + React 18**: React só na interface. O laço de vídeo é TypeScript puro fora do React (sem re-render por frame).
- **MediaPipe Tasks Vision 1.2.3 (Apache-2.0)**: rastreamento facial (478 pontos, 52 blendshapes, matriz de pose), mãos (21 pontos) e segmentação multiclasse de selfie. Roda localmente em WASM com delegate GPU (WebGL2), com queda automática para CPU.
- **WebGL2** para composição: malha facial texturizada, máscara de oclusão, correção de cor, iluminação, pós-processamento. WebGPU é *detectado* no diagnóstico, mas não usado: o MediaPipe web usa WebGL e compartilhar texturas entre APIs custaria cópias.
- **Delaunator (ISC)** para triangular a malha da referência.
- **Web Workers**: avaliado. O MediaPipe com delegate GPU precisa de contexto WebGL; rodá-lo em worker exige OffscreenCanvas + transferência de frames a cada quadro. Como a inferência já roda na GPU, o ganho medido seria pequeno e a complexidade alta. Ficou no roadmap; o motor de desempenho compensa espaçando segmentação e mãos.
- **Go** para o lançador `.exe` (binário único, sem dependências, `embed` dos arquivos).

## 3. Pipeline por quadro

```
câmera ─► <video> ─► FaceTracker (todo quadro) ─► filtro One-Euro ─► pose/expressões
                 ├─► HandTracker (a cada N quadros)  ─┐
                 └─► SceneSegmenter (a cada N quadros)─┴► OcclusionMask (oval do rosto ∩ classes "não-rosto" ∪ mãos) ─► suavização temporal
                                                         │
TransformEngine:  referência (malha texturizada) | avatar (boneco 2D guiado por blendshapes) | efeito (shader)
                                                         │
Renderer WebGL2: fundo original + camada transformada × (1 − oclusão) × fade de rastreamento
               + correção de cor (média/desvio) + rampa de luz lateral + exposição/contraste/temperatura/nitidez/ruído
                                                         │
Compositor 2D: espelhamento + marca d'água "CONTEÚDO SINTÉTICO" ─► tela / captura / gravação
```

## 4. Preservação de mãos, objetos e cenário

A camada transformada nunca é desenhada "por cima de tudo". Cada pixel recebe:

`alpha = máscaraDaCamada × (1 − oclusão) × fadeDeRastreamento`

- **Oclusão por segmentação**: dentro do oval do rosto (polígono dos landmarks), pixels que o segmentador classifica como *pele do corpo* (mãos/dedos), *acessórios* (óculos, objetos) ou *fundo* (copo, celular passando na frente) viram oclusores.
- **Oclusão por landmarks de mão**: casco convexo dilatado de cada mão detectada, independente da segmentação (redundância).
- **Suavização**: desfoque espacial + média temporal exponencial → sem bordas serrilhadas nem cintilação.
- Fora do rosto nada é alterado: fundo, roupa e cenário são o vídeo original.
- **Limitação real**: o segmentador trabalha em 256×256; objetos muito finos (fios, canudos) podem não ser preservados perfeitamente.

## 5. Módulos (pasta `src/`)

| Pasta | Responsabilidade |
|---|---|
| `camera/` | Dispositivos, permissões, resolução/FPS, troca frontal/traseira, recuperação de falhas |
| `tracking/` | FaceTracker, HandTracker, filtro One-Euro, estimativa de pose, estado de rastreamento |
| `segmentation/` | Segmentador multiclasse e classes |
| `composition/` | Máscara de oclusão (rosto × mãos × objetos) |
| `transform/` | Motor de transformação: malha de referência, avatares, efeitos |
| `render/` | Utilidades WebGL2, shaders, renderizador |
| `quality/` | Métricas de imagem (nitidez, exposição, ruído) e casamento de cor |
| `performance/` | Monitor de FPS/latência/carga e governador adaptativo |
| `diagnostics/` | "Testar meu dispositivo" com testes reais |
| `reference/` | Análise e enquadramento da imagem de referência |
| `models/` | Registro de modelos, verificação SHA-256, importação e validação |
| `storage/` | Configurações (localStorage) e cofre opcional (IndexedDB) |
| `export/` | Captura de imagem e gravação (MediaRecorder) |
| `privacy/` | Auditoria de rede, limpeza total, encerramento de sessão |
| `recovery/` | Supervisor de módulos e watchdog |
| `pipeline/` | Orquestração do laço de vídeo |
| `ui/` | Componentes e páginas |

## 6. Requisitos de hardware

| Nível | Exemplo | Expectativa |
|---|---|---|
| Mínimo | 4 núcleos, GPU integrada, 4 GB RAM, Chrome/Edge atual | 15–24 FPS em 640×480 (modo Econômico) |
| Recomendado | 6+ núcleos, Intel Iris Xe / AMD Vega / GPU dedicada, 8 GB | 30 FPS em 1280×720 |
| Celular | Android com Chrome recente | 15–30 FPS em 640×480; exige HTTPS (ver §8) |

Valores são referência. O diagnóstico mede o aparelho real e sugere o modo.

## 7. Limitações declaradas

- **Não há reencenação neural (tipo "deepfake")**. A transformação por referência é *mapeamento de textura sobre a malha facial ao vivo* com correção de cor e luz. Acompanha pose, boca, olhos e sobrancelhas, mas não gera dentes/interior da boca da referência (o interior da boca e os olhos ao vivo ficam visíveis por escolha de projeto, o que mantém o olhar e as piscadas reais).
- Modelos neurais de reencenação existentes são grandes, lentos no navegador e muitos têm licenças restritivas. A arquitetura aceita novos backends via `models/ModelRegistry`, mas a v1 só executa modelos MediaPipe (`.task`/`.tflite`). Arquivos `.onnx` são reconhecidos e marcados como "sem executor nesta versão".
- Gravação depende do `MediaRecorder` do navegador (WebM no Chrome/Edge; MP4 quando o navegador suporta).
- A marca "CONTEÚDO SINTÉTICO" é obrigatória em capturas e gravações do modo transformado e não pode ser desligada.

## 8. Uso no celular

Câmera em navegador exige contexto seguro. No notebook o `.exe` usa `localhost` (seguro). Para o celular, o mesmo `dist/` pode ser hospedado em qualquer HTTPS estático (ex.: GitHub Pages); tudo continua sendo processado no próprio celular.

## 9. Privacidade

- Nenhuma API externa. CSP `connect-src 'self'` impede o navegador de enviar dados para fora.
- O coletor de uso embutido no MediaPipe 1.2.3 é neutralizado no build (`vite.config.ts`) e bloqueado pela CSP.
- Imagens e vídeos só existem em memória até o usuário exportar. Salvar uma referência entre sessões exige marcar a opção explicitamente (IndexedDB local).
- Nenhum banco de rostos, nenhuma identificação de pessoas: os landmarks são geometria descartada a cada quadro.

## 10. Plano de testes

| Camada | Como |
|---|---|
| Lógica pura | `vitest`: One-Euro, métricas de imagem, governador, validação de arquivos de modelo, triangulação/filtros, análise de pose |
| Integração no navegador | Playwright + Chromium com câmera falsa alimentada por vídeo `.y4m` de rosto: carrega modelos, detecta rosto, mede FPS, roda diagnóstico, captura imagem, grava vídeo, verifica oclusão |
| Privacidade | Teste automatizado registra **todas** as requisições de rede da página e falha se alguma sair de `127.0.0.1` |
| Recuperação | Teste encerra a trilha da câmera à força e verifica a reconexão automática |
| Lançador | Build cruzado `GOOS=windows`; teste do binário Linux equivalente servindo e respondendo |
