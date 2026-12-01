import { BROW_A, BROW_B, EYE_A, EYE_B, FACE_OVAL, LM } from '../tracking/faceGeometry';
import type { FaceFrame } from '../tracking/trackers';

export interface AvatarDef {
  id: string;
  name: string;
  description: string;
}

export const AVATARS: AvatarDef[] = [
  { id: 'robo', name: 'Robô', description: 'Cabeça metálica com olhos de LED que seguem seu olhar e boca-equalizador.' },
  { id: 'felino', name: 'Felino', description: 'Personagem felino com orelhas, bigodes e pupilas que acompanham os olhos.' },
  { id: 'alien', name: 'Alien', description: 'Rosto alienígena com olhos grandes que piscam com você.' },
  { id: 'mascara', name: 'Máscara veneziana', description: 'Cobre só a região dos olhos; o resto do rosto continua real.' },
];

interface V {
  x: number;
  y: number;
}

/** Geometria do rosto em pixels, recalculada a cada quadro a partir dos landmarks. */
interface Rig {
  P: (i: number) => V;
  center: V;
  u: V; // eixo horizontal do rosto (linha dos olhos)
  v: V; // eixo vertical do rosto (para baixo)
  roll: number;
  faceW: number;
  faceH: number;
  yaw: number; // -1..1
  blend: (name: string) => number;
}

function rig(face: FaceFrame, w: number, h: number): Rig {
  const lm = face.landmarks;
  const P = (i: number): V => ({ x: lm[i * 3] * w, y: lm[i * 3 + 1] * h });
  const a = P(LM.eyeAOuter);
  const b = P(LM.eyeBOuter);
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
  const v = { x: -u.y, y: u.x };
  const top = P(LM.forehead);
  const chin = P(LM.chin);
  const sa = P(LM.sideA);
  const sb = P(LM.sideB);
  return {
    P,
    center: { x: (top.x + chin.x) / 2, y: (top.y + chin.y) / 2 },
    u,
    v,
    roll: Math.atan2(u.y, u.x),
    faceW: Math.hypot(sb.x - sa.x, sb.y - sa.y),
    faceH: Math.hypot(chin.x - top.x, chin.y - top.y),
    yaw: Math.max(-1, Math.min(1, face.pose.yaw / 60)),
    blend: (n) => face.blend[n] ?? 0,
  };
}

const add = (p: V, d: V, k: number): V => ({ x: p.x + d.x * k, y: p.y + d.y * k });
const mid = (a: V, b: V): V => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const dist = (a: V, b: V) => Math.hypot(a.x - b.x, a.y - b.y);

function centroid(r: Rig, idx: number[]): V {
  let x = 0;
  let y = 0;
  for (const i of idx) {
    const p = r.P(i);
    x += p.x;
    y += p.y;
  }
  return { x: x / idx.length, y: y / idx.length };
}

/** Contorno do rosto expandido a partir do centro (a cabeça do avatar é maior que o rosto). */
function headPath(ctx: CanvasRenderingContext2D, r: Rig, scale: number, lift = 0): void {
  const c = add(r.center, r.v, -lift * r.faceH);
  ctx.beginPath();
  FACE_OVAL.forEach((i, k) => {
    const p = r.P(i);
    const q = { x: c.x + (p.x - r.center.x) * scale, y: c.y + (p.y - r.center.y) * scale };
    if (k === 0) ctx.moveTo(q.x, q.y);
    else ctx.lineTo(q.x, q.y);
  });
  ctx.closePath();
}

/** Olho: centro, largura, abertura (0 fechado .. 1 aberto) e posição da íris. */
function eyeInfo(r: Rig, contour: number[], outer: number, inner: number, iris: number, blinkName: string, wideName: string) {
  const c = centroid(r, contour);
  const width = dist(r.P(outer), r.P(inner));
  const open = Math.max(0, Math.min(1.3, 1 - r.blend(blinkName) * 1.15 + r.blend(wideName) * 0.3));
  const ir = r.P(iris);
  // deslocamento da íris relativo ao centro, no referencial do rosto (−1..1)
  const dx = ((ir.x - c.x) * r.u.x + (ir.y - c.y) * r.u.y) / (width * 0.5);
  const dy = ((ir.x - c.x) * r.v.x + (ir.y - c.y) * r.v.y) / (width * 0.35);
  return { c, width, open, gaze: { x: Math.max(-1, Math.min(1, dx)), y: Math.max(-1, Math.min(1, dy)) } };
}

function eyes(r: Rig) {
  // Blendshapes "Left/Right" referem-se à pessoa: o olho esquerdo dela é EYE_B (lado direito da imagem).
  return {
    a: eyeInfo(r, EYE_A, LM.eyeAOuter, LM.eyeAInner, LM.irisA, 'eyeBlinkRight', 'eyeWideRight'),
    b: eyeInfo(r, EYE_B, LM.eyeBOuter, LM.eyeBInner, LM.irisB, 'eyeBlinkLeft', 'eyeWideLeft'),
  };
}

function mouth(r: Rig) {
  const ma = r.P(LM.mouthA);
  const mb = r.P(LM.mouthB);
  const top = r.P(LM.lipTop);
  const bot = r.P(LM.lipBottom);
  return {
    c: mid(mid(ma, mb), mid(top, bot)),
    width: dist(ma, mb),
    open: Math.max(dist(top, bot) / r.faceH, r.blend('jawOpen') * 0.12),
    smile: (r.blend('mouthSmileLeft') + r.blend('mouthSmileRight')) / 2,
    pucker: r.blend('mouthPucker'),
  };
}

function withFrame(ctx: CanvasRenderingContext2D, at: V, roll: number, fn: () => void): void {
  ctx.save();
  ctx.translate(at.x, at.y);
  ctx.rotate(roll);
  fn();
  ctx.restore();
}

function shadow(ctx: CanvasRenderingContext2D, r: Rig, strength: number): void {
  ctx.shadowColor = `rgba(0,0,0,${0.45 * strength})`;
  ctx.shadowBlur = r.faceW * 0.12;
  ctx.shadowOffsetX = r.v.x * r.faceH * 0.04;
  ctx.shadowOffsetY = r.v.y * r.faceH * 0.06;
}
function noShadow(ctx: CanvasRenderingContext2D): void {
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
}

/** Gradiente de volume: o lado para onde a cabeça vira recebe sombra. */
function volumeGradient(ctx: CanvasRenderingContext2D, r: Rig, light: string, dark: string): CanvasGradient {
  const k = r.faceW * 0.7;
  const shift = r.yaw * 0.35;
  const g = ctx.createLinearGradient(r.center.x - r.u.x * k, r.center.y - r.u.y * k, r.center.x + r.u.x * k, r.center.y + r.u.y * k);
  g.addColorStop(0, shift > 0 ? dark : light);
  g.addColorStop(Math.max(0.05, Math.min(0.95, 0.5 - shift)), light);
  g.addColorStop(1, shift < 0 ? dark : light);
  return g;
}

function drawRobo(ctx: CanvasRenderingContext2D, r: Rig, shadowK: number, t: number): void {
  shadow(ctx, r, shadowK);
  headPath(ctx, r, 1.22, 0.04);
  ctx.fillStyle = volumeGradient(ctx, r, '#c9d2dc', '#5b6672');
  ctx.fill();
  noShadow(ctx);
  ctx.lineWidth = r.faceW * 0.02;
  ctx.strokeStyle = '#3a434d';
  ctx.stroke();
  // antena
  const top = add(r.P(LM.forehead), r.v, -r.faceH * 0.22);
  const tip = add(top, r.v, -r.faceH * 0.18);
  ctx.beginPath();
  ctx.moveTo(top.x, top.y);
  ctx.lineTo(tip.x, tip.y);
  ctx.stroke();
  ctx.beginPath();
  ctx.fillStyle = `hsl(${(t * 60) % 360} 90% 60%)`;
  ctx.arc(tip.x, tip.y, r.faceW * 0.05, 0, Math.PI * 2);
  ctx.fill();
  // parafusos laterais
  for (const side of [-1, 1]) {
    const p = add(r.center, r.u, side * r.faceW * 0.66);
    ctx.beginPath();
    ctx.fillStyle = '#8994a0';
    ctx.arc(p.x, p.y, r.faceW * 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  // olhos LED (abertura e olhar reais)
  const e = eyes(r);
  for (const eye of [e.a, e.b]) {
    withFrame(ctx, eye.c, r.roll, () => {
      const ew = eye.width * 0.75;
      const eh = Math.max(eye.width * 0.06, eye.width * 0.55 * eye.open);
      ctx.fillStyle = '#0d1b24';
      ctx.beginPath();
      ctx.roundRect(-ew, -eh, ew * 2, eh * 2, eh);
      ctx.fill();
      ctx.shadowColor = '#4ff3ff';
      ctx.shadowBlur = eye.width * 0.5;
      ctx.fillStyle = '#7ff8ff';
      ctx.beginPath();
      ctx.ellipse(eye.gaze.x * ew * 0.55, eye.gaze.y * eh * 0.4, eye.width * 0.22, Math.min(eh * 0.8, eye.width * 0.22), 0, 0, Math.PI * 2);
      ctx.fill();
      noShadow(ctx);
    });
  }
  // sobrancelhas como placas
  for (const [idx, up] of [[BROW_A, 'browOuterUpRight'], [BROW_B, 'browOuterUpLeft']] as const) {
    const c = centroid(r, idx as unknown as number[]);
    const lift = (r.blend('browInnerUp') + r.blend(up)) * r.faceH * 0.04;
    const p = add(c, r.v, -lift);
    withFrame(ctx, p, r.roll, () => {
      ctx.fillStyle = '#39424c';
      ctx.fillRect(-r.faceW * 0.13, -r.faceH * 0.012, r.faceW * 0.26, r.faceH * 0.03);
    });
  }
  // boca equalizador
  const m = mouth(r);
  withFrame(ctx, m.c, r.roll, () => {
    const bw = m.width * 1.1;
    const bh = r.faceH * (0.05 + m.open * 1.4);
    ctx.fillStyle = '#0d1b24';
    ctx.beginPath();
    ctx.roundRect(-bw / 2, -bh / 2, bw, bh, bh * 0.2);
    ctx.fill();
    const bars = 7;
    for (let i = 0; i < bars; i++) {
      const k = Math.sin(t * 9 + i * 1.7) * 0.25 + 0.75;
      const hh = bh * 0.8 * Math.max(0.15, (m.open * 6 + 0.12) * k);
      const x = -bw / 2 + (bw / bars) * (i + 0.2);
      ctx.fillStyle = `hsl(${180 + i * 12} 90% ${55 + m.smile * 20}%)`;
      ctx.fillRect(x, -Math.min(hh, bh * 0.8) / 2, (bw / bars) * 0.6, Math.min(hh, bh * 0.8));
    }
  });
}

function drawFelino(ctx: CanvasRenderingContext2D, r: Rig, shadowK: number): void {
  // orelhas (desenhadas antes da cabeça)
  for (const side of [-1, 1]) {
    const base = add(add(r.center, r.v, -r.faceH * 0.42), r.u, side * r.faceW * 0.33);
    const tip = add(add(base, r.v, -r.faceH * 0.42), r.u, side * r.faceW * 0.12);
    const b1 = add(base, r.u, -r.faceW * 0.2);
    const b2 = add(base, r.u, r.faceW * 0.2);
    ctx.beginPath();
    ctx.moveTo(b1.x, b1.y);
    ctx.lineTo(tip.x, tip.y);
    ctx.lineTo(b2.x, b2.y);
    ctx.closePath();
    ctx.fillStyle = '#d9822b';
    ctx.fill();
    const inner = add(tip, r.v, r.faceH * 0.12);
    ctx.beginPath();
    ctx.moveTo(add(base, r.u, -r.faceW * 0.1).x, add(base, r.u, -r.faceW * 0.1).y);
    ctx.lineTo(inner.x, inner.y);
    ctx.lineTo(add(base, r.u, r.faceW * 0.1).x, add(base, r.u, r.faceW * 0.1).y);
    ctx.fillStyle = '#f2b8c6';
    ctx.fill();
  }
  shadow(ctx, r, shadowK);
  headPath(ctx, r, 1.2, 0.02);
  ctx.fillStyle = volumeGradient(ctx, r, '#f0a04b', '#a85a1c');
  ctx.fill();
  noShadow(ctx);
  // focinho
  const nose = r.P(LM.noseTip);
  const m = mouth(r);
  withFrame(ctx, mid(nose, m.c), r.roll, () => {
    ctx.fillStyle = '#fbe3c8';
    ctx.beginPath();
    ctx.ellipse(0, 0, r.faceW * 0.26, r.faceH * (0.16 + m.open * 0.5), 0, 0, Math.PI * 2);
    ctx.fill();
  });
  // olhos com pupila vertical
  const e = eyes(r);
  for (const eye of [e.a, e.b]) {
    withFrame(ctx, eye.c, r.roll, () => {
      const ew = eye.width * 0.62;
      const eh = Math.max(eye.width * 0.04, eye.width * 0.5 * eye.open);
      ctx.fillStyle = '#c8e85a';
      ctx.beginPath();
      ctx.ellipse(0, 0, ew, eh, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.fillStyle = '#111';
      ctx.beginPath();
      ctx.ellipse(eye.gaze.x * ew * 0.45, eye.gaze.y * eh * 0.3, eye.width * 0.09, eh * 0.95, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = '#4a2a0e';
      ctx.lineWidth = eye.width * 0.08;
      ctx.beginPath();
      ctx.ellipse(0, 0, ew, eh, 0, 0, Math.PI * 2);
      ctx.stroke();
    });
  }
  // nariz e bigodes
  withFrame(ctx, nose, r.roll, () => {
    const s = r.faceW * 0.06;
    ctx.fillStyle = '#e46a8a';
    ctx.beginPath();
    ctx.moveTo(-s, -s * 0.5);
    ctx.lineTo(s, -s * 0.5);
    ctx.lineTo(0, s * 0.7);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(60,30,10,0.85)';
    ctx.lineWidth = r.faceW * 0.008;
    for (const side of [-1, 1]) for (let k = -1; k <= 1; k++) {
      ctx.beginPath();
      ctx.moveTo(side * r.faceW * 0.12, s * 1.2 + k * s * 0.6);
      ctx.lineTo(side * r.faceW * 0.55, s * 0.6 + k * s * 1.6 - m.smile * s);
      ctx.stroke();
    }
  });
  // boca
  withFrame(ctx, m.c, r.roll, () => {
    const mw = m.width * 0.45;
    const oh = r.faceH * m.open * 1.2;
    if (oh > r.faceH * 0.02) {
      ctx.fillStyle = '#5a1a22';
      ctx.beginPath();
      ctx.ellipse(0, oh * 0.4, mw * 0.8, oh * 0.6, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = '#4a2a0e';
    ctx.lineWidth = r.faceW * 0.015;
    ctx.beginPath();
    ctx.moveTo(-mw, -m.smile * mw * 0.3);
    ctx.quadraticCurveTo(-mw / 2, mw * 0.4, 0, 0);
    ctx.quadraticCurveTo(mw / 2, mw * 0.4, mw, -m.smile * mw * 0.3);
    ctx.stroke();
  });
}

function drawAlien(ctx: CanvasRenderingContext2D, r: Rig, shadowK: number): void {
  shadow(ctx, r, shadowK);
  headPath(ctx, r, 1.18, 0.08);
  ctx.fillStyle = volumeGradient(ctx, r, '#8fe39a', '#2f7d45');
  ctx.fill();
  noShadow(ctx);
  const e = eyes(r);
  for (const [eye, dir] of [[e.a, -1], [e.b, 1]] as const) {
    withFrame(ctx, eye.c, r.roll + dir * 0.35, () => {
      const ew = eye.width * 0.95;
      const eh = Math.max(eye.width * 0.05, eye.width * 0.55 * eye.open);
      ctx.fillStyle = '#05080a';
      ctx.beginPath();
      ctx.ellipse(0, 0, ew, eh, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath();
      ctx.ellipse(-ew * 0.3 + eye.gaze.x * ew * 0.3, -eh * 0.3, ew * 0.18, Math.min(eh * 0.25, ew * 0.12), 0, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  const m = mouth(r);
  withFrame(ctx, m.c, r.roll, () => {
    const mw = m.width * 0.35;
    ctx.fillStyle = '#1b3a22';
    ctx.beginPath();
    ctx.ellipse(0, 0, mw * (1 - m.pucker * 0.5), Math.max(r.faceH * 0.006, r.faceH * m.open * 0.9), 0, 0, Math.PI * 2);
    ctx.fill();
  });
  const nose = r.P(LM.noseTip);
  for (const side of [-1, 1]) {
    const p = add(nose, r.u, side * r.faceW * 0.03);
    ctx.fillStyle = '#245a33';
    ctx.beginPath();
    ctx.arc(p.x, p.y, r.faceW * 0.012, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawMascara(ctx: CanvasRenderingContext2D, r: Rig, shadowK: number, t: number): void {
  const e = eyes(r);
  const c = mid(e.a.c, e.b.c);
  const span = dist(e.a.c, e.b.c);
  shadow(ctx, r, shadowK * 0.7);
  withFrame(ctx, c, r.roll, () => {
    const w = span * 1.05;
    const h = span * 0.42;
    const g = ctx.createLinearGradient(-w, 0, w, 0);
    g.addColorStop(0, '#5b1a7a');
    g.addColorStop(0.5, '#a43fd1');
    g.addColorStop(1, '#5b1a7a');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-w, -h * 0.2);
    ctx.bezierCurveTo(-w * 0.8, -h * 1.3, -w * 0.15, -h * 0.9, 0, -h * 0.35);
    ctx.bezierCurveTo(w * 0.15, -h * 0.9, w * 0.8, -h * 1.3, w, -h * 0.2);
    ctx.bezierCurveTo(w * 0.85, h * 1.1, w * 0.2, h * 0.9, 0, h * 0.35);
    ctx.bezierCurveTo(-w * 0.2, h * 0.9, -w * 0.85, h * 1.1, -w, -h * 0.2);
    ctx.fill();
    noShadow(ctx);
    ctx.strokeStyle = '#f5d76e';
    ctx.lineWidth = span * 0.03;
    ctx.stroke();
    // brilhos
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + t;
      ctx.fillStyle = `rgba(255,240,180,${0.5 + 0.5 * Math.sin(t * 3 + i)})`;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * w * 0.85, -h * 0.55 + Math.sin(a) * h * 0.15, span * 0.02, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  // furos dos olhos: deixam os olhos reais visíveis
  ctx.globalCompositeOperation = 'destination-out';
  for (const eye of [e.a, e.b]) {
    withFrame(ctx, eye.c, r.roll, () => {
      ctx.beginPath();
      ctx.ellipse(0, 0, eye.width * 0.75, eye.width * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  ctx.globalCompositeOperation = 'source-over';
}

/** Desenha o avatar no canvas (mesmo tamanho/coordenadas do quadro, sem espelhamento). */
export class AvatarRenderer {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d')!;
  }

  draw(face: FaceFrame, avatarId: string, w: number, h: number, shadows: number, t: number): void {
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const ctx = this.ctx;
    ctx.clearRect(0, 0, w, h);
    if (!face.present && face.presence <= 0) return;
    const r = rig(face, w, h);
    ctx.save();
    switch (avatarId) {
      case 'felino':
        drawFelino(ctx, r, shadows);
        break;
      case 'alien':
        drawAlien(ctx, r, shadows);
        break;
      case 'mascara':
        drawMascara(ctx, r, shadows, t);
        break;
      default:
        drawRobo(ctx, r, shadows, t);
    }
    ctx.restore();
  }
}
