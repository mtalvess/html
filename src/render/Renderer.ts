import { FaceLandmarker } from '@mediapipe/tasks-vision';
import type { QualitySettings, TransformMode, ViewMode } from '../core/settings';
import type { RuntimeParams } from '../performance/Governor';
import type { ReferenceMesh } from '../transform/referenceMesh';
import { MESH_POINTS } from '../transform/referenceMesh';
import { program, target, texture, type Program, type Target } from './gl';
import { FINAL_FS, LINES_FS, LINES_VS, MESH_MASK_FS, MESH_REF_FS, MESH_VS, QUAD_VS } from './shaders';

export const EFFECT_IDS = ['neon', 'cartoon', 'holograma', 'pixel'] as const;
export type EffectId = (typeof EFFECT_IDS)[number];

export interface ColorStatsGL {
  mean: [number, number, number];
  std: [number, number, number];
  luma: number;
}

export interface RenderInput {
  video: HTMLVideoElement;
  landmarks: Float32Array | null;
  presence: number;
  mode: TransformMode;
  effect: EffectId;
  avatarCanvas: HTMLCanvasElement | null;
  maskCanvas: HTMLCanvasElement;
  maskVersion: number;
  view: ViewMode;
  quality: QualitySettings;
  intensity: number;
  occlusionStrength: number;
  keepLiveEyes: boolean;
  keepLiveMouth: boolean;
  mirror: boolean;
  zoom: number;
  panX: number;
  panY: number;
  params: RuntimeParams;
  live: ColorStatsGL | null;
  ambient: [number, number, number];
  time: number;
}

interface RefState {
  tex: WebGLTexture;
  mesh: ReferenceMesh;
  stats: ColorStatsGL;
}

/**
 * Compositor WebGL2. Desenha a camada transformada em um FBO no espaço do quadro e
 * mistura com o vídeo original usando a máscara de oclusão. Trata perda de contexto
 * da GPU (o pipeline mostra o vídeo original enquanto o contexto é restaurado).
 */
export class Renderer {
  readonly canvas: HTMLCanvasElement;
  gl!: WebGL2RenderingContext;
  lost = false;
  ready = false;
  error: string | null = null;
  private pMeshRef!: Program;
  private pMeshMask!: Program;
  private pLines!: Program;
  private pFinal!: Program;
  private vaoMesh!: WebGLVertexArrayObject;
  private vaoQuad!: WebGLVertexArrayObject;
  private vaoLines!: WebGLVertexArrayObject;
  private bufPos!: WebGLBuffer;
  private bufUv!: WebGLBuffer;
  private bufAlpha!: WebGLBuffer;
  private bufIdx!: WebGLBuffer;
  private bufLineIdx!: WebGLBuffer;
  private lineCount = 0;
  private camTex!: WebGLTexture;
  private maskTex!: WebGLTexture;
  private avatarTex!: WebGLTexture;
  private layer: Target | undefined;
  private lines: Target | undefined;
  private ref: RefState | null = null;
  private refSource: { image: TexImageSource; mesh: ReferenceMesh; stats: ColorStatsGL } | null = null;
  private genericMesh: ReferenceMesh | null = null;
  private uploadedMaskVersion = -1;
  private posData = new Float32Array(MESH_POINTS * 2);
  private idxKey = '';
  private idxCount = 0;
  gpuInfo = '';
  get isSoftwareGpu(): boolean {
    return /swiftshader|llvmpipe|softpipe|software|microsoft basic render/i.test(this.gpuInfo);
  }
  onContextChange?: (lost: boolean) => void;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
      this.ready = false;
      this.onContextChange?.(true);
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.lost = false;
      this.init();
      if (this.refSource) this.setReference(this.refSource.image, this.refSource.mesh, this.refSource.stats);
      this.onContextChange?.(false);
    });
    this.init();
  }

  private init(): void {
    const gl = this.canvas.getContext('webgl2', { premultipliedAlpha: false, antialias: false, preserveDrawingBuffer: false, alpha: false });
    if (!gl) {
      this.error = 'WebGL2 indisponível: a transformação não pode ser desenhada neste navegador.';
      return;
    }
    this.gl = gl;
    try {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      this.gpuInfo = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
      this.pMeshRef = program(gl, MESH_VS, MESH_REF_FS);
      this.pMeshMask = program(gl, MESH_VS, MESH_MASK_FS);
      this.pLines = program(gl, LINES_VS, LINES_FS);
      this.pFinal = program(gl, QUAD_VS, FINAL_FS);
      this.camTex = texture(gl, true);
      this.maskTex = texture(gl);
      this.avatarTex = texture(gl);
      this.layer = undefined;
      this.lines = undefined;
      this.ref = null;
      this.uploadedMaskVersion = -1;

      // Quadrado de tela cheia
      this.vaoQuad = gl.createVertexArray()!;
      gl.bindVertexArray(this.vaoQuad);
      const q = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, q);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const locQ = gl.getAttribLocation(this.pFinal.prog, 'aPos');
      gl.enableVertexAttribArray(locQ);
      gl.vertexAttribPointer(locQ, 2, gl.FLOAT, false, 0, 0);

      // Malha facial (posições dinâmicas, UV e alfa por referência)
      this.vaoMesh = gl.createVertexArray()!;
      gl.bindVertexArray(this.vaoMesh);
      this.bufPos = gl.createBuffer()!;
      this.bufUv = gl.createBuffer()!;
      this.bufAlpha = gl.createBuffer()!;
      this.bufIdx = gl.createBuffer()!;
      const bind = (buf: WebGLBuffer, name: string, size: number, data: Float32Array) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
        for (const p of [this.pMeshRef, this.pMeshMask]) {
          const loc = gl.getAttribLocation(p.prog, name);
          if (loc >= 0) {
            gl.enableVertexAttribArray(loc);
            gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
          }
        }
      };
      bind(this.bufPos, 'aPos', 2, this.posData);
      bind(this.bufUv, 'aUv', 2, new Float32Array(MESH_POINTS * 2));
      bind(this.bufAlpha, 'aAlpha', 1, new Float32Array(MESH_POINTS).fill(1));
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.bufIdx);

      // Linhas da tesselação (efeito neon)
      this.vaoLines = gl.createVertexArray()!;
      gl.bindVertexArray(this.vaoLines);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bufPos);
      const locL = gl.getAttribLocation(this.pLines.prog, 'aPos');
      gl.enableVertexAttribArray(locL);
      gl.vertexAttribPointer(locL, 2, gl.FLOAT, false, 0, 0);
      const conn = FaceLandmarker.FACE_LANDMARKS_TESSELATION;
      const li = new Uint16Array(conn.length * 2);
      conn.forEach((c, i) => {
        li[i * 2] = c.start;
        li[i * 2 + 1] = c.end;
      });
      this.bufLineIdx = gl.createBuffer()!;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.bufLineIdx);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, li, gl.STATIC_DRAW);
      this.lineCount = li.length;
      gl.bindVertexArray(null);
      this.ready = true;
      this.error = null;
    } catch (e) {
      this.error = (e as Error).message;
      this.ready = false;
    }
  }

  setReference(image: TexImageSource, mesh: ReferenceMesh, stats: ColorStatsGL): void {
    this.refSource = { image, mesh, stats };
    if (!this.ready) return;
    const gl = this.gl;
    const tex = this.ref?.tex ?? texture(gl, true);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.ref = { tex, mesh, stats };
    this.idxKey = '';
  }

  clearReference(): void {
    if (this.ref && this.ready) this.gl.deleteTexture(this.ref.tex);
    this.ref = null;
    this.refSource = null;
    this.idxKey = '';
  }

  get hasReference(): boolean {
    return !!this.ref;
  }

  setGenericMesh(mesh: ReferenceMesh): void {
    this.genericMesh = mesh;
    this.idxKey = '';
  }
  get hasGenericMesh(): boolean {
    return !!this.genericMesh;
  }

  private uploadMesh(mesh: ReferenceMesh, eyes: boolean, mouth: boolean): void {
    const key = `${mesh === this.ref?.mesh ? 'r' : 'g'}${eyes ? 1 : 0}${mouth ? 1 : 0}${mesh.indices.length}`;
    if (key === this.idxKey) return;
    const gl = this.gl;
    const idx = new Uint16Array(mesh.indices.length + (eyes ? mesh.eyeIndices.length : 0) + (mouth ? mesh.mouthIndices.length : 0));
    idx.set(mesh.indices, 0);
    let o = mesh.indices.length;
    if (eyes) {
      idx.set(mesh.eyeIndices, o);
      o += mesh.eyeIndices.length;
    }
    if (mouth) idx.set(mesh.mouthIndices, o);
    gl.bindVertexArray(this.vaoMesh);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.bufIdx);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufUv);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.uvs, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufAlpha);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.alpha, gl.DYNAMIC_DRAW);
    gl.bindVertexArray(null);
    this.idxCount = idx.length;
    this.idxKey = key;
  }

  /** Retorna o tempo de CPU gasto em submissão de comandos (ms). */
  render(inp: RenderInput): void {
    if (!this.ready || this.lost) return;
    const gl = this.gl;
    const vw = inp.video.videoWidth;
    const vh = inp.video.videoHeight;
    if (!vw || !vh) return;
    const w = Math.max(2, Math.round(vw * inp.params.renderScale));
    const h = Math.max(2, Math.round(vh * inp.params.renderScale));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }

    // Vídeo → textura com mipmaps (os mipmaps alimentam a transferência de luz)
    gl.bindTexture(gl.TEXTURE_2D, this.camTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, inp.video);
    // Mipmaps só quando a transferência de luz precisa deles; sem mipmaps o filtro tem de ser LINEAR,
    // senão a textura fica "incompleta" e o vídeo é amostrado como preto.
    const wantMips = inp.mode === 'reference';
    if (wantMips) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, wantMips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);

    if (this.uploadedMaskVersion !== inp.maskVersion) {
      gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, inp.maskCanvas);
      this.uploadedMaskVersion = inp.maskVersion;
    }

    const layerAlpha = inp.view === 'original' ? 0 : inp.intensity * inp.presence;
    let layerTex: WebGLTexture = this.avatarTex;
    const lm = inp.landmarks;
    const doLayer = layerAlpha > 0.001 && !!lm;

    if (doLayer && lm) {
      for (let i = 0; i < MESH_POINTS; i++) {
        this.posData[i * 2] = lm[i * 3];
        this.posData[i * 2 + 1] = lm[i * 3 + 1];
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bufPos);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.posData);
    }

    if (doLayer && inp.mode === 'avatar' && inp.avatarCanvas) {
      gl.bindTexture(gl.TEXTURE_2D, this.avatarTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, inp.avatarCanvas);
      layerTex = this.avatarTex;
    } else if (doLayer && inp.mode === 'reference' && this.ref) {
      this.layer = target(gl, w, h, this.layer);
      this.uploadMesh(this.ref.mesh, !inp.keepLiveEyes, !inp.keepLiveMouth);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.layer.fbo);
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const p = this.pMeshRef;
      gl.useProgram(p.prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.ref.tex);
      gl.uniform1i(p.u.uRef, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.camTex);
      gl.uniform1i(p.u.uCam, 1);
      const live = inp.live ?? this.ref.stats;
      gl.uniform3fv(p.u.uRefMean, this.ref.stats.mean);
      gl.uniform3fv(p.u.uRefStd, this.ref.stats.std);
      gl.uniform3fv(p.u.uLiveMean, live.mean);
      gl.uniform3fv(p.u.uLiveStd, live.std);
      gl.uniform1f(p.u.uColorMatch, inp.live ? inp.quality.colorMatch : 0);
      gl.uniform1f(p.u.uLightMatch, inp.live ? inp.quality.lightMatch : 0);
      gl.uniform1f(p.u.uShadows, inp.quality.shadows);
      gl.uniform1f(p.u.uLiveLuma, live.luma);
      gl.uniform1f(p.u.uRefLumaAt, this.ref.stats.luma);
      gl.bindVertexArray(this.vaoMesh);
      gl.drawElements(gl.TRIANGLES, this.idxCount, gl.UNSIGNED_SHORT, 0);
      layerTex = this.layer.tex;
    } else if (doLayer && inp.mode === 'effect' && this.genericMesh) {
      this.layer = target(gl, w, h, this.layer);
      this.uploadMesh(this.genericMesh, true, !inp.keepLiveMouth);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.layer.fbo);
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(this.pMeshMask.prog);
      gl.bindVertexArray(this.vaoMesh);
      gl.drawElements(gl.TRIANGLES, this.idxCount, gl.UNSIGNED_SHORT, 0);
      layerTex = this.layer.tex;
      if (inp.effect === 'neon') {
        this.lines = target(gl, w, h, this.lines);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.lines.fbo);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(this.pLines.prog);
        const hue = inp.time * 0.15;
        gl.uniform4f(this.pLines.u.uColor, 0.5 + 0.5 * Math.sin(hue), 0.5 + 0.5 * Math.sin(hue + 2.1), 0.5 + 0.5 * Math.sin(hue + 4.2), 1);
        gl.bindVertexArray(this.vaoLines);
        gl.drawElements(gl.LINES, this.lineCount, gl.UNSIGNED_SHORT, 0);
      }
    }

    // Passo final para a tela
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    const p = this.pFinal;
    gl.useProgram(p.prog);
    const tex = [this.camTex, layerTex, this.maskTex, this.lines?.tex ?? this.maskTex];
    ['uCam', 'uLayer', 'uMask', 'uLines'].forEach((name, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, tex[i]);
      gl.uniform1i(p.u[name], i);
    });
    const q = inp.quality;
    const post = inp.params.postFx === 'full' ? 2 : inp.params.postFx === 'light' ? 1 : 0;
    gl.uniform2f(p.u.uTexel, 1 / vw, 1 / vh);
    gl.uniform1f(p.u.uMirror, inp.mirror ? 1 : 0);
    gl.uniform1f(p.u.uZoom, inp.zoom);
    const maxPan = 0.5 - 0.5 / inp.zoom;
    gl.uniform2f(p.u.uPan, inp.panX * maxPan * (inp.mirror ? -1 : 1), inp.panY * maxPan);
    gl.uniform1i(p.u.uView, inp.view === 'transformed' ? 0 : inp.view === 'original' ? 1 : 2);
    gl.uniform1i(p.u.uMode, inp.mode === 'avatar' ? 0 : inp.mode === 'reference' ? 1 : 2);
    gl.uniform1i(p.u.uEffect, Math.max(0, (EFFECT_IDS as readonly string[]).indexOf(inp.effect)));
    gl.uniform1f(p.u.uAlpha, doLayer && (inp.mode !== 'reference' || this.ref) && (inp.mode !== 'effect' || this.genericMesh) ? layerAlpha : 0);
    gl.uniform1f(p.u.uEdge, q.edgeSoftness);
    gl.uniform1f(p.u.uOccStrength, inp.occlusionStrength);
    gl.uniform1f(p.u.uTime, inp.time);
    gl.uniform3fv(p.u.uAmbient, inp.ambient);
    gl.uniform1f(p.u.uLightMatch, q.lightMatch);
    gl.uniform1i(p.u.uPost, post);
    gl.uniform1f(p.u.uExposure, q.exposure);
    gl.uniform1f(p.u.uContrast, q.contrast);
    gl.uniform1f(p.u.uBrightness, q.brightness);
    gl.uniform1f(p.u.uTemperature, q.temperature);
    gl.uniform1f(p.u.uSaturation, q.saturation);
    gl.uniform1f(p.u.uSharpen, post ? q.sharpen : 0);
    gl.uniform1f(p.u.uDenoise, q.denoise);
    gl.bindVertexArray(this.vaoQuad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }

  /** Força uma perda de contexto (teste de recuperação). */
  simulateContextLoss(): boolean {
    const ext = this.gl?.getExtension('WEBGL_lose_context');
    if (!ext) return false;
    ext.loseContext();
    setTimeout(() => ext.restoreContext(), 600);
    return true;
  }
}
