import type { Sql } from 'postgres';
import { applyAnnualRenewal } from './annual-service';
import { confirmPlaceAdvertising } from './place-advertising';
import { reconcilePagaditoPayment, type PagaditoOrder, type PagaditoVerifiedPayment } from './pagadito-order-reconciliation';
import type { PagaditoStatusEvent } from './pagadito-webhook-verification';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

export function createPagaditoCommercialSettlement(
  sql: Sql,
  activate: (addressId: string) => Promise<unknown>,
) {
  async function confirm(payment: PagaditoVerifiedPayment) {
    if (!uuid.test(payment.merchantTransactionId) || payment.environment !== 'production')
      throw Error('INVALID_PAGADITO_CONFIRMATION');

    const addressId = await sql.begin(async tx => {
      const rows = await tx.unsafe(`
        SELECT o.*, a.address_type, a.request_data
        FROM ad507.orders o JOIN ad507.addresses a ON a.id=o.address_id
        WHERE o.id=$1::uuid AND o.provider='PAGADITO' AND o.payment_environment='production'
          AND a.source='USER_REQUEST'
        FOR UPDATE OF o
      `, [payment.merchantTransactionId]);
      const row = rows[0];
      if (!row || row.request_data?.migration) throw Error('INVALID_PAGADITO_ORDER');

      const order: PagaditoOrder = {
        id: row.id, ownerId: row.user_id, provider: 'PAGADITO', environment: 'production',
        amountCents: row.amount_cents, currency: row.currency, status: row.status,
      };
      const decision = reconcilePagaditoPayment(order, payment);
      if (decision.action === 'NOOP' && row.provider_reference !== payment.authorization)
        throw Error('PAGADITO_AUTHORIZATION_MISMATCH');
      if (decision.action === 'MARK_PAID') {
        const changed = await tx.unsafe(`
          UPDATE ad507.orders SET status='PAID', provider_reference=$2, confirmed_at=now(), updated_at=now()
          WHERE id=$1::uuid AND status='PENDING' AND provider_reference='INITIALIZING:'||provider_order_id
          RETURNING *
        `, [row.id, payment.authorization]);
        const paid = changed[0];
        if (!paid) throw Error('PAGADITO_ORDER_NOT_RESERVED');
        await tx.unsafe(`
          INSERT INTO ad507.audit_log(actor_type,action,entity_type,entity_id,after_json)
          VALUES('SYSTEM','PAGADITO_PAYMENT_CONFIRMED','ORDER',$1,$2::jsonb)
        `, [row.id, tx.json({status:'PAID', amountCents:row.amount_cents, currency:row.currency})]);
        await applyAnnualRenewal(tx, paid);
        await confirmPlaceAdvertising(tx, paid);
      } else if (decision.action !== 'NOOP') {
        throw Error('INVALID_PAGADITO_CONFIRMATION');
      }

      return row.address_type === 'BUSINESS' ? String(row.address_id) : null;
    });

    // Existing publication takes its own locks and can be retried from a confirmed order.
    if (addressId) await activate(addressId);
  }

  async function recordStatus(event: PagaditoStatusEvent) {
    if (event.status !== 'COMPLETED') return;
    await confirm({
      merchantTransactionId: event.reference, authorization: event.authorization,
      environment: 'production', amountCents: event.amountCents, currency: event.currency,
      approved: true,
    });
  }

  return { confirm, recordStatus };
}
