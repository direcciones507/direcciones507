import {adminBillingExempt} from './admin-billing-policy';
/**
 * PostgreSQL persistence for Dirección Temporal.
 * Development only: requires reviewed migration and route/auth wiring.
 * Payment confirmation must be performed by a verified provider callback,
 * never by a browser-supplied flag or this repository's createDraft method.
 */
import {randomBytes} from 'node:crypto';
import type {Sql} from 'postgres';
import {isTemporaryEventPalette,temporaryEventPalette} from './temporary-event-palettes';
import {validateTemporaryEventDraft,eventSlug,type TemporaryEventDraft} from './temporary-event-draft';
import {canPublishTemporaryEvent,publicEventStatus,temporaryEventQuote,temporaryEventDuration,eventIsExpired} from './temporary-event-lifecycle';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const requireUuid=(id:string)=>{if(!uuid.test(id))throw Error('INVALID_ID')};
export const dbDate=(value:unknown):string=>{
 if(value instanceof Date){if(Number.isNaN(value.valueOf()))throw Error('INVALID_DB_DATE');return value.toISOString().slice(0,10)}
 if(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value))return value;
 throw Error('INVALID_DB_DATE');
};
type EventRow={id:string;slug:string;status:'DRAFT'|'AWAITING_PAYMENT'|'ACTIVE'|'EXPIRED'|'CANCELLED';starts_on:string;ends_on:string;event_timezone:string;payment_order_id:string|null;payment_confirmed_at:string|null};
export function createTemporaryEventRepository(sql:Sql){
 return {
  async createDraft(ownerId:string,input:unknown):Promise<{id:string;slug:string;status:'DRAFT'}>{
   requireUuid(ownerId);
   const x:TemporaryEventDraft=validateTemporaryEventDraft(input);
   const palette=x.palette&&x.palette!=='APPROVED'?x.palette:null;
   // The DB unique index resolves the extremely unlikely slug collision.
   for(let attempt=0;attempt<3;attempt++){
    const slug=eventSlug(x.title,randomBytes(10).toString('hex'));
    try{
     const rows=await sql.unsafe(`INSERT INTO ad507.temporary_events
     (owner_user_id,slug,title,description,responsible_name,responsible_email,responsible_phone,
     public_contact_name,public_contact_phone,public_contact_consent,country_code,region,municipality,locality,
     reference,latitude,longitude,starts_on,ends_on,event_timezone,hours_description,status,price_cents${palette?',palette':''})
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,'DRAFT',$22${palette?',$23':''})
     RETURNING id,slug,status`,[
      ownerId,slug,x.title,x.description,x.responsibleName,x.responsibleEmail,x.responsiblePhone,
      x.publicContactConsent?x.publicContactName:null,x.publicContactConsent?x.publicContactPhone:null,
      x.publicContactConsent,x.countryCode,x.province,x.district,x.corregimiento,x.reference,
      x.latitude,x.longitude,x.startsOn,x.endsOn,x.timezone,x.hours,temporaryEventQuote(x.startsOn,x.endsOn).amountCents,...(palette?[palette]:[])]);
     return rows[0] as unknown as {id:string;slug:string;status:'DRAFT'};
    }catch(error){
     if((error as {code?:string}).code==='23505')continue;
     throw error;
    }
   }
   throw Error('EVENT_SLUG_COLLISION');
  },
  async publishAdmin(ownerId:string,eventId:string,now=new Date()){
   requireUuid(ownerId);requireUuid(eventId);
   return sql.begin(async tx=>{
    if(!await adminBillingExempt(tx,ownerId))throw Error('FORBIDDEN');
    const rows=await tx.unsafe('SELECT * FROM ad507.temporary_events WHERE id=$1 AND owner_user_id=$2 FOR UPDATE',[eventId,ownerId]);const e=rows[0];if(!e)throw Error('EVENT_NOT_FOUND');
    if(e.status==='ACTIVE')return {id:e.id,slug:e.slug,status:e.status};
    if(!['DRAFT','AWAITING_PAYMENT'].includes(e.status))throw Error('EVENT_NOT_EDITABLE');
    temporaryEventDuration(dbDate(e.starts_on),dbDate(e.ends_on));if(eventIsExpired(dbDate(e.ends_on),e.event_timezone,now))throw Error('EVENT_NOT_PUBLISHABLE');
    const photos=await tx.unsafe('SELECT slot FROM ad507.temporary_event_media WHERE event_id=$1',[eventId]);
    if(photos.length<1||photos.length>3||!photos.some(p=>p.slot===1))throw Error('PRIMARY_PHOTO_REQUIRED');
    await tx.unsafe("UPDATE ad507.temporary_events SET status='ACTIVE',admin_published_by=$2::uuid,admin_published_at=now(),updated_at=now() WHERE id=$1",[eventId,ownerId]);
    await tx.unsafe("INSERT INTO ad507.audit_log(actor_user_id,actor_type,action,entity_type,entity_id) VALUES($1::uuid,'ADMIN','ADMIN_TEMPORARY_PUBLISHED','TEMPORARY_EVENT',$2)",[ownerId,eventId]);
    return {id:e.id,slug:e.slug,status:'ACTIVE'};
   });
  },
  async rescheduleAdmin(ownerId:string,eventId:string,input:unknown,now=new Date()){
   requireUuid(ownerId);requireUuid(eventId);
   const {startsOn,endsOn,previousStartsOn,previousEndsOn}=(input??{}) as Record<string,unknown>;
   if([startsOn,endsOn,previousStartsOn,previousEndsOn].some(value=>typeof value!=='string'))throw Error('INVALID_EVENT_DATE');
   const start=startsOn as string,end=endsOn as string;
   const quote=temporaryEventQuote(start,end);
   return sql.begin(async tx=>{
    if(!await adminBillingExempt(tx,ownerId))throw Error('FORBIDDEN');
    const [event]=await tx.unsafe('SELECT * FROM ad507.temporary_events WHERE id=$1 AND owner_user_id=$2 FOR UPDATE',[eventId,ownerId]);
    if(!event||!['ACTIVE','EXPIRED'].includes(event.status)||!event.admin_published_at||event.payment_order_id)throw Error('EVENT_NOT_EDITABLE');
    const oldStart=dbDate(event.starts_on),oldEnd=dbDate(event.ends_on);
    if(eventIsExpired(end,event.event_timezone,now))throw Error('EVENT_NOT_PUBLISHABLE');
    if(oldStart===start&&oldEnd===end&&event.status==='ACTIVE')return {id:event.id,slug:event.slug,status:'ACTIVE'};
    if(oldStart!==previousStartsOn||oldEnd!==previousEndsOn||end<=oldEnd)throw Error('EVENT_NOT_EDITABLE');
    const [photo]=await tx.unsafe('SELECT slot FROM ad507.temporary_event_media WHERE event_id=$1 AND slot=1',[eventId]);
    if(!photo)throw Error('PRIMARY_PHOTO_REQUIRED');
    await tx.unsafe("UPDATE ad507.temporary_events SET starts_on=$2,ends_on=$3,price_cents=$4,status='ACTIVE',updated_at=now() WHERE id=$1", [eventId,start,end,quote.amountCents]);
    await tx.unsafe(`INSERT INTO ad507.audit_log(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
     VALUES($1::uuid,'ADMIN','ADMIN_TEMPORARY_RESCHEDULED','TEMPORARY_EVENT',$2,
     jsonb_build_object('previousStartsOn',$3::text,'previousEndsOn',$4::text,'startsOn',$5::text,'endsOn',$6::text))`,
     [ownerId,eventId,oldStart,oldEnd,start,end]);
    return {id:event.id,slug:event.slug,status:'ACTIVE'};
   });
  },
  async photos(eventId:string){
   requireUuid(eventId);
   return sql.unsafe('SELECT slot,object_key FROM ad507.temporary_event_media WHERE event_id=$1 ORDER BY slot',[eventId]);
  },
  async savePhoto(ownerId:string,eventId:string,slot:number,key:string,size:number){
   requireUuid(ownerId);requireUuid(eventId);
   if(!Number.isInteger(slot)||slot<1||slot>3)throw Error('INVALID_PHOTO_SLOT');
   return sql.begin(async tx=>{
    const rows=await tx.unsafe("SELECT id,status,to_jsonb(e)->>'admin_published_by' AS admin_published_by FROM ad507.temporary_events e WHERE id=$1 AND owner_user_id=$2 AND status IN ('DRAFT','ACTIVE') FOR UPDATE",[eventId,ownerId]);
    if(rows[0]?.status==='ACTIVE'&&!await adminBillingExempt(tx,ownerId))throw Error('FORBIDDEN');
    if(!rows.length)throw Error('EVENT_NOT_EDITABLE');
    await tx.unsafe(`INSERT INTO ad507.temporary_event_media(event_id,slot,object_key,mime_type,byte_size) VALUES($1,$2,$3,'image/webp',$4)
     ON CONFLICT(event_id,slot) DO UPDATE SET object_key=excluded.object_key,byte_size=excluded.byte_size`,[eventId,slot,key,size]);
   });
  },
  async updateDraft(ownerId:string,eventId:string,input:unknown){
   requireUuid(ownerId);requireUuid(eventId);const x=validateTemporaryEventDraft(input);
   const existing=await sql.unsafe('SELECT * FROM ad507.temporary_events WHERE id=$1 AND owner_user_id=$2',[eventId,ownerId]);const live=existing[0];
   const adminEdit=live?.status==='ACTIVE'&&await adminBillingExempt(sql,ownerId);
   if(adminEdit&&(x.startsOn!==dbDate(live.starts_on)||x.endsOn!==dbDate(live.ends_on)||x.timezone!==live.event_timezone))throw Error('EVENT_NOT_EDITABLE');
   const paletteUpdate=!!x.palette&&(x.palette!=='APPROVED'||live?.palette!==undefined);
   const rows=await sql.unsafe(`UPDATE ad507.temporary_events SET title=$3,description=$4,responsible_name=$5,responsible_email=$6,responsible_phone=$7,
    public_contact_name=$8,public_contact_phone=$9,public_contact_consent=$10,country_code=$11,region=$12,municipality=$13,locality=$14,
    reference=$15,latitude=$16,longitude=$17,starts_on=$18,ends_on=$19,event_timezone=$20,hours_description=$21,price_cents=$22,updated_at=now()${paletteUpdate?',palette=$24':''}
    WHERE id=$1 AND owner_user_id=$2 AND (status='DRAFT' OR $23::boolean AND status='ACTIVE') RETURNING id,slug,status`,[eventId,ownerId,x.title,x.description,x.responsibleName,x.responsibleEmail,x.responsiblePhone,x.publicContactConsent?x.publicContactName:null,x.publicContactConsent?x.publicContactPhone:null,x.publicContactConsent,x.countryCode,x.province,x.district,x.corregimiento,x.reference,x.latitude,x.longitude,x.startsOn,x.endsOn,x.timezone,x.hours,temporaryEventQuote(x.startsOn,x.endsOn).amountCents,adminEdit,...(paletteUpdate?[x.palette==='APPROVED'?null:x.palette]:[])]);
   if(!rows.length)throw Error('EVENT_NOT_EDITABLE');return rows[0];
  },
  async updatePublishedPalette(ownerId:string,eventId:string,value:unknown){
   requireUuid(ownerId);requireUuid(eventId);
   if(!isTemporaryEventPalette(value))throw Error('UNAPPROVED_EVENT_PALETTE');
   const rows=await sql.unsafe(`UPDATE ad507.temporary_events SET palette=$3,updated_at=now()
    WHERE id=$1 AND owner_user_id=$2 AND status='ACTIVE' AND ends_on>=(now() AT TIME ZONE event_timezone)::date RETURNING id,slug,status`,
    [eventId,ownerId,value==='APPROVED'?null:value]);
   if(!rows.length)throw Error('EVENT_NOT_EDITABLE');
   return rows[0];
  },
  async getOwned(ownerId:string,eventId:string){
   requireUuid(ownerId);requireUuid(eventId);
   const rows=await sql.unsafe('SELECT * FROM ad507.temporary_events WHERE id=$1 AND owner_user_id=$2',[eventId,ownerId]);
   return rows[0]??null; // PRIVATE owner-only row; never serialize through public routes.
  },
  async getPublic(slug:string,now=new Date()){
   if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))return null;
   const rows=await sql.unsafe(`SELECT id,slug,title,description,public_contact_name,public_contact_phone,
     public_contact_consent,country_code,region,municipality,locality,reference,latitude,longitude,
     starts_on,ends_on,event_timezone,hours_description,status,payment_confirmed_at,to_jsonb(e)->>'admin_published_at' AS admin_published_at,to_jsonb(e)->>'palette' AS palette
     FROM ad507.temporary_events e WHERE slug=$1`,[slug]);
   const x=rows[0] as any;if(!x)return null;
   const state=publicEventStatus(x.status,dbDate(x.ends_on),x.event_timezone,now);
   if(state==='UNPUBLISHED'||!x.payment_confirmed_at&&!x.admin_published_at)return null;
   // Never return responsible_name/email/phone.
   return {id:x.id,slug:x.slug,title:x.title,description:x.description,palette:temporaryEventPalette(x.palette),
    publicContactName:x.public_contact_consent?x.public_contact_name:null,
    publicContactPhone:x.public_contact_consent?x.public_contact_phone:null,
    countryCode:x.country_code,province:x.region,district:x.municipality,corregimiento:x.locality,
    reference:x.reference,latitude:x.latitude==null?null:Number(x.latitude),longitude:x.longitude==null?null:Number(x.longitude),
    startsOn:dbDate(x.starts_on),endsOn:dbDate(x.ends_on),timezone:x.event_timezone,hours:x.hours_description,
    status:state,paymentConfirmedAt:x.payment_confirmed_at,adminPublishedAt:x.admin_published_at};
  },
  /**
   * Called only after a trusted payment adapter independently verifies and persists
   * the provider receipt. The adapter must authenticate IPN, amount, currency,
   * order ownership and idempotency before invoking this method.
   */
  async activateVerified(eventId:string,orderId:string,now=new Date()):Promise<boolean>{
   requireUuid(eventId);requireUuid(orderId);
   return sql.begin(async tx=>{
    const rows=await tx.unsafe(`SELECT id,status,starts_on,ends_on,event_timezone,payment_order_id,
      payment_confirmed_at FROM ad507.temporary_events WHERE id=$1 FOR UPDATE`,[eventId]);
    const e=rows[0] as unknown as EventRow|undefined;if(!e)return false;
    if(e.status==='ACTIVE')return e.payment_order_id===orderId&&!!e.payment_confirmed_at;
    if(e.payment_order_id!==orderId)return false;
    const count=await tx.unsafe(`SELECT count(*)::int AS total,
      count(*) FILTER (WHERE slot=1)::int AS primary_count
      FROM ad507.temporary_event_media WHERE event_id=$1`,[eventId]);
    const allowed=canPublishTemporaryEvent({status:e.status,paymentOrderId:e.payment_order_id,
      paymentConfirmedAt:e.payment_confirmed_at,startsOn:dbDate(e.starts_on),
      endsOn:dbDate(e.ends_on),timezone:e.event_timezone,now,
      photoCount:Number(count[0].total),hasPrimaryPhoto:Number(count[0].primary_count)===1});
    if(!allowed)return false;
    await tx.unsafe(`UPDATE ad507.temporary_events SET status='ACTIVE',updated_at=now()
      WHERE id=$1 AND status='AWAITING_PAYMENT'`,[eventId]);
    return true;
   });
  }
 };
}
