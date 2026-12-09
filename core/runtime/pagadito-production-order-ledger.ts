import type { Sql } from 'postgres';
import { createPagaditoOrderRepository } from './pagadito-sandbox-order-repository';
import type { PagaditoProductionLedger } from './pagadito-production-payment';
import type { PagaditoVerifiedPayment } from './pagadito-order-reconciliation';

/** Initial commercial orders only. Reserve before sending card data to Pagadito. */
export function initialPagaditoProductionLedger(
  sql: Sql,
  input: { userId: string; addressId: string; key: string; mode: 'ANNUAL' | 'INSTALLMENTS' },
  confirm: (payment: PagaditoVerifiedPayment) => Promise<void>,
): PagaditoProductionLedger {
  const repository = createPagaditoOrderRepository(sql, 'production');
  return {
    confirm,
    async reserve() {
      const { order } = await repository.prepare(input.userId, input.addressId, input.key, input.mode);
      const rows = await sql.unsafe(`
        UPDATE ad507.orders
        SET provider_reference='INITIALIZING:'||provider_order_id, updated_at=now()
        WHERE id=$1::uuid AND user_id=$2::uuid AND provider='PAGADITO'
          AND payment_environment='production' AND status='PENDING' AND provider_reference IS NULL
          AND payment_plan IN ('BUSINESS_PREMIUM','BUSINESS_PREMIUM_PRO') AND currency='USD'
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
