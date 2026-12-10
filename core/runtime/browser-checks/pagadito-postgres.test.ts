import { expect, test } from 'bun:test';
import postgres from 'postgres';
import { createTemporaryPagaditoLedger, reconcileTemporaryPagaditoEvent } from '../pagadito-temporary-event-ledger';
import { createTemporaryEventPayment } from '../temporary-event-payment';
import { temporaryEventQuote } from '../temporary-event-lifecycle';

test.skipIf(!process.env.PAGADITO_TEST_DATABASE_URL)('PostgreSQL serializes Temporal provider attempts and repeated confirmations', async () => {
  const url = process.env.PAGADITO_TEST_DATABASE_URL;
  if (!url || !['localhost','127.0.0.1'].includes(new URL(url).hostname) ||
      new URL(url).pathname !== '/pagadito_ci') throw Error('ISOLATED_TEST_DATABASE_REQUIRED');
  const sql = postgres(url, { max: 8 });
  const owner = crypto.randomUUID(), event = crypto.randomUUID(), shared = crypto.randomUUID(), switched=crypto.randomUUID();
  try {
    await sql.unsafe(`
      CREATE SCHEMA ad507;
      CREATE TABLE ad507.users(id uuid PRIMARY KEY);
      CREATE TABLE ad507.audit_log(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_type text,
        action text, entity_type text, entity_id text, metadata jsonb);
    `);
    const migration = await Bun.file(new URL('../schema-proposals/temporary-events.sql', import.meta.url)).text();
    const connection = await sql.reserve();
    try {
      await connection.unsafe(migration);
    } catch (error) {
      await connection.unsafe('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      connection.release();
    }
    await sql`INSERT INTO ad507.users VALUES (${owner})`;
    const start = new Date(Date.now()+5*86400000).toISOString().slice(0,10);
    const end = new Date(Date.now()+6*86400000).toISOString().slice(0,10);
    for (const id of [event,shared,switched]) {
      await sql`INSERT INTO ad507.temporary_events
        (id,owner_user_id,slug,title,responsible_name,responsible_email,responsible_phone,
         country_code,region,municipality,locality,starts_on,ends_on,event_timezone)
        VALUES (${id},${owner},${id},'Temporal CI','Test','test@example.invalid','60000000',
        'CR','San José','San José','Carmen',${start},${end},'America/Costa_Rica')`;
      await sql`INSERT INTO ad507.temporary_event_media(event_id,slot,object_key,mime_type,byte_size)
        VALUES (${id},1,'fixture','image/webp',10)`;
    }
    const amount = temporaryEventQuote(start,end).amountCents;
    const ledger = createTemporaryPagaditoLedger(sql,owner,event,amount);
    const reservations = await Promise.allSettled([ledger.reserve(),ledger.reserve()]);
    expect(reservations.filter(r=>r.status==='fulfilled')).toHaveLength(1);
    const reserved = reservations.find(r=>r.status==='fulfilled');
    if (!reserved || reserved.status!=='fulfilled') throw Error('NO_RESERVATION');
    await ledger.reject!(reserved.value.id,'PG402-02',reserved.value.id);
    expect((await sql`SELECT status FROM ad507.temporary_event_orders WHERE event_id=${event}`)[0].status).toBe('FAILED');
    const retry=await ledger.reserve();
    expect(retry.id).toBe(reserved.value.id);
    expect(retry.merchantTransactionId).not.toBe(retry.id);
    await expect(ledger.reject!(retry.id,'PG402-02',retry.id)).rejects.toThrow('PAGADITO_ORDER_NOT_RESERVED');
    const payment = {
      merchantTransactionId:retry.merchantTransactionId!, environment:'production', amountCents:amount,
      currency:'USD', approved:true, authorization:'TEST-AUTH',
    } as const;
    await expect(ledger.confirm({...payment,amountCents:amount+1})).rejects.toThrow();
    const eventNotice = {id:'synthetic-event',reference:payment.merchantTransactionId,
      authorization:payment.authorization,amountCents:amount,currency:'USD',status:'COMPLETED'} as const;
    const confirmed = await Promise.all([
      reconcileTemporaryPagaditoEvent(sql,eventNotice), ledger.confirm(payment),
    ]);
    expect(confirmed[0]).toBe(true);
    expect(await reconcileTemporaryPagaditoEvent(sql,eventNotice)).toBe(true);
    expect((await sql`SELECT status FROM ad507.temporary_events WHERE id=${event}`)[0].status).toBe('ACTIVE');
    expect((await sql`SELECT id FROM ad507.audit_log WHERE action='TEMPORARY_EVENT_PAGADITO_CONFIRMED'`)).toHaveLength(1);

    let yappyCalls=0;
    const yappy = createTemporaryEventPayment(sql,{environment:'production'} as Parameters<typeof createTemporaryEventPayment>[1],{
      async createOrder(){yappyCalls++;return {transactionId:'fake-transaction'};}
    } as Parameters<typeof createTemporaryEventPayment>[2]);
    const sharedLedger = createTemporaryPagaditoLedger(sql,owner,shared,amount);
    const providers = await Promise.allSettled([sharedLedger.reserve(),yappy.initialize(owner,shared,'60000000')]);
    expect(providers.filter(r=>r.status==='fulfilled')).toHaveLength(1);
    expect((await sql`SELECT id FROM ad507.temporary_event_orders WHERE event_id=${shared}`)).toHaveLength(1);
    expect(yappyCalls).toBe(providers[1].status==='fulfilled'?1:0);
    const switchLedger=createTemporaryPagaditoLedger(sql,owner,switched,amount);
    const switchOrder=await switchLedger.reserve();
    const rejection={...eventNotice,reference:switchOrder.id,authorization:'',status:'FAILED'};
    expect(await reconcileTemporaryPagaditoEvent(sql,{...rejection,amountCents:amount+1})).toBe(false);
    expect(await reconcileTemporaryPagaditoEvent(sql,rejection)).toBe(true);
    const priorYappyCalls=yappyCalls;
    await yappy.initialize(owner,switched,'60000000');
    expect(yappyCalls).toBe(priorYappyCalls+1);
  } finally {
    await sql.end();
  }
}, 20000);
