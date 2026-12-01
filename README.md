# Face Transform Studio

Estúdio de transformação facial em tempo real que roda **100% no seu computador**: câmera ao vivo, rastreamento de rosto (478 pontos + 52 expressões), avatares, efeitos e referências autorizadas, com preservação de mãos, objetos e cenário. Sem nuvem, sem APIs pagas, sem telemetria.

## Como usar (Windows)

1. Baixe **`FaceTransformStudio.exe`**.
2. Dê dois cliques. Ele abre o app numa janela própria (Edge ou Chrome em modo aplicativo).
3. Clique em **Ligar câmera** → **Iniciar**.
4. Para fechar, feche a janela do app: o programa encerra sozinho e a câmera é liberada.

Não precisa instalar nada nem estar na internet. Na primeira vez o Windows pode mostrar "O Windows protegeu o computador" (o arquivo não tem assinatura digital paga): clique em **Mais informações → Executar assim mesmo**.

## O que tem

| Área | O que faz |
|---|---|
| **Estúdio** | Câmera ao vivo, iniciar/parar/pausar, original × transformado × lado a lado, troca de câmera, tela cheia, captura de imagem, gravação, enquadramento, indicadores de câmera/rastreamento/FPS/latência, registro de eventos |
| **Referências** | Importar, visualizar, enquadrar (zoom, posição, rotação), analisar (resolução, nitidez, luz, ruído, rostos, pose, oclusão, expressão), exigir autorização, confirmar, substituir, remover |
| **Qualidade** | Exposição, brilho, contraste, temperatura, saturação, nitidez, ruído, adaptação de cor e luz, sombras, bordas, estabilidade, preservação de cena, câmera, modos de desempenho, exportação |
| **Diagnóstico** | **TESTAR MEU DISPOSITIVO**: testes reais de câmera, FPS, qualidade de imagem, GPU, WebGL2/WebGPU, integridade e velocidade dos modelos (GPU × CPU), recomendações aplicáveis com um clique |
| **Modelos** | Modelos instalados, tamanho, licença, SHA-256, estado de carregamento; importar `.task`/`.tflite` (validado por assinatura e por execução real); remover/substituir |
| **Privacidade** | O que é processado e onde, auditoria de rede real, teste de bloqueio da CSP, apagar dados da sessão, encerrar sessão, apagar tudo |

## Desenvolvimento

```bash
npm install
npm run models      # baixa os modelos MediaPipe (uma vez) e copia o runtime WASM
npm run dev         # http://127.0.0.1:5173
npm test            # testes unitários (vitest)
npm run exe         # gera release/FaceTransformStudio.exe e o binário Linux
npm run e2e         # teste ponta a ponta (ver abaixo)
cd launcher && go test ./...   # testes do lançador
```

Teste ponta a ponta: precisa de `e2e/fixtures/face.y4m` (vídeo de rosto usado como câmera falsa) e `e2e/fixtures/portrait.jpg`. Gere a partir da imagem de teste pública do MediaPipe:

```bash
curl -o e2e/fixtures/portrait.jpg https://storage.googleapis.com/mediapipe-assets/portrait.jpg
ffmpeg -loop 1 -framerate 30 -i e2e/fixtures/portrait.jpg -t 8 -vf "rotate='0.07*sin(1.1*t)':fillcolor=black,crop=w=520:h=390:x='140+40*sin(1.3*t)':y='15+12*sin(0.9*t)',scale=640:480,drawbox=enable='between(t,3.5,6.2)':x=260:y=255:w=120:h=225:color=0x2f3a48@1:t=fill,format=yuv420p" e2e/fixtures/face.y4m
```

Arquitetura, decisões técnicas, limitações e plano de testes: [`docs/ARQUITETURA.md`](docs/ARQUITETURA.md).

## Uso responsável

Use apenas sua própria imagem, personagens, ou pessoas que autorizaram expressamente. Tudo que é capturado ou gravado no modo transformado leva a marca **CONTEÚDO SINTÉTICO**. Este software não deve ser usado para enganar pessoas ou sistemas de verificação de identidade.

## Licenças de terceiros

- MediaPipe Tasks Vision e modelos (Face Landmarker, Hand Landmarker, Selfie Multiclass): Apache-2.0
- React: MIT · Delaunator: ISC
