import {pagaditoCertifiedBadgeResponse} from '../pagadito-certified-badge';
import {paymentPage} from '../payment-ui';
import {handlePagaditoTemporaryCheckout} from '../pagadito-temporary-checkout-route';
const id='11111111-1111-4111-8111-111111111111';
await Bun.write('/tmp/ad507-commercial-fixture.html',paymentPage(id,'test',false,true));
const env={
 AD507_PAGADITO_ENVIRONMENT:'production',AD507_PAGADITO_ENABLED:'true',
 AD507_PAGADITO_PRODUCTION_APPROVED:'true',AD507_PAGADITO_PRODUCTION_RELEASE_ENABLED:'true',
 AD507_PAGADITO_PRODUCTION_UID:'visual-fixture',AD507_PAGADITO_PRODUCTION_WSK:'visual-fixture',
 AD507_TEMPORARY_EVENTS_ENABLED:'true',
};
const sql={unsafe:async()=>[{starts_on:'2030-01-01',ends_on:'2030-01-12',event_timezone:'America/Panama',status:'DRAFT',country_code:'PA'}]} as unknown as Parameters<typeof handlePagaditoTemporaryCheckout>[1]['sql'];
const card=await handlePagaditoTemporaryCheckout(new Request('https://direcciones.lat/panel/pagadito/temporal/'+id),{
 sql,env,auth:{currentUser:async()=>({id,roles:['CLIENT']})},activate:async()=>{},
});
if(!card?.ok)throw Error('PAGADITO_VISUAL_FIXTURE_FAILED');
await Bun.write('/tmp/ad507-pagadito-card.html',await card.text());
await Bun.write('/tmp/ad507-pagadito-csp.txt',card.headers.get('content-security-policy')??'');

for(const size of ['m','l']){
 const badge=pagaditoCertifiedBadgeResponse(new Request('https://direcciones.lat/assets/pagadito-certified/'+size));
 if(!badge?.ok)throw Error('PAGADITO_BADGE_FIXTURE_FAILED');
 const body=await badge.text();
 if(!body.includes('size='+size+'&amp;_idioma=es'))throw Error('PAGADITO_BADGE_SIZE_MISMATCH');
 await Bun.write('/tmp/ad507-pagadito-badge-'+size+'.html',body);
 await Bun.write('/tmp/ad507-pagadito-badge-csp.txt',badge.headers.get('content-security-policy')??'');
}
