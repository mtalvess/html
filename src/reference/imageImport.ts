/** Aceitação de imagens de referência: pela extensão OU pelo tipo, e confirmada decodificando de verdade. */

const EXT = /\.(jpe?g|jfif|pjpeg|pjp|png|webp|bmp|gif|avif)$/i;
const MIME = /^image\/(jpeg|pjpeg|png|webp|bmp|x-ms-bmp|gif|avif)$/i;
export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
export const ACCEPT_ATTR = 'image/*,.jpg,.jpeg,.jfif,.png,.webp,.bmp,.gif,.avif';

/**
 * O Windows às vezes entrega o arquivo sem tipo (type vazio) ou com tipo genérico;
 * por isso a extensão também vale. HEIC (fotos de iPhone) não é decodificado pelo navegador.
 */
export function looksLikeImage(name: string, type: string): boolean {
  return MIME.test(type) || EXT.test(name) || (type.startsWith('image/') && !/heic|heif|tiff|svg/i.test(type));
}

export function rejectReason(name: string, type: string, size: number): string | null {
  if (/\.(heic|heif)$/i.test(name) || /heic|heif/i.test(type)) {
    return 'Fotos HEIC (iPhone) não são abertas pelo navegador. Converta para JPG e tente de novo.';
  }
  if (!looksLikeImage(name, type)) return `Formato não suportado (${type || name.split('.').pop() || 'desconhecido'}). Use JPG, PNG, WEBP, BMP ou GIF.`;
  if (size > MAX_IMAGE_BYTES) return 'Arquivo maior que 25 MB.';
  if (size === 0) return 'Arquivo vazio.';
  return null;
}

/** Valida e decodifica (prova real de que a imagem abre). */
export async function checkImageFile(f: File): Promise<string | null> {
  const reason = rejectReason(f.name, f.type, f.size);
  if (reason) return reason;
  try {
    const bmp = await createImageBitmap(f);
    const ok = bmp.width > 0 && bmp.height > 0;
    bmp.close();
    return ok ? null : 'Imagem sem conteúdo.';
  } catch {
    return 'Não foi possível abrir esta imagem (arquivo corrompido ou formato não suportado).';
  }
}

/** Extrai arquivos de um arrastar/colar; também pega itens que o navegador expõe só como "items". */
export function filesFromTransfer(dt: DataTransfer | null): File[] {
  if (!dt) return [];
  const out: File[] = Array.from(dt.files ?? []);
  if (!out.length && dt.items) {
    for (const it of Array.from(dt.items)) {
      if (it.kind === 'file') {
        const f = it.getAsFile();
        if (f) out.push(f);
      }
    }
  }
  return out;
}

/** O usuário arrastou uma imagem de um site (sem arquivo)? */
export function isWebImageDrag(dt: DataTransfer | null): boolean {
  return !!dt && !dt.files?.length && Array.from(dt.types ?? []).some((t) => t === 'text/uri-list' || t === 'text/html');
}
