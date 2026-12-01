/** Shaders GLSL ES 3.0 do compositor. Coordenadas de "quadro": (0,0) = canto superior esquerdo. */

export const MESH_VS = /* glsl */ `#version 300 es
in vec2 aPos;     // landmark ao vivo (0..1 do quadro)
in vec2 aUv;      // posição na textura de referência
in float aAlpha;  // borda suave
out vec2 vUv;
out vec2 vFrame;
out float vAlpha;
void main() {
  vUv = aUv;
  vFrame = aPos;
  vAlpha = aAlpha;
  // y cresce para cima no FBO: linha 0 do FBO = topo do quadro (mesma convenção das texturas de vídeo)
  gl_Position = vec4(aPos.x * 2.0 - 1.0, aPos.y * 2.0 - 1.0, 0.0, 1.0);
}`;

/** Malha texturizada da referência com casamento de cor e transferência de luz/sombra ao vivo. */
export const MESH_REF_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
in vec2 vFrame;
in float vAlpha;
uniform sampler2D uRef;
uniform sampler2D uCam;      // com mipmaps: amostragem em LOD alto = iluminação de baixa frequência
uniform vec3 uRefMean, uRefStd, uLiveMean, uLiveStd;
uniform float uColorMatch, uLightMatch, uShadows, uLiveLuma, uRefLumaAt;
out vec4 outColor;
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
void main() {
  vec3 c = texture(uRef, vUv).rgb;
  // 1) Casamento estatístico de cor (Reinhard) entre pele da referência e pele ao vivo
  // A razão de desvios é limitada: amplificar contraste cria halos escuros em olhos/boca.
  vec3 k = clamp(uLiveStd / max(uRefStd, vec3(0.02)), vec3(0.8), vec3(1.15));
  vec3 matched = (c - uRefMean) * k + uLiveMean;
  c = mix(c, clamp(matched, 0.0, 1.0), uColorMatch);
  // 2) Transferência de iluminação: razão entre a luz local ao vivo e a média do rosto ao vivo,
  //    dividida pela mesma razão na referência (remove a luz "assada" da foto).
  float liveLocal = luma(textureLod(uCam, vFrame, 4.5).rgb);
  float refLocal = luma(textureLod(uRef, vUv, 4.5).rgb);
  float ratio = (liveLocal / max(uLiveLuma, 0.02)) / max(refLocal / max(uRefLumaAt, 0.02), 0.2);
  ratio = clamp(ratio, 0.35, 2.2);
  float shade = mix(1.0, ratio, uLightMatch);
  shade = mix(shade, shade * shade, uShadows * 0.5);
  c *= shade;
  outColor = vec4(clamp(c, 0.0, 1.0), vAlpha);
}`;

/** Máscara do rosto para os efeitos (alfa com borda suave). */
export const MESH_MASK_FS = /* glsl */ `#version 300 es
precision highp float;
in float vAlpha;
out vec4 outColor;
void main() { outColor = vec4(0.0, 0.0, 0.0, vAlpha); }`;

export const LINES_VS = /* glsl */ `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos.x * 2.0 - 1.0, aPos.y * 2.0 - 1.0, 0.0, 1.0); }`;

export const LINES_FS = /* glsl */ `#version 300 es
precision highp float;
uniform vec4 uColor;
out vec4 outColor;
void main() { outColor = uColor; }`;

export const QUAD_VS = /* glsl */ `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

/** Passo final: fundo original + camada transformada × (1 − oclusão) + gradação global. */
export const FINAL_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uCam, uLayer, uMask, uLines;
uniform vec2 uTexel;          // 1/tamanho do vídeo
uniform float uMirror, uZoom;
uniform vec2 uPan;
uniform int uView;            // 0 transformado, 1 original, 2 dividido
uniform int uMode;            // 0 avatar, 1 referência, 2 efeito
uniform int uEffect;          // 0 neon, 1 cartoon, 2 holograma, 3 pixel
uniform float uAlpha;         // intensidade × presença do rastreamento
uniform float uEdge;          // suavidade das bordas da máscara
uniform float uOccStrength;
uniform float uTime;
uniform vec3 uAmbient;        // tom/luz da cena (integração de avatares)
uniform float uLightMatch;
uniform int uPost;            // 0 desligado, 1 leve, 2 completo
uniform float uExposure, uContrast, uBrightness, uTemperature, uSaturation, uSharpen, uDenoise;
out vec4 outColor;

float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

vec3 camSample(vec2 uv) {
  vec3 c = texture(uCam, uv).rgb;
  if (uPost == 0) return c;
  vec3 n = texture(uCam, uv + vec2(uTexel.x, 0.0)).rgb;
  vec3 s = texture(uCam, uv - vec2(uTexel.x, 0.0)).rgb;
  vec3 e = texture(uCam, uv + vec2(0.0, uTexel.y)).rgb;
  vec3 w = texture(uCam, uv - vec2(0.0, uTexel.y)).rgb;
  vec3 avg = (n + s + e + w) * 0.25;
  if (uPost == 2 && uDenoise > 0.0) {
    // redução de ruído preservando bordas: só suaviza onde a diferença é pequena
    float d = length(c - avg);
    float k = uDenoise * (1.0 - smoothstep(0.03, 0.12, d));
    c = mix(c, avg, k);
  }
  if (uSharpen > 0.0) c += (c - avg) * uSharpen * 1.5;
  return c;
}

float maskSample(vec2 uv) {
  // desfoque 3×3 da máscara de oclusão (256×256) para bordas naturais
  float r = (0.8 + uEdge * 2.5) / 256.0;
  float m = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) m += texture(uMask, uv + vec2(float(x), float(y)) * r).a;
  m /= 9.0;
  return smoothstep(0.15, 0.85, m) * uOccStrength;
}

vec3 grade(vec3 c) {
  c *= exp2(uExposure * 1.5);
  c += uBrightness * 0.25;
  c = (c - 0.5) * (1.0 + uContrast * 0.8) + 0.5;
  c *= vec3(1.0 + uTemperature * 0.12, 1.0, 1.0 - uTemperature * 0.12);
  float l = luma(c);
  c = mix(vec3(l), c, 1.0 + uSaturation);
  return clamp(c, 0.0, 1.0);
}

vec3 effect(vec3 cam, vec2 uv, float a, inout float alpha) {
  if (uEffect == 0) { // neon: rosto escurecido + malha luminosa
    vec3 ln = texture(uLines, uv).rgb * 1.2;
    vec3 glow = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      float ang = float(i) * 0.785398;
      glow += texture(uLines, uv + vec2(cos(ang), sin(ang)) * uTexel * 4.0).rgb;
    }
    return cam * 0.3 + ln + glow * 0.18;
  }
  if (uEffect == 1) { // cartoon: posterização + contorno por Sobel
    vec3 c = floor(cam * 5.0 + 0.5) / 5.0;
    float tl = luma(texture(uCam, uv + vec2(-1.5, -1.5) * uTexel).rgb);
    float tr = luma(texture(uCam, uv + vec2(1.5, -1.5) * uTexel).rgb);
    float bl = luma(texture(uCam, uv + vec2(-1.5, 1.5) * uTexel).rgb);
    float br = luma(texture(uCam, uv + vec2(1.5, 1.5) * uTexel).rgb);
    float edge = length(vec2(tr + br - tl - bl, bl + br - tl - tr));
    return mix(c * 1.1, vec3(0.05), smoothstep(0.12, 0.3, edge));
  }
  if (uEffect == 2) { // holograma
    float l = luma(cam);
    float scan = 0.75 + 0.25 * sin(uv.y * 900.0 + uTime * 6.0);
    float flick = 0.92 + 0.08 * sin(uTime * 23.0);
    alpha *= 0.85;
    return vec3(0.25, 0.9, 1.0) * l * 1.4 * scan * flick;
  }
  // pixel (mosaico)
  vec2 cell = vec2(18.0) * uTexel;
  vec2 q = (floor(uv / cell) + 0.5) * cell;
  return texture(uCam, q).rgb;
}

void main() {
  vec2 frame = vec2(vUv.x, 1.0 - vUv.y);          // tela → quadro (topo = 0)
  if (uMirror > 0.5) frame.x = 1.0 - frame.x;     // espelhamento de visualização
  vec2 uv = (frame - 0.5) / uZoom + 0.5 + uPan;   // zoom/enquadramento
  vec3 cam = camSample(uv);
  bool showOriginal = uView == 1 || (uView == 2 && vUv.x < 0.5);
  vec3 c = cam;
  if (!showOriginal && uAlpha > 0.001) {
    vec4 layer = texture(uLayer, uv);
    float occ = maskSample(uv);
    float a = layer.a * uAlpha * (1.0 - occ);
    vec3 col = layer.rgb;
    if (uMode == 0) col *= mix(vec3(1.0), uAmbient, uLightMatch);
    if (uMode == 2) col = effect(cam, uv, layer.a, a);
    c = mix(cam, col, clamp(a, 0.0, 1.0));
  }
  if (!showOriginal) c = grade(c);
  if (uView == 2 && abs(vUv.x - 0.5) < 0.0015) c = vec3(1.0);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) c = vec3(0.0);
  outColor = vec4(c, 1.0);
}`;
