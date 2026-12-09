import { readRequestBody } from './request-body';
import { downloadPagaditoCertificate, pagaditoCertificateUrl } from './pagadito-webhook-certificate';
import { canVerifyPagaditoSignature, verifyPagaditoStatusEvent, type PagaditoStatusEvent } from './pagadito-webhook-verification';

export const pagaditoWebhookPath = '/v1/payments/pagadito/webhook';

type WebhookConfiguration = { wsk: string };

export async function handlePagaditoWebhook(
  req: Request,
  config: WebhookConfiguration | null,
  recordStatus: (event: PagaditoStatusEvent) => Promise<void>,
  downloadCertificate = downloadPagaditoCertificate,
): Promise<Response | null> {
  if (new URL(req.url).pathname !== pagaditoWebhookPath) return null;
  const reply = (status: number) => new Response(null, {
    status,
    headers: { 'cache-control': 'no-store' },
  });
  if (req.method !== 'POST') return reply(405);
  if (!config) return reply(503);
  let body: Buffer;
  try {
    body = await readRequestBody(req, 65536);
  } catch (error) {
    return reply(error instanceof Error && error.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400);
  }
  const certificateUrl = req.headers.get('pagadito-cert-url');
  if (!certificateUrl || !pagaditoCertificateUrl(certificateUrl) || !canVerifyPagaditoSignature(req.headers))
    return reply(403);
  let certificatePem: Buffer;
  try { certificatePem = await downloadCertificate(certificateUrl); }
  catch { return reply(503); }
  const event = verifyPagaditoStatusEvent(body, req.headers, { ...config, certificateUrl, certificatePem });
  if (!event) return reply(403);
  try {
    await recordStatus(event);
    return reply(204);
  } catch {
    return reply(503);
  }
}
