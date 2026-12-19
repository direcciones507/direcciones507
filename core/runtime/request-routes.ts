import QRCode from 'qrcode';
import {renderNewPublicAddress} from './new-address-publication';
import {readRequestBody} from './request-body';
export {readRequestBody} from './request-body';
import {annualServiceDisconnected,ANNUAL_POLICY} from './annual-service';
import {disconnectedAddressResponse} from './disconnected-address';
import {adminBillingExempt} from './admin-billing-policy';
import {personalizedCode,verifyHistoricalCustomCode,assertCodeAvailable} from './custom-public-code';
import {requireLegalAcceptance} from './legal';
import { createAddressEditing } from './address-editing';
import type { Sql } from 'postgres';
import type { createGeneralAuth } from './general-auth';
import type { createRequestRepository } from './request-repository';
import { createRequestMediaStorage } from './request-media';
import type { R2Settings } from './r2-storage';
import { renderCommercialBridge } from './commercial-migration';
import type { RequestFile } from './request-validation';
import { yappyPaymentsEnabled } from './payment-policy';
import { archiveUnprocessedRequest } from './request-archive';

// Commercial workflow stays off unless production explicitly enables it.
export const REQUEST_WORKFLOW_ENABLED=process.env.AD507_COMMERCIAL_WORKFLOW_ENABLED === 'true';
const maxBody=49*1024*1024;
const limits=new Map<string,{at:number;count:number}>();
export async function parseRequestForm(req:Request) {
  if(!req.headers.get('content-type')?.startsWith('multipart/form-data;'))throw Error('INVALID_REQUEST');
  const declared=req.headers.get('content-length');if(declared&&(!/^\d+$/.test(declared)||Number(declared)>maxBody))throw Error('PAYLOAD_TOO_LARGE');
  const bytes=await readRequestBody(req,maxBody);
  const data=await new Request(req.url,{method:'POST',headers:{'content-type':req.headers.get('content-type')!},body:bytes}).formData();
  if([...data.keys()].some(k=>!['payload','logo','photos'].includes(k))||data.getAll('payload').length!==1)throw Error('INVALID_REQUEST');
  const payload=data.get('payload');if(typeof payload!=='string'||payload.length>64000)throw Error('INVALID_REQUEST');
  let raw:unknown;try{raw=JSON.parse(payload);}catch{throw Error('INVALID_REQUEST');}
  const files:RequestFile[]=[];
  for(const name of ['logo','photos'])for(const file of data.getAll(name)){if(!(file instanceof File)||!file.size||file.size>8*1024*1024||files.length>=6)throw Error('INVALID_IMAGE');files.push({role:name==='logo'?'logo':'photo',mime:file.type,bytes:new Uint8Array(await file.arrayBuffer())});}
  return {raw,files};
}
export async function handleRequestRoutes(req:Request,context:{enabled:boolean;sql:Sql;auth:Pick<ReturnType<typeof createGeneralAuth>,'currentUser'>;repository:ReturnType<typeof createRequestRepository>;r2:R2Settings|null;fetch?:typeof fetch}):Promise<Response|null> {
  const url=new URL(req.url),adminCreate=url.pathname==='/v1/admin/requests'&&req.method==='POST',submit=url.pathname==='/v1/user/requests'||adminCreate;
  const edit=url.pathname.match(/^\/v1\/(user|admin)\/requests\/([a-f0-9-]{36})\/(edit|history|location-approve|location-reject)$/);
  const availability=url.pathname==='/v1/user/code-availability';
  const residential=url.pathname.match(/^\/v1\/user\/requests\/([a-f0-9-]{36})\/residential(\/qr\.png)?$/);
  const userQr=url.pathname.match(/^\/v1\/user\/requests\/([a-f0-9-]{36})\/qr\.png$/);
  const preview=url.pathname.match(/^\/v1\/user\/requests\/([a-f0-9-]{36})\/preview$/);
  const userDetail=url.pathname.match(/^\/v1\/user\/requests\/([a-f0-9-]{36})$/);
  const userArchive=url.pathname.match(/^\/v1\/user\/requests\/([a-f0-9-]{36})\/archive$/);
  const userMedia=url.pathname.match(/^\/v1\/user\/requests\/([a-f0-9-]{36})\/media\/([a-f0-9-]{36})$/);
  const action=url.pathname.match(/^\/v1\/admin\/requests\/([a-f0-9-]{36})\/(approve|reject|publish|transfer|rollback|archive-place)$/);
  const bridge=url.pathname.match(/^\/v1\/admin\/requests\/([a-f0-9-]{36})\/bridge$/);
  const detail=url.pathname.match(/^\/v1\/admin\/requests\/([a-f0-9-]{36})$/)||userDetail;
  const media=url.pathname.match(/^\/v1\/admin\/requests\/([a-f0-9-]{36})\/media\/([a-f0-9-]{36})$/)||userMedia;
  if(!preview&&!submit&&!action&&!detail&&!media&&!bridge&&!edit&&!userArchive&&!availability&&!residential&&!userQr)return null;
  const respond=(status:number,value:unknown)=>Response.json(value,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
  if(!context.enabled)return respond(503,{ok:false,error:'USER_PANEL_SUBMISSION_NOT_ENABLED'});
  if(req.method!==(submit||action||userArchive||(edit&&edit[3]!=='history')?'POST':'GET'))return respond(405,{ok:false,error:'METHOD_NOT_ALLOWED'});
  try {
    // Railway terminates TLS before Bun. Keep the URL host authoritative (never
    // x-forwarded-host), using the same HTTPS proxy condition as general-auth.
    const requestOrigin=url.protocol==='http:'&&req.headers.get('x-forwarded-proto')==='https'?'https://'+url.host:url.origin;
    if(req.headers.get('sec-fetch-site')==='cross-site'||(req.method==='POST'&&req.headers.get('origin')!==requestOrigin)||(req.headers.has('origin')&&req.headers.get('origin')!==requestOrigin))return respond(403,{ok:false,error:'ORIGIN_DENIED'});
    const user=await context.auth.currentUser(req);if(!user)return respond(401,{ok:false,error:'UNAUTHENTICATED'});
    const canCreateCommercial=adminCreate&&user.roles.includes('COMMERCIAL');
    if(!((submit&&!adminCreate||preview||userDetail||userMedia||userArchive||availability||residential||userQr||edit?.[1]==='user')?(user.roles.includes('CLIENT')||user.roles.includes('ADMIN')):user.roles.includes('ADMIN'))&&!canCreateCommercial)return respond(403,{ok:false,error:'FORBIDDEN'});
    const now=Date.now();for(const [id,item]of limits)if(now-item.at>60000)limits.delete(id);
    const item=limits.get(user.id);if(item&&++item.count>20||!item&&limits.size>=1024)return respond(429,{ok:false,error:'RATE_LIMITED'});if(!item)limits.set(user.id,{at:now,count:1});
    if(availability){
      const id=url.searchParams.get('id')??'00000000-0000-0000-0000-000000000000',plan=url.searchParams.get('plan')??'',name=url.searchParams.get('name')??'';
      if(id!=='00000000-0000-0000-0000-000000000000'){const row=await context.repository.read(user.id,id);if(row.extras?.migration||!row.canEdit||row.extras?.plan!==plan)throw Error('FORBIDDEN');}
      const code=personalizedCode(plan,name);await verifyHistoricalCustomCode(code,context.fetch);await assertCodeAvailable(context.sql,id,code);
      return respond(200,{ok:true,available:true,code});
    }
    if(userArchive)return respond(200,{ok:true,request:await archiveUnprocessedRequest(context.sql,user.id,userArchive[1])});
    if(edit){
      const editor=createAddressEditing(context.sql,{r2:context.r2,fetch:context.fetch}),isAdmin=edit[1]==='admin';
      if(edit[3]==='history')return respond(200,{ok:true,history:await editor.history(user.id,edit[2],isAdmin)});
      if(edit[3]==='edit'){const {raw,files}=await parseRequestForm(req);return respond(200,{ok:true,request:await editor.edit(user.id,edit[2],raw,files,isAdmin)});}
      if(!isAdmin)return respond(403,{ok:false,error:'FORBIDDEN'});
      const raw=JSON.parse((await readRequestBody(req,4096)).toString('utf8'));return respond(200,{ok:true,request:await editor.reviewLocation(user.id,edit[2],raw,edit[3]==='location-approve')});
    }
    if(adminCreate&&req.headers.get('content-type')?.startsWith('application/json')){const body=JSON.parse((await readRequestBody(req,64000)).toString('utf8'));if(!body||Object.keys(body).length!==1||!body.historicalSnapshot)throw Error('INVALID_REQUEST');return respond(200,{ok:true,request:await context.repository.stageHistorical(user.id,req.headers.get('idempotency-key')??'',body.historicalSnapshot)});}
    if(submit){const {raw,files}=await parseRequestForm(req);const exempt=user.roles.includes('ADMIN')&&await adminBillingExempt(context.sql,user.id);if(!adminCreate&&!exempt){if((raw as any)?.plan==='BUSINESS_PREMIUM')throw Error('INVALID_PLAN');(raw as any).legalAcceptance=requireLegalAcceptance(raw);}const result=await context.repository[adminCreate||exempt?'createAdmin':'submit'](user.id,req.headers.get('idempotency-key')??'',raw,files);return respond(200,{ok:true,request:result,...(yappyPaymentsEnabled(process.env)&&REQUEST_WORKFLOW_ENABLED&&!adminCreate&&!exempt&&result.workflow==='PAYMENT_PENDING'?{paymentUrl:'/panel/payments/'+result.id}:{})});}
    if(bridge){await context.repository.read(user.id,bridge[1]);const rows=await context.sql.unsafe("SELECT legacy_payload FROM ad507.addresses WHERE id=$1::uuid AND source='USER_REQUEST' AND request_data->>'origin'='HISTORICAL_IMPORT'",[bridge[1]]);if(!rows.length)throw Error('REQUEST_NOT_FOUND');return new Response(renderCommercialBridge(rows[0].legacy_payload,bridge[1],requestOrigin),{headers:{'content-type':'text/html; charset=utf-8','content-disposition':'attachment; filename="'+rows[0].legacy_payload.code+'.html"','cache-control':'no-store','x-content-type-options':'nosniff'}});}
    if(residential){
      const [row]=await context.sql.unsafe(`SELECT a.name,a.reference,a.latitude,a.longitude,a.request_data
       FROM ad507.addresses a JOIN ad507.address_ownership o ON o.address_id=a.id
       WHERE a.id=$1::uuid AND o.user_id=$2::uuid AND o.ownership_role='OWNER'
         AND a.source='USER_REQUEST' AND a.address_type='RESIDENTIAL' AND a.status='ACTIVE'
         AND a.publication_receipt IS NOT NULL`,[residential[1],user.id]);
      if(!row||row.request_data?.migration||row.request_data?.annualService?.policy!==ANNUAL_POLICY)throw Error('REQUEST_NOT_FOUND');
      if(annualServiceDisconnected(row.request_data))return disconnectedAddressResponse(req,!residential[2]);
      const headers={'cache-control':'no-store','x-robots-tag':'noindex, nofollow','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'"};
      if(residential[2]){
        const link='https://direcciones.lat/v1/user/requests/'+residential[1]+'/residential';
        return new Response(new Uint8Array(await QRCode.toBuffer(link,{width:640,margin:4})),{headers:{...headers,'content-type':'image/png','content-disposition':'attachment; filename="residencial-qr.png"'}});
      }
      const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!));
      const map=row.latitude!=null&&row.longitude!=null?'https://www.google.com/maps/search/?api=1&amp;query='+encodeURIComponent(row.latitude+','+row.longitude):null;
      return new Response('<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Dirección residencial privada</title></head><body><main><h1>'+escape(row.name)+'</h1><p>'+escape(row.reference)+'</p>'+(map?'<a href="'+map+'">Ver ubicación</a>':'')+'<p><a href="/panel">Volver a Mi panel</a></p></main></body></html>',{headers:{...headers,'content-type':'text/html; charset=utf-8'}});
    }
    if(preview){
      const id=preview[1],draft=await context.repository.read(user.id,id);
      if(draft.type!=='BUSINESS'||draft.status!=='DRAFT'||draft.extras?.plan!=='BUSINESS_PREMIUM_PRO'||draft.extras?.workflow!=='PAYMENT_PENDING'||draft.extras?.migration)throw Error('REQUEST_NOT_FOUND');
      const code=draft.publicCode||'BORRADOR';
      const html=renderNewPublicAddress({code,type:'BUSINESS',name:draft.name,reference:draft.reference,description:draft.description,commercialDescription:draft.commercialDescription,
        coordinates:{latitude:draft.latitude==null?null:Number(draft.latitude),longitude:draft.longitude==null?null:Number(draft.longitude)},phone:draft.phone,landlinePhone:draft.landlinePhone,hours:draft.hours,
        plan:{code:'BUSINESS_PREMIUM_PRO',name:'Premium Pro'},capabilities:{},socials:draft.socials,
        media:draft.media.filter(m=>m.status==='READY').map(m=>({type:m.type,url:'/v1/user/requests/'+id+'/media/'+m.id})),
        url:requestOrigin+url.pathname,advertising:null,businessContent:undefined,publication:null,
        extras:{publicCode:code,historical:false,countryCode:draft.countryCode,postalCode:draft.extras.postalCode??null,territory:draft.extras.territory??null}},true);
      return new Response(html,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'private, no-store','x-robots-tag':'noindex, nofollow','referrer-policy':'no-referrer','x-content-type-options':'nosniff','content-security-policy':"frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}});
    }
    if(userQr){
      const request=await context.repository.read(user.id,userQr[1]);
      if(!request.publicUrl||!['BUSINESS','PLACE'].includes(request.type))throw Error('REQUEST_NOT_FOUND');
      const png=await QRCode.toBuffer(request.publicUrl,{width:640,margin:4,errorCorrectionLevel:'M'});
      return new Response(new Uint8Array(png),{headers:{'content-type':'image/png','cache-control':'no-store','x-content-type-options':'nosniff','content-disposition':'inline; filename="direccion-qr.png"'}});
    }
    if(detail){
      const request=await context.repository.read(user.id,detail[1]);
      const qrUrl=request.publicUrl&&['BUSINESS','PLACE'].includes(request.type)?'/v1/user/requests/'+detail[1]+'/qr.png':undefined;
      return respond(200,{ok:true,request:{...request,...(qrUrl?{qrUrl}:{})}});
    }
    if(media){
      if(!context.r2)throw Error('R2_NOT_READY');
      // Revalidate actual association and actor in the storage authorizer before GET.
      await context.repository.read(user.id,media[1]);
      const rows=await context.sql.unsafe("SELECT storage_key,media_type FROM ad507.address_media WHERE id=$1::uuid AND address_id=$2::uuid AND upload_status='READY'",[media[2],media[1]]);if(!rows.length)throw Error('REQUEST_NOT_FOUND');
      const file=await createRequestMediaStorage(context.sql,user.id,context.r2,context.fetch).readPrivate({ownerId:user.id,addressId:media[1],role:rows[0].media_type==='LOGO'?'logo':'photo',storageKey:rows[0].storage_key});
      return new Response(file.bytes,{headers:{'content-type':'image/webp','cache-control':'no-store','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; sandbox"}});
    }
    if(action![2]==='archive-place'){
      const result=await context.sql.begin(async tx=>{
        const rows=await tx.unsafe("SELECT a.id::text,a.code,a.status,a.address_type,a.request_data FROM ad507.addresses a WHERE a.id=$1::uuid AND a.source='USER_REQUEST' FOR UPDATE",[action![1]]);
        const place=rows[0];
        if(!place||place.address_type!=='PLACE'||place.request_data?.migration||place.status==='DRAFT'&&!place.request_data?.createdByAdmin)throw Error('REQUEST_NOT_FOUND');
        if(place.status==='ARCHIVED')throw Error('INVALID_STATE_TRANSITION');
        await tx.unsafe("UPDATE ad507.addresses SET status='ARCHIVED',updated_at=now() WHERE id=$1::uuid",[place.id]);
        await tx.unsafe("INSERT INTO ad507.audit_log(actor_user_id,actor_type,action,entity_type,entity_id) VALUES($1::uuid,'ADMIN','PLACE_ARCHIVED','ADDRESS',$2::uuid)",[user.id,place.id]);
        return {id:place.id,status:'ARCHIVED'};
      });
      return respond(200,{ok:true,request:result});
    }
    if(action![2]==='transfer'){
      if(Number(req.headers.get('content-length')??0)>4096)throw Error('PAYLOAD_TOO_LARGE');
      const text=(await readRequestBody(req,4096)).toString('utf8');if(text.length>4096)throw Error('PAYLOAD_TOO_LARGE');
      const body=JSON.parse(text);if(!body||typeof body.expectedOwner!=='string'||typeof body.targetId!=='string'||Object.keys(body).some(k=>!['expectedOwner','targetId'].includes(k)))throw Error('INVALID_REQUEST');
      return respond(200,{ok:true,request:await context.repository.transfer(user.id,action[1],body.expectedOwner,body.targetId)});
    }
    const result=action![2]==='rollback'?await context.repository.rollbackHistorical(user.id,action![1]):action![2]==='publish'?await context.repository.publish(user.id,action![1]):await context.repository.review(user.id,action![1],action![2]==='approve'?'APPROVED':'REJECTED');
    return respond(200,{ok:true,request:result});
  } catch(error){
    // Bounded operational diagnosis: no request data, SQL, upstream message or secrets.
    if(action?.[2]==='publish'||edit?.[3]==='edit'){
      const failure=error as {name?:unknown;code?:unknown;stack?:unknown};
      const type=typeof failure.name==='string'&&/^[A-Za-z]{1,40}$/.test(failure.name)?failure.name:'Error';
      const code=typeof failure.code==='string'&&/^[A-Z0-9_]{1,50}$/.test(failure.code)?failure.code:null;
      const frame=typeof failure.stack==='string'?failure.stack.match(/(?:new-address-publication|request-repository|payment-repository|address-editing|r2-storage|image-processing|request-routes)\.ts:\d+:\d+/)?.[0]??null:null;
      const constraint=(failure as {constraint_name?:unknown}).constraint_name;
      const constraintName=typeof constraint==='string'&&/^[a-zA-Z0-9_]{1,100}$/.test(constraint)?constraint:null;
      console.warn(JSON.stringify({event:edit?.[3]==='edit'?'address_edit_failed':'publication_failed',type,code,frame,constraint:constraintName}));
    }
    const name=error instanceof Error?error.message:'';
    const status=name==='LEGAL_DOCUMENTS_NOT_READY'?503:name==='FORBIDDEN'?403:name==='REQUEST_NOT_FOUND'?404:['EDIT_CONFLICT','PAYMENT_CONFIRMATION_REQUIRED','IDEMPOTENCY_CONFLICT','INVALID_STATE_TRANSITION','APPROVAL_REQUIRED','MEDIA_INCOMPLETE','CANONICAL_CODE_COLLISION','OWNERSHIP_CONFLICT','PUBLICATION_STATE_CONFLICT'].includes(name)?409:['HISTORICAL_EDIT_NOT_ENABLED','PRODUCT_CODE_NAMESPACE_NOT_VERIFIED','COUNTRY_NOT_ENABLED','R2_NOT_READY','CANONICAL_PUBLICATION_NOT_READY','HISTORICAL_NAMESPACE_NOT_VERIFIED','HISTORICAL_REGISTRY_UNAVAILABLE','RESIDENTIAL_PUBLICATION_NOT_READY','PUBLICATION_UNCONFIRMED'].includes(name)?503:400;
    const safe=/^(R2_UPLOAD_FAILED|R2_REQUEST_FAILED|R2_CONFIGURATION_NOT_VERIFIED|MEDIA_FORBIDDEN|LEGAL_DOCUMENTS_NOT_READY|INVALID_LEGAL_ACCEPTANCE|EDIT_CONFLICT|HISTORICAL_EDIT_NOT_ENABLED|PRODUCT_CODE_NAMESPACE_NOT_VERIFIED|INVALID_[A-Z_]+|COUNTRY_NOT_ENABLED|CAPABILITY_VIOLATION|IDEMPOTENCY_CONFLICT|DUPLICATE_MEDIA|PLAN_NOT_FOUND|REQUEST_NOT_FOUND|FORBIDDEN|PAYLOAD_TOO_LARGE|R2_NOT_READY|R2_UPLOAD_FAILED|R2_REQUEST_FAILED|CANONICAL_PUBLICATION_NOT_READY|INVALID_STATE_TRANSITION|APPROVAL_REQUIRED|MEDIA_INCOMPLETE|CANONICAL_CODE_COLLISION|HISTORICAL_NAMESPACE_NOT_VERIFIED|HISTORICAL_REGISTRY_UNAVAILABLE|RESIDENTIAL_PUBLICATION_NOT_READY|OWNERSHIP_CONFLICT|ADMIN_CREATION_REQUIRED|HISTORICAL_DATA_CHANGED|HISTORICAL_MEDIA_UNVERIFIED|HISTORICAL_RESOURCE_UNAVAILABLE|MIGRATION_BRIDGE_NOT_VERIFIED|HISTORICAL_RESTORE_REQUIRED|PUBLICATION_STATE_CONFLICT|PUBLICATION_UNCONFIRMED|CANONICAL_CODE_INVALID)$/.test(name)?name:'REQUEST_OPERATION_FAILED';
    return respond(status,{ok:false,error:name==='PAYMENT_CONFIRMATION_REQUIRED'?name:safe});
  }
}
