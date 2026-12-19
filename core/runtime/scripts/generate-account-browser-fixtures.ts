import {handleRequestRoutes} from '../request-routes';
import {handleTemporaryEventRoutes} from '../temporary-event-routes';
import {renderTemporaryEventDraftForm,temporaryEventDraftClientScript} from '../temporary-event-form';
import {renderNewPublicAddress} from '../new-address-publication';
import {writeFileSync,readFileSync} from 'node:fs';
import {handleUserPanel,commercialEntryHtml,adminCreationHtml} from '../user-panel';
import {paymentPage} from '../payment-ui';
const fixtures:any={};
// Browser fixtures exercise the complete existing flows; the hidden-by-default state is covered by unit tests.
process.env.AD507_TEMPORARY_EVENTS_ENABLED='true';
process.env.AD507_RADAR_PUBLIC_ENABLED='true';
for(const [name,url] of Object.entries({pa:'https://direcciones507.com/panel',latam:'https://direcciones.lat/panel?country=PA&origin=507',cr:'https://direcciones.lat/panel?country=CR',plan:'https://direcciones.lat/panel?country=PA&origin=507&selectedPlan=BUSINESS_PREMIUM_PRO'})){
 const response=await handleUserPanel(new Request(url),null as any,null as any);
 fixtures[name]={html:await response!.text(),headers:Object.fromEntries(response!.headers)};
}
// A dedicated fixture exercises the compact rented-pages action and the closed-by-default orders disclosure.
const rankRentEnabled=process.env.AD507_RANK_RENT_ENABLED,rankRentPublic=process.env.AD507_RANK_RENT_PUBLIC_ENABLED;
process.env.AD507_RANK_RENT_ENABLED='true';process.env.AD507_RANK_RENT_PUBLIC_ENABLED='true';
const ordersPanel=await handleUserPanel(new Request('https://direcciones.lat/panel?country=PA'),null as any,null as any);
fixtures.panelOrders={html:await ordersPanel!.text(),headers:Object.fromEntries(ordersPanel!.headers)};
if(rankRentEnabled===undefined)delete process.env.AD507_RANK_RENT_ENABLED;else process.env.AD507_RANK_RENT_ENABLED=rankRentEnabled;
if(rankRentPublic===undefined)delete process.env.AD507_RANK_RENT_PUBLIC_ENABLED;else process.env.AD507_RANK_RENT_PUBLIC_ENABLED=rankRentPublic;
fixtures.commercial={html:commercialEntryHtml(true,new URL('https://direcciones.lat/')),headers:{}};
fixtures.payment={html:paymentPage('11111111-1111-4111-8111-111111111111','production'),headers:{}};
fixtures.paymentWithCard={html:paymentPage('11111111-1111-4111-8111-111111111111','production',false,true),headers:{}};
const oldEvents=process.env.AD507_TEMPORARY_EVENTS_ENABLED;process.env.AD507_TEMPORARY_EVENTS_ENABLED='true';fixtures.admin={html:adminCreationHtml(),headers:{}};if(oldEvents===undefined)delete process.env.AD507_TEMPORARY_EVENTS_ENABLED;else process.env.AD507_TEMPORARY_EVENTS_ENABLED=oldEvents;
fixtures.adminEvent={html:renderTemporaryEventDraftForm('/v1/user/temporary-events',false,true)+'<script>'+temporaryEventDraftClientScript+'</script>',headers:{}};
const eventForm=await handleTemporaryEventRoutes(new Request('https://direcciones.lat/panel/evento/nuevo'),{
 enabled:true,sql:null as any,auth:{currentUser:async()=>({id:'11111111-1111-4111-8111-111111111111',roles:['CLIENT']})},
});
if(eventForm?.status!==200)throw Error('TEMPORARY_FORM_FIXTURE_UNAVAILABLE');
fixtures.temporaryMap={html:await eventForm.text(),headers:Object.fromEntries(eventForm.headers)};
fixtures.businessIcons={html:renderNewPublicAddress({code:'AD507-N12345678',name:'Icon fixture',reference:'Synthetic',description:null,commercialDescription:null,type:'BUSINESS',plan:{code:'BUSINESS_PREMIUM_PRO',name:'Premium Pro'},url:'https://direcciones.lat/AD507-N12345678/',coordinates:{latitude:8,longitude:-80},phone:'+50760000000',landlinePhone:null,hours:'8 a 4',socials:[],media:[],publication:null,extras:{countryCode:'PA',historical:false,postalCode:null}} as any),headers:{}};
fixtures.historicalBusinessIcons={html:renderNewPublicAddress({code:'AD507-N12345678',name:'Icon fixture',reference:'Synthetic',description:null,commercialDescription:null,type:'BUSINESS',plan:{code:'BUSINESS_PREMIUM_PRO',name:'Premium Pro'},url:'https://direcciones507.com/ad507-n12345678/',coordinates:{latitude:8,longitude:-80},phone:'+50760000000',landlinePhone:null,hours:'8 a 4',socials:[],media:[],publication:null,extras:{countryCode:'PA',historical:true,historicalContact:true,postalCode:null}} as any),headers:{}};
fixtures.home507={html:readFileSync(new URL('../../../index.html',import.meta.url),'utf8'),headers:{}};
const previewId='11111111-1111-4111-8111-111111111111';
const previewContext={enabled:true,sql:null,auth:{currentUser:async()=>({id:previewId,roles:['CLIENT']})},r2:null,
 repository:{read:async()=>({type:'BUSINESS',status:'DRAFT',name:'Dirección guardada de prueba',countryCode:'PA',latitude:8,longitude:-80,
 publicCode:'prueba-guardada',extras:{plan:'BUSINESS_PREMIUM_PRO',workflow:'PAYMENT_PENDING'},media:[],socials:[]})}};
const previewRequest=new Request('https://direcciones.lat/v1/user/requests/'+previewId+'/preview');
const draftPreview=await handleRequestRoutes(previewRequest,previewContext as any);
if(draftPreview?.status!==200||!draftPreview.headers.get('cache-control')?.includes('no-store'))throw Error('PRIVATE_PREVIEW_FIXTURE_UNAVAILABLE');
const guest=await handleRequestRoutes(previewRequest,{...previewContext,auth:{currentUser:async()=>null}} as any);
if(guest?.status!==401)throw Error('PRIVATE_PREVIEW_REQUIRES_SESSION');
fixtures.premiumDraftPreview={html:await draftPreview.text(),headers:Object.fromEntries(draftPreview.headers)};
writeFileSync(process.env.ACCOUNT_FIXTURES||'/tmp/ad507-account-fixtures.json',JSON.stringify(fixtures));
