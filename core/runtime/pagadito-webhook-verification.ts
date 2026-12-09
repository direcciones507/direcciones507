import { X509Certificate, verify } from 'node:crypto';
import { crc32 } from 'node:zlib';

const rsaSha256 = new Set(['sha256', 'sha256withrsaencryption', 'rsa-sha256']);
export function canVerifyPagaditoSignature(headers: Headers) {
  return rsaSha256.has(headers.get('pagadito-auth-algo')?.toLowerCase() ?? '') &&
    /^[A-Za-z0-9+/]{32,2048}={0,2}$/.test(headers.get('pagadito-signature') ?? '');
}
const identifier = /^[A-Za-z0-9_-]{1,128}$/;

export type PagaditoStatusEvent = {
  id: string;
  reference: string;
  authorization: string;
  amountCents: number;
  currency: 'USD';
  status: string;
};

/** Verify the exact request bytes using an X509 certificate from the approved resolver. */
export function verifyPagaditoStatusEvent(
  body: Buffer,
  headers: Headers,
  config: { wsk: string; certificatePem: string | Buffer; certificateUrl: string },
): PagaditoStatusEvent | null {
  if (body.length > 65536 || !config.wsk) return null;
  const notification = headers.get('pagadito-notification-id') ?? '';
  const timestamp = headers.get('pagadito-notification-timestamp') ?? '';
  const signature = headers.get('pagadito-signature') ?? '';
  const algorithm = headers.get('pagadito-auth-algo')?.toLowerCase() ?? '';
  const certificateUrl = headers.get('pagadito-cert-url');

  if (!identifier.test(notification) || !timestamp || timestamp.length > 64 ||
      timestamp.includes('|') || !rsaSha256.has(algorithm) ||
      !certificateUrl || certificateUrl !== config.certificateUrl ||
      !/^[A-Za-z0-9+/]{32,2048}={0,2}$/.test(signature)) return null;

  try {
    const event = JSON.parse(body.toString('utf8'));
    if (typeof event?.id !== 'string' || !identifier.test(event.id)) return null;

    const certificate = new X509Certificate(config.certificatePem);
    const now = Date.now();
    if (!(Date.parse(certificate.validFrom) <= now && now <= Date.parse(certificate.validTo))) return null;
    const key = certificate.publicKey;
    if (key.asymmetricKeyType !== 'rsa' || (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048) return null;
    const signed = [notification, timestamp, event.id, crc32(body), config.wsk].join('|');
    if (!verify('RSA-SHA256', Buffer.from(signed), key, Buffer.from(signature, 'base64'))) return null;

    const resource = event.resource;
    if (event.event_type !== 'TRANSACTION.STATUS.CHANGE' ||
        typeof resource?.ern !== 'string' || !identifier.test(resource.ern) ||
        typeof resource?.status !== 'string' || !identifier.test(resource.status) ||
        resource?.amount?.currency !== 'USD' ||
        typeof resource.amount.total !== 'string' ||
        !/^\d{1,12}\.\d{2}$/.test(resource.amount.total)) return null;

    const [whole, fraction] = resource.amount.total.split('.');
    const amountCents = Number(whole) * 100 + Number(fraction);
    const authorization = typeof resource.reference === 'string' ? resource.reference : '';
    if (amountCents <= 0 || (resource.status === 'COMPLETED' && !identifier.test(authorization))) return null;

    return { id: event.id, reference: resource.ern, authorization, amountCents, currency: 'USD', status: resource.status };
  } catch {
    return null;
  }
}
