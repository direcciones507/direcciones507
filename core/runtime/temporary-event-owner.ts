import {temporaryPaymentCountryAllowed} from './country-configuration';
import {pagaditoDeclined} from './pagadito-decline';
import {createTemporaryEventRefunds} from './temporary-event-ledger';
import {temporaryEventQuote} from './temporary-event-lifecycle';
import QRCode from 'qrcode';
import type {Sql} from 'postgres';
import {createTemporaryEventRepository,dbDate} from './temporary-event-repository';
import {temporaryEventPalette} from './temporary-event-palettes';
import {renderTemporaryEventPage} from './temporary-event-page';
import type {createTemporaryEventMedia} from './temporary-event-media';
import {temporaryYappyRetryAllowed,type createTemporaryEventPayment} from './temporary-event-payment';
export type EventServices={media?:ReturnType<typeof createTemporaryEventMedia>|null;payment?:ReturnType<typeof createTemporaryEventPayment>|null;adminExempt?:boolean};
export async function eventOwnerRoute(req:Request,sql:Sql,userId:string,services:EventServices):Promise<Response>{
 const url=new URL(req.url),origin=url.protocol==='http:'&&req.headers.get('x-forwarded-proto')==='https'?'https://'+url.host:url.origin,match=url.pathname.match(/^\/v1\/user\/temporary-events\/([a-f0-9-]{36})(?:\/(preview|photos|payment|refund|publish|reschedule))?$/)!;
 const [,id,action]=match,repository=createTemporaryEventRepository(sql);
 const fail=(status:number,error:string)=>Response.json({ok:false,error},{status,headers:{'cache-control':'no-store'}});
 const event=await repository.getOwned(userId,id);if(!event)return fail(404,'EVENT_NOT_FOUND');
 const readJson=async()=>{const text=await req.text();if(text.length>24000)throw Error('INVALID_PAYLOAD_SIZE');return JSON.parse(text)};
 if(action==='reschedule'&&req.method==='POST'){
  if(!services.adminExempt)return fail(403,'FORBIDDEN');
  return Response.json({ok:true,event:await repository.rescheduleAdmin(userId,id,await readJson())},{headers:{'cache-control':'no-store'}});
 }
 if(action==='publish'&&req.method==='POST')return Response.json({ok:true,event:await repository.publishAdmin(userId,id)});
 if(services.adminExempt&&['payment','refund'].includes(action))return fail(409,'ADMIN_PAYMENT_EXEMPT');
 if(!action&&req.method==='GET'){
  let paymentStatus:string|null=null,paymentRetryAllowed=false,paymentDeclined=false;
  const quote=temporaryEventQuote(dbDate(event.starts_on),dbDate(event.ends_on));
  if(event.payment_order_id&&!services.adminExempt){
   const orders=await sql.unsafe('SELECT id,amount_cents,currency,status,provider_reference,provider_order_id,confirmed_at,environment FROM ad507.temporary_event_orders WHERE id=$1 AND event_id=$2',[event.payment_order_id,id]);
   if(!orders[0]||orders[0].currency!=='USD'||![799,1299,1999].includes(orders[0].amount_cents))return fail(503,'INVALID_PAYMENT_ORDER');
   quote.amountCents=orders[0].amount_cents;
   paymentStatus=orders[0].status;
   paymentDeclined=pagaditoDeclined(orders[0]);
   paymentRetryAllowed=temporaryPaymentCountryAllowed(event.country_code)&&event.status==='AWAITING_PAYMENT'&&(paymentDeclined||await temporaryYappyRetryAllowed(sql,orders[0]));
  }
  const notifications=event.payment_order_id&&!services.adminExempt?await sql.unsafe("SELECT metadata,created_at FROM ad507.audit_log WHERE entity_type='TEMPORARY_EVENT_ORDER' AND entity_id=$1 AND action='TEMPORARY_EVENT_NOTIFICATION' ORDER BY id",[event.payment_order_id]):[];
  return Response.json({ok:true,billingExempt:!!services.adminExempt,quote:services.adminExempt?null:quote,paymentStatus,paymentRetryAllowed,paymentDeclined,notifications,photoSlots:(await repository.photos(id)).map(p=>Number(p.slot)),event:{...event,starts_on:dbDate(event.starts_on),ends_on:dbDate(event.ends_on)}},{headers:{'cache-control':'no-store'}});
 }
 if(!action&&req.method==='PUT'){
  const input=await readJson();
  const updated=input&&Object.keys(input).length===1&&Object.hasOwn(input,'palette')
   ?await repository.updatePublishedPalette(userId,id,input.palette)
   :await repository.updateDraft(userId,id,input);
  return Response.json({ok:true,...updated},{headers:{'cache-control':'no-store'}});
 }
 if(action==='photos'&&req.method==='POST'){
  if(event.status!=='DRAFT'&&!(services.adminExempt&&event.status==='ACTIVE'))return fail(409,'EVENT_NOT_EDITABLE');
  if(!services.media)return fail(503,'R2_NOT_CONFIGURED');
  const reader=req.body?.getReader();if(!reader)return fail(400,'INVALID_IMAGE');
  let size=0;const parts:Uint8Array[]=[];
  try{while(true){const next=await reader.read();if(next.done)break;size+=next.value.length;if(size>8*1024*1024+65536){await reader.cancel();return fail(413,'IMAGE_TOO_LARGE')}parts.push(next.value)}}finally{reader.releaseLock()}
  const data=await new Response(Buffer.concat(parts),{headers:{'content-type':req.headers.get('content-type')??''}}).formData();
  const file=data.get('photo'),slot=Number(data.get('slot'));
  if(!(file instanceof File)||!Number.isInteger(slot)||slot<1||slot>3)return fail(400,'INVALID_IMAGE');
  const stored=await services.media.upload(id,new Uint8Array(await file.arrayBuffer()),file.type);
  await repository.savePhoto(userId,id,slot,stored.key,stored.size);return Response.json({ok:true,slot});
 }
 if(action==='preview'&&req.method==='GET'){
  const photos=await repository.photos(id);
  if(url.searchParams.has('photo')){
   const p=photos.find(x=>String(x.slot)===url.searchParams.get('photo'));if(!p||!services.media)return fail(404,'PHOTO_NOT_FOUND');
   return new Response(await services.media.read(p.object_key),{headers:{'content-type':'image/webp','cache-control':'no-store','x-content-type-options':'nosniff'}});
  }
  const draft={palette:temporaryEventPalette(event.palette),title:event.title,description:event.description,responsibleName:'',responsibleEmail:'',responsiblePhone:'',countryCode:event.country_code,province:event.region,district:event.municipality,corregimiento:event.locality,reference:event.reference,latitude:event.latitude==null?null:Number(event.latitude),longitude:event.longitude==null?null:Number(event.longitude),startsOn:dbDate(event.starts_on),endsOn:dbDate(event.ends_on),timezone:event.event_timezone,hours:event.hours_description,publicContactConsent:event.public_contact_consent,publicContactName:event.public_contact_name,publicContactPhone:event.public_contact_phone};
  const nonce=crypto.randomUUID().replaceAll('-','');
  return new Response(renderTemporaryEventPage({draft,slug:event.slug,status:'ACTIVE',paymentConfirmedAt:null,preview:true,qrPngDataUrl:await QRCode.toDataURL('https://direcciones.lat/evento/'+event.slug,{width:640,margin:4}),photos:photos.map(p=>origin+url.pathname+'?photo='+p.slot)}).replaceAll('<script>','<script nonce="'+nonce+'">').replace('<script id="continuous-gallery-script">','<script id="continuous-gallery-script" nonce="'+nonce+'">'),{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-robots-tag':'noindex, nofollow','content-security-policy':"default-src 'self'; img-src 'self' https: data:; script-src 'nonce-"+nonce+"'; object-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"}});
 }
 if(action==='refund'&&req.method==='POST'){
  if(!event.payment_order_id)return fail(409,'PAID_ORDER_REQUIRED');
  const input=await readJson();return Response.json({ok:true,...await createTemporaryEventRefunds(sql).request(event.payment_order_id,input.requestId)});
 }
 if(action==='payment'&&req.method==='POST'){
  if(!services.payment)return fail(503,'EVENT_PAYMENTS_DISABLED');
  const input=await readJson();return Response.json({ok:true,...await services.payment.initialize(userId,id,input.alias)});
 }
 return fail(405,'METHOD_NOT_ALLOWED');
}
