/** Identificação de formato de arquivos de modelo por assinatura binária (não pela extensão). */

export type ModelFormat = 'mediapipe-task' | 'tflite' | 'onnx' | 'desconhecido';
export type ModelSlot = 'face' | 'hand' | 'segmenter';

export interface FormatInfo {
  format: ModelFormat;
  executable: boolean; // há executor para este formato nesta versão?
  detail: string;
}

function ascii(bytes: Uint8Array, start: number, len: number): string {
  let s = '';
  for (let i = start; i < Math.min(bytes.length, start + len); i++) s += String.fromCharCode(bytes[i]);
  return s;
}

/** Lista os nomes de arquivos dentro de um ZIP lendo os cabeçalhos locais (sem descompactar). */
export function zipEntryNames(bytes: Uint8Array, max = 64): string[] {
  const names: string[] = [];
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let off = 0;
  while (off + 30 <= bytes.length && names.length < max) {
    if (dv.getUint32(off, true) !== 0x04034b50) break;
    const flags = dv.getUint16(off + 6, true);
    const compSize = dv.getUint32(off + 18, true);
    const nameLen = dv.getUint16(off + 26, true);
    const extraLen = dv.getUint16(off + 28, true);
    names.push(ascii(bytes, off + 30, nameLen));
    if (flags & 0x08) break; // tamanho só no descritor de dados: interrompe a varredura com segurança
    off += 30 + nameLen + extraLen + compSize;
  }
  return names;
}

export function detectModelFormat(bytes: Uint8Array, fileName = ''): FormatInfo {
  if (bytes.length >= 8 && ascii(bytes, 4, 4) === 'TFL3') {
    return { format: 'tflite', executable: true, detail: 'Modelo TensorFlow Lite (identificador TFL3).' };
  }
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    const names = zipEntryNames(bytes);
    const tfl = names.filter((n) => n.endsWith('.tflite'));
    if (tfl.length) {
      return { format: 'mediapipe-task', executable: true, detail: `Pacote MediaPipe com ${tfl.length} modelo(s): ${tfl.join(', ')}` };
    }
    return { format: 'desconhecido', executable: false, detail: 'Arquivo ZIP sem modelos .tflite: não é um pacote MediaPipe.' };
  }
  // ONNX é protobuf (ModelProto): o campo 1 (ir_version, varint) começa com 0x08.
  if (/\.onnx$/i.test(fileName) && bytes[0] === 0x08) {
    return {
      format: 'onnx',
      executable: false,
      detail: 'Modelo ONNX reconhecido. Esta versão não inclui executor ONNX (ver docs/ARQUITETURA.md §7).',
    };
  }
  return { format: 'desconhecido', executable: false, detail: 'Formato não reconhecido. Use .task (MediaPipe) ou .tflite.' };
}

export async function sha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  const buf = data instanceof Uint8Array ? data : new Uint8Array(data);
  const digest = await crypto.subtle.digest('SHA-256', buf as unknown as ArrayBuffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
