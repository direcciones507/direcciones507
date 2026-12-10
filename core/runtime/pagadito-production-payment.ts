import { PagaditoApiError } from './pagadito-rest-client';
import type { createPagaditoRestClient } from './pagadito-rest-client';
import type { PagaditoOrder, PagaditoVerifiedPayment } from './pagadito-order-reconciliation';
import { reconcilePagaditoPayment } from './pagadito-order-reconciliation';
import type { SandboxCard } from './pagadito-sandbox-first-payment';
import { verifiedPagaditoResponse } from './pagadito-verified-response';

type Client = ReturnType<typeof createPagaditoRestClient>;
type ReservedOrder = PagaditoOrder & { description: string; merchantTransactionId?: string };

export type PagaditoProductionLedger = {
  /** Commit the unique charge reservation before returning the order. */
  reserve(): Promise<ReservedOrder>;
  /** Recheck the proof under an order lock and activate in the same transaction. */
  confirm(payment: PagaditoVerifiedPayment): Promise<void>;
  reject?(orderId: string, code: 'PG402-01' | 'PG402-02', merchantTransactionId: string): Promise<void>;
};

/**
 * Execute one already authorized production attempt. A committed reservation
 * remains pending after an ambiguous outcome and must prevent any further send.
 * Neither the card nor the raw gateway reply crosses the ledger boundary.
 */
export async function executePagaditoProductionPayment(
  client: Client,
  ledger: PagaditoProductionLedger,
  card: SandboxCard,
  browserInfo: { deviceFingerprintID: string; customerIp: string },
) {
  if (client.environment !== 'production') throw Error('PAGADITO_PRODUCTION_REQUIRED');
  if (!browserInfo.deviceFingerprintID.trim() || !browserInfo.customerIp.trim())
    throw Error('PAGADITO_BROWSER_INFO_REQUIRED');

  const order = await ledger.reserve();
  if (order.provider !== 'PAGADITO' || order.environment !== 'production' ||
      order.status !== 'PENDING' || order.currency !== 'USD' ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(order.id) ||
      !Number.isSafeInteger(order.amountCents) || order.amountCents < 100)
    throw Error('INVALID_PAGADITO_ORDER');

  const merchantTransactionId = order.merchantTransactionId ?? order.id;
  let raw: unknown;
  try {
    raw = await client.createCustomer({
      card,
      browserInfo,
      transaction: {
        merchantTransactionId,
        currencyId: order.currency,
        transactionDetails: [{
          quantity: '1',
          description: order.description,
          amount: (order.amountCents / 100).toFixed(2),
        }],
      },
    });
  } catch (error) {
    if (error instanceof PagaditoApiError && error.code && ledger.reject) {
      try {
        await ledger.reject(order.id, error.code, merchantTransactionId);
        return { orderId: order.id, status: 'REJECTED' as const };
      } catch {
        return { orderId: order.id, status: 'PENDING' as const };
      }
    }
    return { orderId: order.id, status: 'PENDING' as const };
  }

  try {
    const payment = verifiedPagaditoResponse(raw, 'production');
    if (reconcilePagaditoPayment({...order,id:merchantTransactionId}, payment).action !== 'MARK_PAID')
      return { orderId: order.id, status: 'PENDING' as const };
    await ledger.confirm(payment);
    return { orderId: order.id, status: 'PAID' as const };
  } catch {
    return { orderId: order.id, status: 'PENDING' as const };
  }
}
