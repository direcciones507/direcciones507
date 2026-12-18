import {expect,test} from 'bun:test';
import {paymentPage} from '../payment-ui';
import {renderTemporaryEventDraftForm} from '../temporary-event-form';
import {handlePagaditoTemporaryCheckout,pagaditoCommercialEnabled} from '../pagadito-temporary-checkout-route';

const id='12345678-1234-1234-1234-123456789abc';
const env={
 AD507_PAGADITO_ENVIRONMENT:'production',
 AD507_PAGADITO_ENABLED:'true',
 AD507_PAGADITO_PRODUCTION_APPROVED:'true',
 AD507_PAGADITO_PRODUCTION_RELEASE_ENABLED:'true',
 AD507_PAGADITO_PRODUCTION_UID:'synthetic-test-uid',
 AD507_PAGADITO_PRODUCTION_WSK:'synthetic-test-wsk',
 AD507_TEMPORARY_EVENTS_ENABLED:'true',
};

test('Pagadito public buttons remain gated and point to the selected purchase mode',()=>{
 expect(pagaditoCommercialEnabled({...env,AD507_PAGADITO_PRODUCTION_RELEASE_ENABLED:'false'})).toBe(false);
 expect(pagaditoCommercialEnabled(env)).toBe(true);
 expect(paymentPage(id,'production')).not.toContain('id="pay-pagadito"');
 const html=paymentPage(id,'production',false,true);
 expect(html).toContain('id="pay-pagadito"');
 expect(html).toContain("'/panel/pagadito/comercial/'+addressId");
 expect(html).toContain("'SECOND_INSTALLMENT'");
 expect(html).toContain("'RENEWAL'");
 expect(renderTemporaryEventDraftForm(undefined,true,false,{},true)).toContain('id="event-pagadito"');
 expect(renderTemporaryEventDraftForm(undefined,true,true,{},true)).not.toContain('id="event-pagadito"');
});

test('public release still requires an authenticated owner and never reserves on unauthenticated requests',async()=>{
 for(const host of ['direcciones.lat','direcciones507.com']){
  const url='https://'+host+'/panel/pagadito/temporal/'+id;
  let reads=0;
  const sql={unsafe:async()=>{reads++;return [];}} as unknown as Parameters<typeof handlePagaditoTemporaryCheckout>[1]['sql'];
  const ctx={env,sql,activate:async()=>{throw Error('unexpected activation');},auth:{currentUser:async()=>null}};
  expect((await handlePagaditoTemporaryCheckout(new Request(url),ctx))?.status).toBe(403);
  expect(reads).toBe(0);
  const account={...ctx,auth:{currentUser:async()=>({id,email:'another-customer@example.invalid',roles:['CLIENT']})}};
  expect((await handlePagaditoTemporaryCheckout(new Request(url),account))?.status).toBe(404);
  expect(reads).toBe(1);
  const crossOrigin = new Request(url,{method:'POST',headers:{origin:host==='direcciones.lat'?'https://direcciones507.com':'https://direcciones.lat','content-type':'application/json'}});
  expect((await handlePagaditoTemporaryCheckout(crossOrigin,account))?.status).toBe(403);
  expect(reads).toBe(1);
 }
});


test('the isolated fingerprint frame targets the exact checkout origin on each official host',async()=>{
 for(const host of ['direcciones.lat','direcciones507.com','www.direcciones.lat','www.direcciones507.com']){
  const origin='https://'+host;
  const sql={unsafe:async()=>[{starts_on:'2099-01-01',ends_on:'2099-01-02',event_timezone:'America/Panama',status:'DRAFT',country_code:'PA',payment_order_id:null}]} as unknown as Parameters<typeof handlePagaditoTemporaryCheckout>[1]['sql'];
  const ctx={env,sql,activate:async()=>{throw Error('unexpected activation');},auth:{currentUser:async()=>({id,roles:['CLIENT']})}};
  for(const transport of ['https://','http://']){
   const response=await handlePagaditoTemporaryCheckout(new Request(transport+host+'/panel/pagadito/temporal/'+id),ctx);
   expect(response?.status).toBe(200);
   const html=await response!.text();
   expect(html).toContain("parent.postMessage({pagaditoFingerprint:session},'"+origin+"')");
   expect(html).toContain("event.source!==frame.contentWindow||event.origin!=='null'");
   expect(html).not.toContain("parent.postMessage({pagaditoFingerprint:session},'*')");
  }
 }
});
