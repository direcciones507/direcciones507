import {expect,test} from 'bun:test';
import {createPagaditoRestClient} from '../pagadito-rest-client';
import {executePagaditoProductionPayment,type PagaditoProductionLedger} from '../pagadito-production-payment';
import {pagaditoDeclined,pagaditoDeclineReference} from '../pagadito-decline';

const order={
 id:'11111111-1111-4111-8111-111111111111',ownerId:'22222222-2222-4222-8222-222222222222',
 provider:'PAGADITO',environment:'production',status:'PENDING',currency:'USD',
 amountCents:2499,description:'Synthetic checkout',
} as const;
const browserInfo={deviceFingerprintID:'1234567890123',customerIp:'192.0.2.1'};

test('a documented pre-transaction HTTP 400 is rejected without confirmation or another charge',async()=>{
 let calls=0,confirms=0,reference='';
 const fetcher=(async()=>{calls++;return Response.json({response_code:'PG400-02'},{status:400});}) as typeof fetch;
 const ledger:PagaditoProductionLedger={
  reserve:async()=>order,
  confirm:async()=>{confirms++;},
  reject:async(id,code,attempt)=>{
   expect(id).toBe(order.id);expect(attempt).toBe(order.id);
   reference=pagaditoDeclineReference(code);
  },
 };
 const client=createPagaditoRestClient({environment:'production',uid:'fixture',wsk:'fixture'},fetcher);
 const result=await executePagaditoProductionPayment(client,ledger,{} as any,browserInfo);
 expect(result.status).toBe('REJECTED');
 expect(calls).toBe(1);expect(confirms).toBe(0);
 expect(pagaditoDeclined({provider:'PAGADITO',status:'FAILED',provider_reference:reference,confirmed_at:null})).toBe(true);
});

test('ambiguous failures are not converted to retryable rejection',async()=>{
 const cases=[
  {status:400,body:{response_code:'PG400-02',request_id:'fixture'}},
  {status:400,body:{response_code:'PG400-02',customer_reply:{authorization:'fixture'}}},
  {status:400,body:{response_code:'UNKNOWN'}},
  {status:401,body:{response_code:'PG400-02'}},
  {status:500,body:{response_code:'PG400-02'}},
  {status:200,body:{response_code:'PG400-02'}},
 ];
 for(const fixture of cases){
  let calls=0,rejects=0,confirms=0;
  const fetcher=(async()=>{calls++;return Response.json(fixture.body,{status:fixture.status});}) as typeof fetch;
  const client=createPagaditoRestClient({environment:'production',uid:'fixture',wsk:'fixture'},fetcher);
  const ledger:PagaditoProductionLedger={reserve:async()=>order,confirm:async()=>{confirms++;},reject:async()=>{rejects++;}};
  const result=await executePagaditoProductionPayment(client,ledger,{} as any,browserInfo);
  expect(result.status).toBe('PENDING');
  expect(calls).toBe(1);expect(confirms).toBe(0);expect(rejects).toBe(0);
 }
});
