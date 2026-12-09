import { readRequestBody } from './request-body';
import { verifyPagaditoStatusEvent, type PagaditoStatusEvent } from './pagadito-webhook-verification';

export const pagaditoWebhookPath = '/v1/payments/pagadito/webhook';

type WebhookConfiguration = Parameters<typeof verifyPagaditoStatusEvent>[2];

export async function handlePagaditoWebhook(
  req: Request,
  config: WebhookConfiguration | null,
  recordStatus: (event: PagaditoStatusEvent) => Promise<void>,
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
  const event = verifyPagaditoStatusEvent(body, req.headers, config);
  if (!event) return reply(403);
  try {
    await recordStatus(event);
    return reply(204);
  } catch {
    return reply(503);
  }
}
