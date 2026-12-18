/**
 * Pagadito REST transport. Server-only, for the separately gated environments.
 * API contract: Pagadito Tokenization Postman collection.
 * Never log card details, CVV, payment tokens, UID or WSK.
 * The caller must handle PCI requirements before submitting card data.
 */
import {isPagaditoValidationReject,type PagaditoDeclineCode} from './pagadito-decline';

export type PagaditoEnvironment = 'sandbox' | 'production';
export type PagaditoConfig = {
  environment: PagaditoEnvironment;
  uid: string;
  wsk: string;
};
export type PagaditoTransaction = {
  merchantTransactionId: string;
  currencyId: 'USD';
  transactionDetails: Array<{ quantity: string; description: string; amount: string }>;
};
export type PagaditoBrowserInfo = {
  deviceFingerprintID: string;
  customerIp: string;
};
export type PagaditoPaymentByToken = {
  payment_token: string;
  transaction: PagaditoTransaction;
  browserInfo: PagaditoBrowserInfo;
};
export type PagaditoRefund = { authorization: string; reason: string };

export class PagaditoApiError extends Error {
  constructor(public readonly status: number, public readonly code?: PagaditoDeclineCode, public readonly responseCode?: string) {
    super('Pagadito request failed (' + status + ')');
    this.name = 'PagaditoApiError';
  }
}

export function createPagaditoRestClient(config: PagaditoConfig, fetcher?: typeof fetch) {
  if (!config.uid || !config.wsk) throw new Error('Missing Pagadito credentials');
  const base = config.environment === 'sandbox'
    ? 'https://sandbox-api.pagadito.com/v1'
    : 'https://api.pagadito.com/v1';
  const auth = 'Basic ' + Buffer.from(config.uid + ':' + config.wsk, 'utf8').toString('base64');

  async function post<T>(endpoint: 'payment' | 'refund' | 'customer', payload: unknown): Promise<T> {
    const response = await (fetcher??fetch)(base + '/' + endpoint + '/', {
      method: 'POST',
      redirect: 'error',
      headers: { Authorization: auth, 'Content-Type': 'application/json;charset=UTF-8', Accept: 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20000)
    });
    const parsed = await response.json().catch(() => null);
    const code = typeof parsed?.response_code === 'string' && /^PG[0-9]{3}-[0-9]{2}$/.test(parsed.response_code) ? parsed.response_code : 'UNAVAILABLE';
    // Fixed fields only, never log request payload, headers, raw response, or error text.
    console.info('PAGADITO_API_RESPONSE', { environment: config.environment, endpoint, httpStatus: response.status, responseCode: code });
    if (!response.ok) {
      // The REST contract only assigns request_id after data validation. Only an exact
      // documented HTTP 400 validation rejection with no receipt/request id is safe to retry.
      const validationRejected = endpoint === 'customer' && response.status === 400 &&
        isPagaditoValidationReject(code) && !parsed?.request_id && !parsed?.customer_reply;
      const decline = response.status === 402 && (code === 'PG402-01' || code === 'PG402-02')
        ? code : validationRejected ? code : undefined;
      throw new PagaditoApiError(response.status, decline, code);
    }
    if (parsed === null) throw new Error('PAGADITO_INVALID_JSON');
    return parsed as T;
  }
  return Object.freeze({
    environment: config.environment,
    // Only use after Pagadito confirms tokenization and the server validates the order.
    paymentByToken: (payload: PagaditoPaymentByToken) => post<unknown>('payment', payload),
    refund: (payload: PagaditoRefund) => post<unknown>('refund', payload),
    // Requires a PCI-compliant card collection strategy; not exposed to public routes.
    createCustomer: (payload: unknown) => post<unknown>('customer', payload)
  });
}
