import { createHash } from 'node:crypto';
import { MAX_IMAGE_BYTES, optimizeRequestImage } from '../image-processing';
import { signedR2Request } from '../r2-signing';
import type { R2Settings } from '../r2-storage';
import { RankRentError } from './model';

const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const mediaPath = '/rank-rent/media/';
const id = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
export const mediaRoute = new RegExp('^' + mediaPath + '(' + id + ')/(' + id + ')/([a-f0-9]{64})\\.webp$');

async function bytes(stream: ReadableStream<Uint8Array> | null) {
  if (!stream) throw new RankRentError('Imagen no disponible.');
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.length;
      if (size > MAX_IMAGE_BYTES) {
        await reader.cancel();
        throw new RankRentError('La imagen supera 8 MB.', 413);
      }
      parts.push(next.value);
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(parts);
}

export function rankRentMedia(settings: R2Settings, http: typeof fetch = fetch, scope: 'testing' | null = null) {
  const key = (page: string, actor: string, hash: string) => 'rank-rent/' + (scope ? scope + '/' : '') + page + '/' + actor + '/' + hash + '.webp';
  async function transfer(method: 'PUT' | 'GET', path: string, payload = new Uint8Array()) {
    try {
      const signed = signedR2Request(settings, method, path, payload, 'image/webp');
      const response = await http(signed.url, {
        method, headers: signed.headers, body: method === 'PUT' ? Buffer.from(payload) : undefined,
        redirect: 'error', signal: AbortSignal.timeout(20_000),
      });
      if (response.ok) return response;
      await response.body?.cancel();
      if (method === 'GET' && response.status === 404) throw new RankRentError('Imagen no encontrada.', 404);
    } catch (error) {
      if (error instanceof RankRentError) throw error;
    }
    throw new RankRentError('Almacenamiento de imágenes no disponible.', 503);
  }
  return {
    async upload(req: Request, page: string, actor: string, reserve: (hash: string) => Promise<void>) {
      const mime = req.headers.get('content-type')?.split(';')[0] ?? '';
      if (!imageTypes.has(mime)) throw new RankRentError('Selecciona una imagen JPG, PNG o WebP.', 415);
      if (Number(req.headers.get('content-length')) > MAX_IMAGE_BYTES) throw new RankRentError('La imagen supera 8 MB.', 413);
      const raw = await bytes(req.body);
      const image = await optimizeRequestImage(raw, mime).catch(() => { throw new RankRentError('La imagen no es válida.'); });
      const hash = createHash('sha256').update(image.bytes).digest('hex');
      await reserve(hash);
      const response = await transfer('PUT', key(page, actor, hash), new Uint8Array(image.bytes));
      await response.body?.cancel();
      return mediaPath + page + '/' + actor + '/' + hash + '.webp';
    },
    async read(page: string, actor: string, hash: string) {
      const response = await transfer('GET', key(page, actor, hash));
      if (response.headers.get('content-type')?.split(';')[0] !== 'image/webp' ||
          Number(response.headers.get('content-length')) > MAX_IMAGE_BYTES) {
        await response.body?.cancel();
        throw new RankRentError('Imagen no válida.', 502);
      }
      return bytes(response.body);
    },
  };
}
