import {temporaryPaymentCountryAllowed} from './country-configuration';
import {pagaditoDeclined,pagaditoDeclineReference,pagaditoTerminalStatus} from './pagadito-decline';
import { randomBytes,randomUUID } from 'node:crypto';
import type { Sql } from 'postgres';
import type { PagaditoProductionLedger } from './pagadito-production-payment';
import { eventNotification, eventRecord } from './temporary-event-ledger';
import { eventIsExpired, temporaryEventQuote } from './temporary-event-lifecycle';
import { temporaryYappyRetryAllowed } from './temporary-event-payment';
import { dbDate } from './temporary-event-repository';

const pending = 'PAGADITO:PENDING';
const paidPrefix = 'PAGADITO:PAID:';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

export function createTemporaryPagaditoLedger(
  sql: Sql,
  userId: string,
  eventId: string,
  expectedAmountCents: number,
): PagaditoProductionLedger {
  return {
    async reserve() {
      if (!uuid.test(userId) || !uuid.test(eventId)) throw Error('EVENT_NOT_FOUND');

      return sql.begin(async tx => {
        // Both providers take this event row lock before reserving an attempt.
        const events = await tx.unsafe(
          'SELECT * FROM ad507.temporary_events WHERE id=$1::uuid AND owner_user_id=$2::uuid FOR UPDATE',
          [eventId, userId],
        );
        const event = events[0];
        if (!event || !temporaryPaymentCountryAllowed(event.country_code) || !['DRAFT','AWAITING_PAYMENT'].includes(event.status) || eventIsExpired(dbDate(event.ends_on), event.event_timezone, new Date()))
          throw Error('EVENT_NOT_PAYABLE');

        const media = await tx.unsafe('SELECT slot FROM ad507.temporary_event_media WHERE event_id=$1', [eventId]);
        if (!media.some(row => Number(row.slot) === 1) || media.length > 3) throw Error('PRIMARY_PHOTO_REQUIRED');

        const quote = temporaryEventQuote(dbDate(event.starts_on), dbDate(event.ends_on));
        if (quote.amountCents !== expectedAmountCents) throw Error('PAYMENT_AMOUNT_CHANGED');

        const providerOrderId = 'p' + randomBytes(7).toString('hex');
        let orders;
        let attempt: string | undefined;
        if (event.payment_order_id) {
          const [prior] = await tx.unsafe(
            'SELECT * FROM ad507.temporary_event_orders WHERE id=$1 AND event_id=$2 FOR UPDATE',
            [event.payment_order_id,eventId],
          );
          if (event.status !== 'AWAITING_PAYMENT' || !(pagaditoDeclined(prior)||await temporaryYappyRetryAllowed(tx,prior)) ||
              prior.currency !== 'USD' || prior.amount_cents !== quote.amountCents)
            throw Error('EVENT_NOT_PAYABLE');
          await eventRecord(tx, prior.id, 'TEMPORARY_EVENT_PAYMENT_RETRY_PREPARED', {
            providerOrderId:prior.provider_order_id,providerReference:prior.provider_reference,
            status:prior.status,nextProviderOrderId:providerOrderId,
          });
          const [previousCard] = await tx.unsafe("SELECT 1 FROM ad507.audit_log WHERE entity_type='TEMPORARY_EVENT_ORDER' AND entity_id=$1 AND action='TEMPORARY_EVENT_PAGADITO_REJECTED' LIMIT 1",[prior.id]);
          if(previousCard||pagaditoDeclined(prior))attempt=randomUUID();
          orders = await tx.unsafe(
            "UPDATE ad507.temporary_event_orders SET provider_order_id=$2,environment='production',provider_reference=$3,status='PENDING' WHERE id=$1 RETURNING id",
            [prior.id,providerOrderId,attempt?pending+':'+attempt:pending],
          );
        } else {
          if (event.status !== 'DRAFT') throw Error('EVENT_NOT_PAYABLE');
          orders = await tx.unsafe(`
          INSERT INTO ad507.temporary_event_orders(event_id,provider_order_id,environment,provider_reference,amount_cents)
          VALUES($1::uuid,$2,'production',$3,$4) ON CONFLICT(event_id) DO NOTHING RETURNING id
        `, [eventId, providerOrderId, pending, quote.amountCents]);
        }
        if (!orders.length) throw Error('EVENT_NOT_PAYABLE');
        const orderId = String(orders[0].id);
        await tx.unsafe(`
          UPDATE ad507.temporary_events
          SET status='AWAITING_PAYMENT', payment_order_id=$2::uuid, price_cents=$3, updated_at=now()
          WHERE id=$1::uuid
        `, [eventId, orderId, quote.amountCents]);
        await eventRecord(tx, orderId, 'TEMPORARY_EVENT_PAGADITO_RESERVED', { eventId });
        return {
          id: orderId, ownerId: userId, provider: 'PAGADITO', environment: 'production',
          currency: 'USD', status: 'PENDING', amountCents: quote.amountCents,
          description: 'Direccion Temporal',merchantTransactionId:attempt,
        };
      });
    },

    async reject(orderId,code,attempt){
      await sql.begin(async tx=>{
        const [order]=await tx.unsafe(`
          UPDATE ad507.temporary_event_orders
          SET status='FAILED',provider_reference=$3
          WHERE id=$1::uuid AND event_id=$2::uuid AND status='PENDING' AND confirmed_at IS NULL
            AND environment='production' AND (provider_reference=$4 OR (provider_reference=$5 AND id=$6::uuid))
          RETURNING id
        `,[orderId,eventId,pagaditoDeclineReference(code),pending+':'+attempt,pending,attempt]);
        if(!order)throw Error('PAGADITO_ORDER_NOT_RESERVED');
        await eventRecord(tx,orderId,'TEMPORARY_EVENT_PAGADITO_REJECTED',{attempt,code});
      });
    },

    async confirm(payment) {
      if (!payment.approved || payment.environment !== 'production' || payment.currency !== 'USD' ||
          !uuid.test(payment.merchantTransactionId) || !/^[A-Za-z0-9_-]{1,128}$/.test(payment.authorization))
        throw Error('INVALID_PAGADITO_CONFIRMATION');

      await sql.begin(async tx => {
        await tx.unsafe('SELECT id FROM ad507.temporary_events WHERE id=$1::uuid FOR UPDATE',[eventId]);
        const orders = await tx.unsafe(`
          SELECT * FROM ad507.temporary_event_orders
          WHERE event_id=$2::uuid AND environment='production'
            AND (id=$1::uuid OR provider_reference=$3 OR provider_reference=$4) FOR UPDATE
        `, [payment.merchantTransactionId, eventId,pending+':'+payment.merchantTransactionId,paidPrefix+payment.merchantTransactionId+':'+payment.authorization]);
        const order = orders[0];
        if (!order || order.amount_cents !== payment.amountCents || order.currency !== payment.currency)
          throw Error('INVALID_PAGADITO_CONFIRMATION');

        const legacy = order.id===payment.merchantTransactionId;
        const reference = paidPrefix + (legacy?'':payment.merchantTransactionId+':') + payment.authorization;
        if (order.status === 'PAID' && order.provider_reference === reference) return;
        if (order.status !== 'PENDING' || (order.provider_reference !== pending+':'+payment.merchantTransactionId && !(legacy&&order.provider_reference===pending)))
          throw Error('INVALID_PAGADITO_CONFIRMATION');

        const events = await tx.unsafe(`
          SELECT * FROM ad507.temporary_events
          WHERE id=$1::uuid AND owner_user_id=$2::uuid AND payment_order_id=$3::uuid FOR UPDATE
        `, [eventId, userId, order.id]);
        const event = events[0];
        if (!event || event.status !== 'AWAITING_PAYMENT') throw Error('INVALID_PAYMENT_STATE');
        const media = await tx.unsafe('SELECT slot FROM ad507.temporary_event_media WHERE event_id=$1', [eventId]);
        if (!media.some(row => Number(row.slot) === 1) || media.length > 3) throw Error('PRIMARY_PHOTO_REQUIRED');

        const status = eventIsExpired(dbDate(event.ends_on), event.event_timezone, new Date()) ? 'EXPIRED' : 'ACTIVE';
        await tx.unsafe(`
          UPDATE ad507.temporary_event_orders
          SET status='PAID', provider_reference=$2, confirmed_at=now() WHERE id=$1::uuid
        `, [order.id, reference]);
        await tx.unsafe(`
          UPDATE ad507.temporary_events
          SET status=$2, payment_confirmed_at=now(), updated_at=now() WHERE id=$1::uuid
        `, [eventId, status]);
        await eventRecord(tx, order.id, 'TEMPORARY_EVENT_PAGADITO_CONFIRMED', {
          eventId, status, amountCents: order.amount_cents, currency: order.currency,
        });
        await eventNotification(tx, order.id, 'PAYMENT_CONFIRMED', { eventId, status });
      });
    },
  };
}

/** Try a signed webhook against a Pagadito-owned Temporal order only. */
export async function reconcileTemporaryPagaditoEvent(sql: Sql, event: import('./pagadito-webhook-verification').PagaditoStatusEvent) {
  if (!uuid.test(event.reference)) return false;
  const status=event.status;
  if(pagaditoTerminalStatus(status)){
    return sql.begin(async tx=>{
      const [order]=await tx.unsafe(`
        UPDATE ad507.temporary_event_orders SET status='FAILED',provider_reference=$4
        WHERE status='PENDING' AND confirmed_at IS NULL AND environment='production'
          AND amount_cents=$2 AND currency=$3
          AND ((id=$1::uuid AND provider_reference=$5) OR provider_reference=$6)
        RETURNING id
      `,[event.reference,event.amountCents,event.currency,pagaditoDeclineReference(status),pending,pending+':'+event.reference]);
      if(!order)return false;
      await eventRecord(tx,order.id,'TEMPORARY_EVENT_PAGADITO_REJECTED',{attempt:event.reference,code:event.status,eventId:event.id});
      return true;
    });
  }
  if(event.status!=='COMPLETED')return false;
  const rows = await sql.unsafe(`
    SELECT o.event_id,e.owner_user_id
    FROM ad507.temporary_event_orders o JOIN ad507.temporary_events e ON e.id=o.event_id
    WHERE o.environment='production' AND ((o.id=$1::uuid AND o.provider_reference IN ($2,$3))
      OR o.provider_reference IN ($4,$5))
  `, [event.reference,pending,paidPrefix+event.authorization,pending+':'+event.reference,paidPrefix+event.reference+':'+event.authorization]);
  const row=rows[0];
  if (!row) return false;
  await createTemporaryPagaditoLedger(sql,row.owner_user_id,row.event_id,event.amountCents).confirm({
    merchantTransactionId:event.reference,authorization:event.authorization,amountCents:event.amountCents,
    currency:event.currency,environment:'production',approved:true,
  });
  return true;
}
