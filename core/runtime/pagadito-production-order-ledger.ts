import type { Sql } from 'postgres';
import { createPaymentRepository } from './payment-repository';
import { createPagaditoOrderRepository } from './pagadito-sandbox-order-repository';
import type { PagaditoProductionLedger } from './pagadito-production-payment';
import type { PagaditoVerifiedPayment } from './pagadito-order-reconciliation';

/** Claim the durable commercial intent before sending card data to Pagadito. */
export function createPagaditoProductionOrderLedger(
  sql: Sql,
  input: { userId: string; addressId: string; key: string; expectedAmountCents: number } & (
    { mode: 'ANNUAL' | 'INSTALLMENTS' | 'SECOND_INSTALLMENT' | 'RENEWAL' } |
    { mode: 'PLACE_AD_30' | 'PLACE_AD_365'; advertising: { title: string; text: string; mediaId: string; link: string } }
  ),
  confirm: (payment: PagaditoVerifiedPayment) => Promise<void>,
): PagaditoProductionLedger {
  const repository = createPagaditoOrderRepository(sql, 'production');
  const commercial = createPaymentRepository(sql, { provider: 'PAGADITO', environment: 'production' }, {
    commercialEnabled: true, placeAdvertisingEnabled: true,
  });
  return {
    confirm,
    async reserve() {
      const { userId, addressId, key, mode } = input;
      const { order } = 'advertising' in input
        ? await commercial.prepareAdvertising(userId, addressId, key, mode, input.advertising)
        : mode === 'SECOND_INSTALLMENT'
          ? await commercial.prepareSecond(userId, addressId, key)
          : mode === 'RENEWAL'
            ? await commercial.prepareRenewal(userId, addressId, key)
            : await repository.prepare(userId, addressId, key, mode);
      if (order?.provider !== 'PAGADITO' || order.amount_cents !== input.expectedAmountCents)
        throw Error('PAGADITO_ORDER_NOT_AVAILABLE');
      const rows = await sql.unsafe(`
        UPDATE ad507.orders
        SET provider_reference='INITIALIZING:'||provider_order_id, updated_at=now()
        WHERE id=$1::uuid AND user_id=$2::uuid AND provider='PAGADITO'
          AND payment_environment='production' AND status='PENDING' AND provider_reference IS NULL
          AND payment_plan IN ('BUSINESS_PREMIUM','BUSINESS_PREMIUM_PRO','PLACE') AND currency='USD'
        RETURNING id,user_id,amount_cents,payment_plan
      `, [order.id, input.userId]);
      const reserved = rows[0];
      if (!reserved) throw Error('PAGADITO_ORDER_ALREADY_RESERVED_OR_UNSUPPORTED');
      return {
        id: reserved.id, ownerId: reserved.user_id, provider: 'PAGADITO',
        environment: 'production', amountCents: reserved.amount_cents,
        currency: 'USD', status: 'PENDING', description: 'Direccion digital - ' + reserved.payment_plan,
      };
    },
  };
}
