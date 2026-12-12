import { createHash } from 'node:crypto';
import sharp from 'sharp';
import type { R2Settings } from '../r2-storage';
import { signedR2Request } from '../r2-signing';
import { rankRentMedia } from '../rank-rent/media';

const { R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, AD507_RANK_RENT_R2_TEST_BUCKET } = process.env;
const settings: R2Settings | null =
  R2_ACCOUNT_ID && /^[a-f0-9]{32}$/i.test(R2_ACCOUNT_ID) && R2_BUCKET && /^[a-z0-9-]{3,63}$/.test(R2_BUCKET) &&
  R2_BUCKET !== 'direcciones507-media' && R2_BUCKET === AD507_RANK_RENT_R2_TEST_BUCKET && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY
    ? { accountId: R2_ACCOUNT_ID, bucket: R2_BUCKET, accessKeyId: R2_ACCESS_KEY_ID,
        secretAccessKey: R2_SECRET_ACCESS_KEY, configurationVerified: true }
    : null;
if (!settings) {
  console.error('R2 de pruebas: faltan las variables del Core vinculadas a un bucket aislado aprobado.');
  process.exitCode = 2;
} else if (!process.argv.includes('--run-isolated')) {
  console.error('Usa --run-isolated para efectuar escrituras y borrados únicamente en el prefijo de prueba.');
  process.exitCode = 2;
} else {
  const page = crypto.randomUUID(), owner = crypto.randomUUID();
  const media = rankRentMedia(settings, fetch, 'testing');
  const keys = new Set<string>();
  const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
  try {
    for (const [role, color] of [['logo', '#2c6654'], ['photo', '#765da2']]) {
      const png = await sharp({ create: { width: 32, height: 32, channels: 3, background: color } }).png().toBuffer();
      const req = new Request('https://direcciones.lat/', {
        method: 'POST', headers: { 'content-type': 'image/png' }, body: new Uint8Array(png),
      });
      let expected = '';
      await media.upload(req, page, owner, async hash => {
        expected = hash;
        keys.add('rank-rent/testing/' + page + '/' + owner + '/' + hash + '.webp');
      });
      const actual = await media.read(page, owner, expected);
      if (digest(actual) !== expected) throw Error('R2_CHECKSUM_MISMATCH_' + role);
      console.log(role + ': escritura y lectura R2 verificadas por SHA-256');
    }
    if (keys.size !== 2) throw Error('R2_EXPECTED_TWO_OBJECTS');
  } catch {
    console.error('Falló la validación R2 de escritura, lectura o integridad.');
    process.exitCode = 1;
  } finally {
    for (const key of keys) {
      try {
        const send = (method: 'DELETE' | 'GET') => {
          const signed = signedR2Request(settings, method, key, new Uint8Array(), 'image/webp');
          return fetch(signed.url, { method, headers: signed.headers, redirect: 'error', signal: AbortSignal.timeout(15_000) });
        };
        const deletion = await send('DELETE');
        await deletion.body?.cancel();
        if (!deletion.ok && deletion.status !== 404) throw Error('DELETE_FAILED');
        const verification = await send('GET');
        await verification.body?.cancel();
        if (verification.status !== 404) throw Error('DELETE_UNVERIFIED');
        console.log('Objeto de prueba retirado y ausencia verificada.');
      } catch {
        console.error('Limpieza R2 pendiente para el objeto aislado ' + key);
        process.exitCode = 1;
      }
    }
  }
}
