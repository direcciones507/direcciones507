import {randomUUID} from 'node:crypto';
import {pagaditoDeclined,pagaditoDeclineReference} from './pagadito-decline';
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
    async reject(orderId,code,attempt) {
      await sql.begin(async tx=>{
        const [row]=await tx.unsafe(`
          UPDATE ad507.orders SET status='FAILED',provider_reference=$3,updated_at=now()
          WHERE id=$1::uuid AND user_id=$2::uuid AND provider='PAGADITO' AND payment_environment='production'
            AND status='PENDING' AND confirmed_at IS NULL
            AND (provider_reference='PAGADITO:INITIALIZING:'||$4 OR (id=$4::uuid AND provider_reference='INITIALIZING:'||provider_order_id))
          RETURNING id
        `,[orderId,input.userId,pagaditoDeclineReference(code),attempt]);
        if(!row)throw Error('PAGADITO_ORDER_NOT_RESERVED');
        await tx.unsafe("INSERT INTO ad507.audit_log(actor_type,action,entity_type,entity_id,after_json) VALUES('SYSTEM','PAGADITO_PAYMENT_REJECTED','ORDER',$1,$2::jsonb)",[orderId,tx.json({attempt,code,status:'FAILED'})]);
      });
    },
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
      const attempt=pagaditoDeclined(order)?randomUUID():undefined;
      const rows = await sql.unsafe(`
        UPDATE ad507.orders
        SET status='PENDING',provider_reference=COALESCE($3,'INITIALIZING:'||provider_order_id), updated_at=now()
        WHERE id=$1::uuid AND user_id=$2::uuid AND provider='PAGADITO'
          AND payment_environment='production' AND confirmed_at IS NULL
          AND (($3::text IS NULL AND status='PENDING' AND provider_reference IS NULL) OR (status='FAILED' AND provider_reference=$4))
          AND payment_plan IN ('BUSINESS_PREMIUM','BUSINESS_PREMIUM_PRO','PLACE') AND currency='USD'
        RETURNING id,user_id,amount_cents,payment_plan
      `, [order.id,input.userId,attempt?'PAGADITO:INITIALIZING:'+attempt:null,attempt?order.provider_reference:null]);
      const reserved = rows[0];
      if (!reserved) throw Error('PAGADITO_ORDER_ALREADY_RESERVED_OR_UNSUPPORTED');
      return {
        id: reserved.id, ownerId: reserved.user_id, provider: 'PAGADITO',
        environment: 'production', amountCents: reserved.amount_cents,
        currency: 'USD', status: 'PENDING', merchantTransactionId:attempt, description: 'Direccion digital - ' + reserved.payment_plan,
      };
    },
  };
}
