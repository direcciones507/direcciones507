import type {Sql} from "postgres";
import {readRadarJson} from "./request-body";
import type {CoreAuth} from './auth';
import {createBusinessRoutes,createBusinessStore} from './business';
import {createModerationRoutes} from './moderation';
import {createModerationStore} from './moderation-repository';
import {createCategoryStore} from './category-catalog';
import {createCommercialManagement} from './commercial-management';
import {retireRadarPin} from './pin-retirement';
import {validateRegistration} from './registration';
import {createRadarRepository} from './repository';
import {createRadarAbuseChecks} from './abuse';
import {renderRadarTerritorialAdminPanel} from './territorial-admin-panel';
type Database=Parameters<typeof createBusinessStore>[0];
const origin='https://direcciones.lat';
const adminOrigins=new Set([origin,'https://cuenta.direcciones507.com']);
export function coreRadarAdminEnabled(env:Record<string,string|undefined>){
 return ['RADAR_ENABLED','RADAR_OWNERSHIP_ENABLED','RADAR_BUSINESS_DETAILS_ENABLED','RADAR_CORE_ADMIN_ENABLED'].every(key=>env[key]==='true');
}
// Adapt existing stores and CORE identity. No second administration or session.
export function createCoreRadarAdmin(db:Database,auth:CoreAuth,env:Record<string,string|undefined>){
 const enabled=coreRadarAdminEnabled(env),origins=new Set([origin]);
 const moderation=createModerationRoutes(createModerationStore(db,true),auth,origins,enabled);
 const business=createBusinessRoutes(createBusinessStore(db),auth,origins,enabled);
 const json=(status:number,data:unknown)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-robots-tag':'noindex'}});
 return async(req:Request):Promise<Response|null>=>{
  const url=new URL(req.url),admin=url.pathname==='/v1/admin/radar',territorialPanel=url.pathname==='/v1/admin/radar/territorial-panel',verification=url.pathname==='/v1/user/radar/verification',management=url.pathname==='/v1/user/radar/business',cover=url.pathname==='/v1/user/radar/business/cover';
  if(!admin&&!territorialPanel&&!verification&&!management&&!cover)return null;
  if(!adminOrigins.has('https://'+url.hostname)||url.username||url.password||
   !(url.protocol==='https:'&&(!url.port||url.port==='443')||url.protocol==='http:'&&(!url.port||url.port==='8080')&&req.headers.get('x-forwarded-proto')==='https'))return json(403,{error:'FORBIDDEN'});
  if(!enabled)return json(503,{error:'RADAR_ADMIN_DISABLED'});
  if(territorialPanel){
   if(req.method!=='GET')return json(405,{error:'METHOD_NOT_ALLOWED'});
   if(env.RADAR_TERRITORIAL_REVIEW_ENABLED!=='true')return json(503,{error:'TERRITORIAL_REVIEW_DISABLED'});
   const viewer=await auth.currentUser(req);
   if(!viewer?.roles.includes('ADMIN'))return json(403,{error:'FORBIDDEN'});
   const nonce=crypto.randomUUID().replaceAll('-','');
   return new Response(renderRadarTerritorialAdminPanel(nonce),{headers:{
    'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-robots-tag':'noindex, nofollow',
    'content-security-policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'none'; connect-src 'self'; img-src 'self' data:; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'"
   }});
  }
  if(cover){
   const {createRadarCoverRoutes}=await import('./cover-routes');
   return createRadarCoverRoutes(db as Sql,auth,env,'https://'+url.hostname)(req);
  }
  if(req.method!=='POST')return json(405,{error:'METHOD_NOT_ALLOWED'});
  if(req.headers.get('origin')!=='https://'+url.hostname)return json(403,{error:'FORBIDDEN'});
  const user=await auth.currentUser(req);
  if(!user||admin&&!user.roles.includes('ADMIN'))return json(403,{error:'FORBIDDEN'});
  const parsed=await readRadarJson(req,admin&&env.RADAR_TERRITORIAL_BATCH_ENABLED==="true"?24576:management?8192:2048);if(!parsed.ok)return json(parsed.status,{error:parsed.error});
  const body=parsed.body as any;
  try{
   if(admin&&body?.action==='delete_pending'){
    if(Object.keys(body).some(k=>!['action','id','confirmName','confirmed'].includes(k))||typeof body.id!=='string'||!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.id)||typeof body.confirmName!=='string'||!body.confirmName.trim()||body.confirmName.length>160||body.confirmed!==true)return json(400,{error:'CONFIRM_REQUIRED'});
    // Restrict physical deletion to a single unpublished, unlinked record. Lock
    // it before inspecting every inbound FK (including future schemas) to avoid cascades.
    const status=await (db as Sql).begin(async tx=>{
     const [target]=await tx.unsafe("SELECT id,name,country,latitude,longitude,created_at,account_ref::text AS account_ref FROM radar.establishments WHERE id=$1::uuid AND name=$2::text AND NOT published AND digital_address_ref IS NULL FOR UPDATE",[body.id,body.confirmName]);
     if(!target)return 'protected_or_missing';
     const refs=await tx.unsafe(`SELECT n.nspname AS schema_name,t.relname AS table_name,c.confdeltype AS delete_rule,
      EXISTS(SELECT 1 FROM pg_constraint d WHERE d.contype='f' AND d.confrelid=t.oid) AS has_children,
      format('%I.%I',n.nspname,t.relname) AS relation,
      format('%I',a.attname) AS column_name,cardinality(c.conkey) AS child_count,cardinality(c.confkey) AS parent_count,p.attname AS parent_column
      FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
      JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=c.conkey[1]
      JOIN pg_attribute p ON p.attrelid=c.confrelid AND p.attnum=c.confkey[1]
      WHERE c.contype='f' AND c.confrelid='radar.establishments'::regclass`,[]);
     const cleanup:string[]=[];
     const ownProfileColumns:Record<string,string>={registration_profiles:'submitted_by',business_details:'updated_by',owner_private_declarations:'submitted_by'};
     // Media references are intentionally independent of the establishment FK.
     const [mediaTable]=await tx.unsafe("SELECT to_regclass('radar.cover_objects') IS NOT NULL AS present",[]);
     if(mediaTable?.present&&(await tx.unsafe("SELECT 1 FROM radar.cover_objects WHERE establishment_id=$1::uuid LIMIT 1",[body.id])).length)return 'protected_media';
     for(const ref of refs){
      if(Number(ref.child_count)!==1||Number(ref.parent_count)!==1||ref.parent_column!=='id')return 'protected_dependency';
      // Identifiers are quoted by PostgreSQL from its own catalog; user input stays parameterized.
      const linked=await tx.unsafe('SELECT 1 FROM '+ref.relation+' WHERE '+ref.column_name+'=$1::uuid LIMIT 1',[body.id]);
      if(!linked.length)continue;
      const column=ref.schema_name==='radar'&&Object.hasOwn(ownProfileColumns,ref.table_name)?ownProfileColumns[ref.table_name]:null;
      // Only the same ADMIN's own unpublished registration/detail/declaration may be removed.
      // Never allow arbitrary cascades, other owners, orders, reports, territorial history or media.
      if(target.account_ref!==user.id||!column||ref.delete_rule!=='c'||ref.has_children!==false||ref.column_name!=='establishment_id')return 'protected_dependency';
      const foreign=await tx.unsafe('SELECT 1 FROM '+ref.relation+' WHERE '+ref.column_name+'=$1::uuid AND '+column+' IS DISTINCT FROM $2::uuid LIMIT 1',[body.id,user.id]);
      if(foreign.length)return 'protected_dependency';
      cleanup.push(ref.table_name);
     }
     const removed=await tx.unsafe("DELETE FROM radar.establishments WHERE id=$1::uuid AND name=$2::text AND NOT published AND digital_address_ref IS NULL RETURNING id",[body.id,body.confirmName]);
     if(removed.length!==1)throw Error('RADAR_PENDING_DELETE_NOT_APPLIED');
     await tx.unsafe("INSERT INTO ad507.audit_log(actor_user_id,actor_type,action,entity_type,entity_id,before_json) VALUES($1::uuid,'ADMIN','RADAR_PENDING_DELETED','radar_establishment',$2::text,jsonb_build_object('name',$3::text,'country',$4::text,'latitude',$5::double precision,'longitude',$6::double precision,'ownProfileTables',$7::text::jsonb))",[user.id,body.id,target.name,target.country,target.latitude,target.longitude,JSON.stringify(cleanup)]);
     return 'deleted';
    });
    return status==='deleted'?json(200,{ok:true,status}):json(409,{error:'PENDING_DELETE_PROTECTED',reason:status});
   }
   if(admin&&body?.action==='territorial_approve_categorized'){
    const options=['restaurant','fonda','bar','nightclub','lounge','karaoke','rooftop','cafe','pizza','fast-food','bakery'];
    if(env.RADAR_TERRITORIAL_REVIEW_ENABLED!=='true'||env.RADAR_TERRITORIAL_APPROVAL_ENABLED!=='true')return json(503,{error:'TERRITORIAL_APPROVAL_DISABLED'});
    if(!body||Object.keys(body).some(k=>!['action','sourceId','confirmName','category','evidenceReviewed'].includes(k))||
       typeof body.sourceId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(body.sourceId)||
       typeof body.confirmName!=='string'||!body.confirmName.trim()||body.confirmName.length>160||
       typeof body.category!=='string'||!options.includes(body.category)||body.evidenceReviewed!==true)
      return json(400,{error:'REVIEW_CONFIRMATION_REQUIRED'});
    if(env.RADAR_CATEGORY_CATALOG_ENABLED==='true'&&
       !await createCategoryStore(db).lookup(body.category,true))
       return json(409,{error:'CATEGORY_NOT_AVAILABLE'});
    try{
     const outcome=await (db as Sql).begin(async tx=>{
      const [candidate]=await tx.unsafe("SELECT name,establishment_id,discarded_at FROM radar.territorial_review WHERE source_id=$1::text FOR UPDATE",[body.sourceId]);
      if(!candidate||candidate.name!==body.confirmName)return 'not_found';
      if(candidate.discarded_at!==null)return 'discarded';
      if(candidate.establishment_id!==null)return 'already_published';
      const [r]=await tx.unsafe("SELECT radar.approve_territorial_review($1::text,$2::uuid) AS status",[body.sourceId,user.id]);
      if(r?.status!=='published')return String(r?.status??'approval_failed');
      const updated=await tx.unsafe("UPDATE radar.establishments SET category=$1::text WHERE id=(SELECT establishment_id FROM radar.territorial_review WHERE source_id=$2::text) AND account_ref IS NULL AND published=true RETURNING id::text",[body.category,body.sourceId]);
      if(updated.length!==1)throw Error('RADAR_TERRITORIAL_CATEGORY_UPDATE_FAILED');
      await tx.unsafe("INSERT INTO ad507.audit_log(actor_user_id,actor_type,action,entity_type,entity_id,after_json) VALUES($1::uuid,'ADMIN','RADAR_TERRITORIAL_CATEGORY_CONFIRMED','radar_establishment',$2::text,jsonb_build_object('sourceId',$3::text,'category',$4::text))",[user.id,updated[0].id,body.sourceId,body.category]);
      return 'published';
     });
     if(outcome==='published')return json(201,{status:'published',category:body.category});
     if(outcome==='daily_limit')return json(429,{error:'DAILY_PUBLICATION_LIMIT'});
     return json(409,{error:outcome});
    }catch(error){
     console.error('RADAR_TERRITORIAL_CATEGORIZED_APPROVAL_FAILED');
     return json(503,{error:'TERRITORIAL_PUBLICATION_UNAVAILABLE'});
    }
   }
   if(admin&&['territorial_list','territorial_approve','territorial_budget','territorial_discard','territorial_authorize_batch','territorial_correct_coordinates'].includes(body?.action)){
    if(env.RADAR_TERRITORIAL_REVIEW_ENABLED!=='true')return json(503,{error:'TERRITORIAL_REVIEW_DISABLED'});
    if(body.action==='territorial_budget'){
     if(Object.keys(body).length!==1)return json(400,{error:'INVALID_ACTION'});
     const [row]=await db.unsafe("SELECT count(*)::int AS reserved FROM radar.territorial_search_reservations WHERE reserved_at>=date_trunc('month',clock_timestamp() AT TIME ZONE 'America/Panama') AT TIME ZONE 'America/Panama'",[]);
     return json(200,{reserved:Number(row?.reserved??0),limit:700});
    }
    const {createTerritorialReviewRoutes}=await import('./territorial-review-routes');
    const target=new URL('/v1/radar/admin/territorial-review','https://'+url.hostname);
    const payload={...body,action:body.action.slice('territorial_'.length)};
    const adapted=new Request(target,{method:'POST',headers:{origin:'https://'+url.hostname,'content-type':'application/json'},body:JSON.stringify(payload)});
    // Identity has already been authenticated and the exact same-origin ADMIN checked above.
    const result=await createTerritorialReviewRoutes(db,{currentUser:async()=>user},adminOrigins,env)(adapted);
    return result??json(404,{error:'NOT_FOUND'});
   }
   if(admin&&body?.action==='annual_orders_list'){
    if(env.RADAR_COMMERCIAL_MODEL_ENABLED!=='true')return json(404,{error:'NOT_FOUND'});
    if(typeof body.id!=='string'||!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.id))return json(400,{error:'INVALID_ID'});
    const {radarAnnualHistory}=await import('./annual-memberships');
    return json(200,{items:await radarAnnualHistory(db,body.id)});
   }
   if(admin&&body?.action==='simulated_orders_list'){
    const {radarPromotionSimulationEnabled}=await import('./order-simulation');
    if(!radarPromotionSimulationEnabled(env))return json(404,{error:'NOT_FOUND'});
    if(typeof body.id!=='string'||!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.id))return json(400,{error:'INVALID_ID'});
    const items=await db.unsafe(`SELECT e.name AS establishment,COALESCE(NULLIF(u.display_name,''),'Cuenta sin nombre') AS owner,
     s.product,s.amount_cents AS "amountCents",s.created_at AS "createdAt",
     s.confirmed_at AS "simulationConfirmedAt",s.simulated_until AS "endsAt",
     CASE WHEN s.confirmed_at IS NULL THEN 'PENDING' WHEN s.simulated_until<=now() THEN 'EXPIRED' ELSE 'CONFIRMED' END AS status
     FROM radar.simulated_orders s JOIN radar.establishments e ON e.id=s.establishment_id
     JOIN ad507.users u ON u.id=s.ordering_account
     WHERE e.id=$1::uuid ORDER BY s.created_at DESC,s.id LIMIT 100`,[body.id]);
    return json(200,{items});
   }
   if(admin&&body?.action==='campaigns_list'){
    if(env.RADAR_COMMERCIAL_MODEL_ENABLED!=='true')return json(503,{error:'RADAR_COMMERCIAL_DISABLED'});
    if(typeof body.id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.id))return json(400,{error:'INVALID_ID'});
    const items=await db.unsafe(`SELECT kind,starts_at AS "startsAt",ends_at AS "endsAt",
     CASE WHEN status<>'APPROVED' THEN status WHEN ends_at<=now() THEN 'EXPIRED'
      WHEN starts_at>now() THEN 'SCHEDULED' ELSE 'ACTIVE' END AS status
     FROM radar.campaigns WHERE establishment_id=$1::uuid ORDER BY starts_at DESC,id LIMIT 100`,[body.id]);
    return json(200,{items});
   }
   if(admin&&body?.action==='owner_private_inspect'){
    if(env.RADAR_OWNER_PRIVATE_ENABLED!=='true')return json(503,{error:'OWNER_PRIVATE_DISABLED'});
    if(typeof body.id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.id))return json(400,{error:'INVALID_ID'});
    const rows=await db.unsafe(`SELECT e.name,d.legal_name AS "legalName",d.tax_identifier AS "taxId",d.country
     FROM radar.owner_private_declarations d JOIN radar.establishments e ON e.id=d.establishment_id
     WHERE d.establishment_id=$1::uuid LIMIT 1`,[body.id]);
    return rows.length?json(200,{item:rows[0]}):json(404,{error:'NOT_FOUND'});
   }
   if(admin&&['categories_list','categories_save'].includes(body?.action)){
    if(env.RADAR_CATEGORY_CATALOG_ENABLED!=='true')return json(503,{error:'CATEGORY_CATALOG_DISABLED'});
    const store=createCategoryStore(db);
    if(body.action==='categories_list')return json(200,await store.list());
    return await store.save(user.id,body.entry)?json(200,{ok:true}):json(400,{error:'INVALID_CATEGORY'});
   }
   if(management){
    if(env.RADAR_REGISTRATION_PROFILES_ENABLED!=='true')return json(503,{error:'PROFILE_MANAGEMENT_DISABLED'});
    if(['promotion_simulation_status','promotion_simulation_request'].includes(body?.action)){
     const {manageRadarPromotionSimulation,radarPromotionSimulationEnabled}=await import('./order-simulation');
     if(!radarPromotionSimulationEnabled(env))return json(404,{error:'NOT_FOUND'});
     const result=await manageRadarPromotionSimulation(db as Sql,user.id,body);
     return result?json(result.stale?409:200,result):json(403,{error:'FORBIDDEN'});
    }
    if(body?.action==='catalog'){
     if(env.RADAR_CATEGORY_CATALOG_ENABLED!=='true')return json(200,{dynamic:false});
     return json(200,{dynamic:true,...await createCategoryStore(db).list()});
    }
    if(body?.action==='register'){
     // Reuse the same CORE session, category validation, admission policy and
     // Radar repository as the canonical map registration endpoint.
     if(!body.draft||typeof body.draft!=='object'||Array.isArray(body.draft)||body.draft.registrationKind!=='owner')return json(400,{error:'INVALID_ESTABLISHMENT'});
     if(new TextEncoder().encode(JSON.stringify(body.draft)).byteLength>4608)return json(413,{error:'INVALID_INPUT'});
     const catalog=env.RADAR_CATEGORY_CATALOG_ENABLED==='true'?createCategoryStore(db):undefined;
     const category=body.draft.category;
     const unit=catalog&&typeof category==='string'?await catalog.lookup(category.trim(),true):undefined;
     if(catalog&&!unit)return json(400,{error:'INVALID_CATEGORY'});
     const draft=validateRegistration(body.draft,unit,env.RADAR_OWNER_PRIVATE_ENABLED==='true');
     if(!draft||draft.registrationKind!=='owner')return json(400,{error:'INVALID_ESTABLISHMENT'});
     if(!await createRadarAbuseChecks(db).registrationAllowed(user.id))return json(429,{error:'REGISTRATION_RATE_LIMIT'});
     try{
      const id=await createRadarRepository(db,true,undefined,true,true,env.RADAR_OWNER_PRIVATE_ENABLED==='true').register(draft,user.id);
      return id?json(201,{id,status:'published'}):json(409,{error:'DUPLICATE'});
     }catch(error){
      if((error as {code?:string})?.code==='42P01')return json(503,{error:'OWNER_REGISTRATION_DISABLED'});
      if((error as {code?:string})?.code==='P4290')return json(429,{error:'REGISTRATION_RATE_LIMIT'});
      throw error;
     }
    }
    if(!body||!['inspect','update','availability','retire'].includes(body.action)||typeof body.id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.id))return json(400,{error:'INVALID_ACTION'});
    if(body.action==='retire'){
     if(typeof body.confirmName!=='string'||!body.confirmName.trim()||body.confirmName.length>160)return json(400,{error:'CONFIRM_REQUIRED'});
     const retired=await retireRadarPin(db,body.id,user.id,body.confirmName);
     return retired?json(200,{ok:true,retired:true}):json(403,{error:'RETIRE_UNAVAILABLE'});
    }
    const store=createCommercialManagement(db,env.RADAR_CATEGORY_CATALOG_ENABLED==="true"?createCategoryStore(db):undefined);
    if(body.action==='inspect'){const item=await store.inspect(body.id,user.id);return item?json(200,{item}):json(403,{error:'OWNER_REQUIRED'});}
    if(body.action==='availability'){
     if(!Object.hasOwn(body,'quantity'))return json(400,{error:'INVALID_QUANTITY'});
     const result=await store.updateAvailability(body.id,user.id,body.quantity);
     return result==='UPDATED'?json(200,{ok:true}):json(result==='INVALID_QUANTITY'?400:403,{error:result});
    }
    const allowed=await store.inspect(body.id,user.id);
    if(!allowed)return json(403,{error:'OWNER_REQUIRED'});
    // Commercial availability is available to the original declarant; verification is separate.
    const result=allowed.verified?await store.update(body.id,user.id,body.profile,body.availability):await store.updateSubmitted(body.id,user.id,body.profile,body.availability);
    return result==='UPDATED'?json(200,{ok:true}):json(result==='INVALID_PROFILE'?400:403,{error:result});
   }
   if(admin&&body?.action==='overview'){
    const offset=body.offset??0,q=body.q??'';
    if(!Number.isInteger(offset)||offset<0||offset>100000||typeof q!=='string'||q.length>100)return json(400,{error:'INVALID_QUERY'});
    const filter=" AND strpos(lower(e.name),lower($1::text))>0";
    const requests=await db.unsafe(`SELECT r.establishment_id AS id,r.account_ref::text AS "accountRef",r.reason,
     e.name,e.country,COALESCE(NULLIF(u.display_name,''),'Cuenta sin nombre') AS "accountName"
     FROM radar.ownership_requests r JOIN radar.establishments e ON e.id=r.establishment_id
     JOIN ad507.users u ON u.id=r.account_ref WHERE e.published
     AND NOT EXISTS(SELECT 1 FROM radar.verified_owners o WHERE o.establishment_id=e.id)
     ${filter} ORDER BY r.created_at,r.establishment_id,r.account_ref LIMIT 100 OFFSET $2`,[q,offset]);
    const owners=await db.unsafe(`SELECT o.establishment_id AS id,o.account_ref::text AS "accountRef",e.name,e.country,
     COALESCE(NULLIF(u.display_name,''),'Cuenta sin nombre') AS "accountName"
     FROM radar.verified_owners o JOIN radar.establishments e ON e.id=o.establishment_id
     JOIN ad507.users u ON u.id=o.account_ref WHERE true ${filter} ORDER BY o.verified_at DESC,o.establishment_id LIMIT 100 OFFSET $2`,[q,offset]);
    const pending=await db.unsafe(`SELECT e.id,e.name,e.category,e.country,e.latitude,e.longitude,e.created_at AS "createdAt",(e.digital_address_ref IS NULL) AS "mayDelete" FROM radar.establishments e WHERE NOT e.published ${filter} ORDER BY e.created_at,e.id LIMIT 100 OFFSET $2`,[q,offset]);
    const establishments=await db.unsafe(`SELECT e.id,e.name,e.country FROM radar.establishments e WHERE e.published ${filter} ORDER BY e.created_at,e.id LIMIT 100 OFFSET $2`,[q,offset]);
    return json(200,{requests,owners,pending,establishments,offset,hasMore:[requests,owners,pending,establishments].some(rows=>rows.length===100)});
   }
   // Limit actions here; the old protected endpoints remain until migration of UI is verified.
   if(verification&&body?.action!=='claim'||admin&&!['verify_owner','revoke_owner','publish'].includes(body?.action))return json(400,{error:'INVALID_ACTION'});
   const target=new URL(admin?'/v1/radar/admin/moderation':'/v1/radar/business',origin);
   // Internal fixed-path adapter retains authenticated request headers and body.
   // The trusted internal adapter uses the canonical origin only after exact host, Origin and ADMIN checks.
   const internalHeaders=new Headers(req.headers);internalHeaders.set('origin',origin);
   const adapted=new Request(target,{method:'POST',headers:internalHeaders,body:JSON.stringify(body)});
   const result=admin?await moderation(adapted):await business(adapted);
   return result??json(404,{error:'NOT_FOUND'});
  }catch{return json(503,{error:'RADAR_ADMIN_UNAVAILABLE'});}
 };
}

export function installCoreRadarAdmin(doc:any=document,send:any=(body:unknown)=>fetch('/v1/admin/radar',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),privateEnabled=false,commercialEnabled=false,simulationEnabled=false,territorialApprovalEnabled=false,territorialBatchesEnabled=false){
 const tile=doc.getElementById('radarTile'),view=doc.getElementById('radarView'),out=doc.getElementById('radarAdminRows');if(!tile||!view||!out)return;
 const text=(tag:string,value:string)=>{const n=doc.createElement(tag);n.textContent=value;return n;};
 let offset=0,query='';
 const load=async()=>{
  view.classList.remove('hidden');out.replaceChildren(text('p','Cargando Radar…'));
  try{
   const response=await send({action:'overview',offset,q:query});if(!response.ok)throw Error();const data=await response.json();out.replaceChildren();
   for(const [key,title] of [['requests','Verificación voluntaria pendiente'],['owners','Titularidad autorizada'],['pending','Publicaciones pendientes anteriores'],['establishments','Establecimientos publicados']]){
    out.append(text('h3',title));const items=Array.isArray(data[key])?data[key]:[];
    if(!items.length)out.append(text('p','Sin registros en esta lista.'));
    for(const item of items){
     const row=doc.createElement('article');row.className='tile';
     row.append(text('h4',String(item.name||'Establecimiento')),text('p',String(item.country||'')+(item.accountName?' · '+String(item.accountName):'')));
     if(item.reason)row.append(text('p',String(item.reason)));
     if(privateEnabled){
      const inspect=doc.createElement('button');inspect.type='button';inspect.className='btn';inspect.textContent='Consultar identificación privada';
      const privateStatus=text('p','');privateStatus.setAttribute('role','status');
      inspect.onclick=async()=>{
       if(privateStatus.dataset.loaded==='true'){privateStatus.textContent='';privateStatus.dataset.loaded='false';return;}
       inspect.disabled=true;privateStatus.textContent='Consultando…';
       try{const response=await send({action:'owner_private_inspect',id:item.id});if(!response.ok)throw Error();const data=(await response.json()).item;
        privateStatus.textContent='Nombre legal: '+String(data.legalName||'')+' · Identificación tributaria: '+String(data.taxId||'')+' · País: '+String(data.country||'');
        privateStatus.dataset.loaded='true';
       }catch{privateStatus.textContent='Sin identificación privada disponible o función aún desactivada.';}
       finally{inspect.disabled=false;}
      };
      row.append(inspect,privateStatus);
     }

     if(key==='establishments'){
      if(commercialEnabled){
       const button=text('button','Consultar promociones');
       button.type='button';button.className='btn';
       const history=doc.createElement('div');history.setAttribute('aria-live','polite');
       button.onclick=async()=>{
        button.disabled=true;history.replaceChildren(text('p','Consultando promociones…'));
        try{
         const response=await send({action:'campaigns_list',id:item.id});if(!response.ok)throw Error();
         const {items}=await response.json();
         const states:any={DRAFT:'Borrador',CANCELLED:'Cancelada',EXPIRED:'Vencida',SCHEDULED:'Programada',ACTIVE:'Activa'};
         const dates=new Intl.DateTimeFormat('es',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Panama'});
         history.replaceChildren(text('p',items.length?'Últimas promociones · hora de Panamá':'Sin promociones.'));
         for(const entry of items)history.append(text('p',(entry.kind==='live'?'En vivo':'Destacado')+' · '+states[entry.status]+' · '+dates.format(new Date(entry.startsAt))+' a '+dates.format(new Date(entry.endsAt))));
        }catch{history.replaceChildren(text('p','No se pudieron consultar las promociones.'));}
        finally{button.disabled=false;}
       };
       row.append(button,history);
      }
      for(const simulated of [...(commercialEnabled?[false]:[]),...(simulationEnabled?[true]:[])]){
       const inspect=text('button',simulated?'Consultar historial de órdenes simuladas':'Consultar historial de membresía anual');
       inspect.type='button';inspect.className='btn';
       const history=doc.createElement('div');history.setAttribute('aria-live','polite');history.style.overflowX='auto';
       inspect.onclick=async()=>{
        inspect.disabled=true;history.replaceChildren(text('p','Consultando órdenes…'));
        try{
         const response=await send({action:simulated?'simulated_orders_list':'annual_orders_list',id:item.id});if(!response.ok)throw Error();
         const {items}=await response.json();
         if(!items.length){history.replaceChildren(text('p',simulated?'Sin órdenes simuladas.':'Sin membresías anuales.'));return;}
         const table=doc.createElement('table'),head=table.createTHead().insertRow(),tbody=table.createTBody();
         table.append(text('caption',simulated?'Órdenes simuladas · hora de Panamá':'Membresías anuales · hora de Panamá'));
         for(const header of ['Establecimiento','Propietario','Servicio','Importe','Contratación','Confirmación simulada','Pago real','Vencimiento','Estado','Avisos'])head.append(text('th',header));
         const labels:any={annual:'Ficha comercial anual',live:'En vivo',featured:'Destacado'};
         const states:any={PENDING:'Pendiente',EXPIRED:'Vencida',CONFIRMED:'Confirmada',ACTIVE:'Vigente',SCHEDULED:'Programada',INVALID:'Pago sin confirmar',OWNER_CHANGED:'Titularidad cambió'};
         const format=new Intl.DateTimeFormat('es',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Panama'});
         const date=(value:string|null)=>value?format.format(new Date(value)):'—';
         for(const entry of items){
          const tr=tbody.insertRow();
          for(const value of [entry.establishment,entry.owner,labels[entry.product??'annual'],'US$'+(entry.amountCents/100).toFixed(2),date(entry.createdAt),
           date(entry.simulationConfirmedAt),date(entry.paidAt),date(entry.endsAt),states[entry.status],
           !simulated&&entry.status==='ACTIVE'?[15,7,1].map(days=>date(new Date(Date.parse(entry.endsAt)-days*86400000).toISOString())).join(' · ')+' (fechas previstas)':'—'])tr.append(text('td',String(value)));
         }
         history.replaceChildren(table);
        }catch{history.replaceChildren(text('p','No se pudieron consultar las órdenes.'));}
        finally{inspect.disabled=false;}
       };
       row.append(inspect,history);
      }
      out.append(row);continue;
     }
     let checked:any;
     if(key==='requests'){
      const label=doc.createElement('label');checked=doc.createElement('input');checked.type='checkbox';
      label.append(checked,text('span',' Revisé la evidencia privada y confirmé la titularidad.'));row.append(label);
     }
     const button=doc.createElement('button');button.type='button';button.className='btn';
     button.textContent=key==='requests'?'Aprobar titularidad':key==='owners'?'Revocar titularidad':'Publicar pendiente anterior';
     button.disabled=key==='requests';if(checked)checked.onchange=()=>{button.disabled=!checked.checked;};
     const status=text('p','');status.setAttribute('role','status');
     // Explicit second click confirms the specific named operation.
     let confirming=false;
     button.onclick=async()=>{
      if(checked&&!checked.checked)return;
      if(!confirming){confirming=true;button.textContent='Confirmar: '+String(item.name||'Establecimiento');return;}
      button.disabled=true;
      try{const result=await send({action:key==='requests'?'verify_owner':key==='owners'?'revoke_owner':'publish',id:item.id,accountRef:item.accountRef,...(checked?{evidenceReviewed:true}:{})});if(!result.ok)throw Error();await load();}
      catch{confirming=false;button.textContent='Reintentar';button.disabled=checked?!checked.checked:false;status.textContent='No se completó la operación. Recarga la lista antes de reintentar.';}
     };
     row.append(button,status);
     if(key==='pending'){
      row.append(text('p','Ubicación: '+String(item.latitude??'—')+' / '+String(item.longitude??'—')+' · Registro: '+String(item.id??'').slice(-8)));
      const remove=text('button','Eliminar');remove.type='button';remove.className='btn';remove.style.color='#b42318';remove.disabled=item.mayDelete!==true;
      const cancel=text('button','Cancelar');cancel.type='button';cancel.className='btn';cancel.hidden=true;
      const notice=text('p','');notice.setAttribute('role','status');let armed=false,deleting=false;
      const reset=()=>{armed=false;cancel.hidden=true;remove.textContent='Eliminar';remove.disabled=item.mayDelete!==true;button.disabled=false;notice.textContent='';};
      cancel.onclick=()=>{if(!deleting)reset();};
      remove.onclick=async()=>{
       if(deleting||item.mayDelete!==true||button.disabled&&!armed)return;
       if(!armed){armed=true;button.disabled=true;remove.textContent='Confirmar eliminación';cancel.hidden=false;notice.textContent='Se eliminará definitivamente este registro pendiente de Radar y, si corresponde, su ficha propia sin pagos ni vínculos protegidos: '+String(item.name)+'.';return;}
       deleting=true;remove.disabled=true;cancel.disabled=true;
       try{const result=await send({action:'delete_pending',id:item.id,confirmName:item.name,confirmed:true});const data=await result.json();if(result.ok&&data.status==='deleted'){await load();return;}notice.textContent=data.error==='PENDING_DELETE_PROTECTED'?(data.reason==='protected_media'?'No se eliminó: conserva archivos multimedia que deben retirarse primero.':data.reason==='protected_dependency'?'No se eliminó: conserva datos protegidos o de otra cuenta.':'No se eliminó: está vinculado a una dirección, fue publicado o ya no está disponible.'):'No se pudo eliminar. Actualiza la lista antes de reintentar.';}
       catch{notice.textContent='No se pudo confirmar la eliminación. Actualiza la lista antes de reintentar.';}
       finally{deleting=false;cancel.hidden=true;}
      };
      row.append(remove,cancel,notice);
     }
     out.append(row);
    }
   }
   const previous=doc.createElement('button');previous.type='button';previous.className='btn';previous.textContent='Anterior';previous.disabled=offset===0;previous.onclick=()=>{offset=Math.max(0,offset-100);load();};
   const next=doc.createElement('button');next.type='button';next.className='btn';next.textContent='Siguiente';next.disabled=!data.hasMore;next.onclick=()=>{offset+=100;load();};out.append(previous,next);
  }catch{out.replaceChildren(text('p','No pudimos cargar Radar. Pulsa Radar para reintentar.'));}
 };
 const territoryButton=doc.getElementById('radarTerritorialButton'),territoryRows=doc.getElementById('radarTerritorialRows');
 if(territoryButton&&territoryRows){
  let busy=false;
  const loadTerritory=async()=>{
   if(busy)return;busy=true;territoryButton.disabled=true;
   territoryRows.hidden=false;territoryRows.replaceChildren(text('p','Cargando revisión territorial…'));
   try{
    const response=await send({action:'territorial_list'});if(!response.ok)throw Error();const data=await response.json();
    if(!Array.isArray(data.items))throw Error();
    territoryRows.replaceChildren(text('h3','Expansión territorial · Santiago'),text('p',data.items.length+' candidatos pendientes de revisión (máximo '+(territorialBatchesEnabled?200:100)+').'));
    const budget=text('p','Consultando reservas de Tavily…');territoryRows.append(budget);
    try{const r=await send({action:'territorial_budget'});if(!r.ok)throw Error();const b=await r.json();if(!Number.isInteger(b.reserved)||b.reserved<0||b.limit!==700)throw Error();budget.textContent='Reservas Radar este mes: '+b.reserved+' / 700. No equivale al saldo global de Tavily.';}catch{budget.textContent='No se pudo consultar el contador de reservas de Radar.';}
    if(!territorialApprovalEnabled)territoryRows.append(text('p','Publicación administrativa desactivada. Puedes revisar la evidencia.'));
    if(!data.items.length)territoryRows.append(text('p','No hay candidatos en revisión.'));
    const selected=new Set<string>();
    if(territorialBatchesEnabled&&territorialApprovalEnabled&&data.items.length){
     const size=doc.createElement('select');size.setAttribute('aria-label','Tamaño máximo del lote');
     for(const limit of [10,50,100,200]){const option=text('option',String(limit));option.value=String(limit);size.append(option);}
     const authorize=text('button','Autorizar candidatos seleccionados');authorize.type='button';authorize.className='btn';
     const notice=text('p','');notice.setAttribute('role','status');
     authorize.onclick=async()=>{
      const sourceIds=[...selected],limit=Number(size.value);
      if(!sourceIds.length||sourceIds.length>limit){notice.textContent='Selecciona entre 1 y '+limit+' candidatos revisados.';return;}
      if(!doc.defaultView.confirm('¿Autorizar la publicación de estos '+sourceIds.length+' candidatos?'))return;
      authorize.disabled=true;
      try{
       const response=await send({action:'territorial_authorize_batch',sourceIds,size:limit,evidenceReviewed:true});
       const body=await response.json();
       if(response.status!==201||typeof body.batchId!=='string')throw Error();
       notice.textContent='Lote autorizado. Identificador para procesar: '+body.batchId;
      }catch{notice.textContent='No se pudo autorizar el lote. Actualiza la lista y verifica la selección.';}
      finally{authorize.disabled=false;}
     };
     territoryRows.append(size,authorize,notice);
    }
    const messages:any={APPROVAL_DISABLED:'Publicación administrativa desactivada.',duplicate:'Coincide con un establecimiento existente.',stale_evidence:'La evidencia requiere actualización.',already_published:'Este candidato ya fue publicado.',daily_limit:'Límite diario de publicaciones alcanzado.',discarded:'El candidato fue descartado.',APPROVAL_UNAVAILABLE:'El servicio de publicación no está disponible. Consulta los registros de CORE.',forbidden:'Acceso denegado.',not_found:'El candidato ya no está disponible.'};
    for(const item of data.items){
     const row=doc.createElement('article');row.className='tile';
     row.append(text('h4',String(item.name??'Establecimiento')),text('p',(item.activity_status==='active_candidate'?'Evidencia reciente':'Listado comercial por verificar')+' · '+String(item.evidence_date??'Sin fecha confirmada')),text('p','Ubicación: '+String(item.latitude)+' / '+String(item.longitude)));
     let safe=false;try{const u=new URL(String(item.evidence_url));if(u.protocol==='https:'&&!u.username&&!u.password&&(!u.port||u.port==='443')&&u.hostname.includes('.')){const a=text('a','Consultar evidencia comercial');a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';row.append(a);safe=true;}}catch{}
     const label=doc.createElement('label'),check=doc.createElement('input');check.type='checkbox';check.disabled=!safe||!territorialApprovalEnabled;
     label.append(check,text('span',' Revisé la evidencia y confirmé la ubicación del establecimiento.'));
     const button=text('button','Aprobar y publicar pin');button.type='button';button.className='btn google';button.disabled=true;
     const status=text('p','');status.setAttribute('role','status');let confirmed=false,sending=false;
     check.onchange=()=>{confirmed=false;if(check.checked)selected.add(item.source_id);else selected.delete(item.source_id);button.textContent='Aprobar y publicar pin';button.disabled=!check.checked||check.disabled||sending;};
     button.onclick=async()=>{
      if(sending||!check.checked||check.disabled||!safe||!territorialApprovalEnabled)return;
      if(!confirmed){confirmed=true;button.textContent='Confirmar publicación';return;}
      sending=true;button.disabled=true;check.disabled=true;
      try{const r=await send({action:'territorial_approve',sourceId:item.source_id,evidenceReviewed:true});const d=await r.json();if(r.status===201&&d.status==='published'){selected.delete(item.source_id);status.textContent='Pin publicado correctamente.';button.textContent='Publicado';return;}status.textContent=messages[d.status??d.error]??'No se publicó el pin. Actualiza la lista antes de reintentar.';}
      catch{status.textContent='No se pudo confirmar la operación. Actualiza la lista antes de reintentar.';}
      finally{sending=false;}
     };
     row.append(label,button,status);
     if(territorialBatchesEnabled){
      const discard=text('button','Descartar candidato');discard.type='button';discard.className='btn';
      discard.onclick=async()=>{
       const reason=doc.defaultView.prompt('¿Por qué debe descartarse este candidato?');
       if(typeof reason!=='string'||!reason.trim())return;
       discard.disabled=true;
       try{
        const response=await send({action:'territorial_discard',sourceId:item.source_id,reason:reason.trim()});
        if(!response.ok)throw Error();
        selected.delete(item.source_id);row.remove();
       }catch{status.textContent='No se pudo descartar el candidato.';discard.disabled=false;}
      };
      row.append(discard);
     }
     territoryRows.append(row);
    }
   }catch{territoryRows.replaceChildren(text('p','No se pudo cargar la revisión territorial. No se modificaron datos.'));}
   finally{busy=false;territoryButton.disabled=false;}
  };
  territoryButton.onclick=loadTerritory;
 }
 const categoryButton=doc.getElementById('radarCategoryButton'),categoryRows=doc.getElementById('radarCategoryRows');
 if(categoryButton&&categoryRows){
  const loadCategories=async()=>{
   categoryRows.replaceChildren(text('p','Cargando categorías…'));
   try{
    const response=await send({action:'categories_list'});if(!response.ok)throw Error();const data=await response.json();
    if(!Array.isArray(data.groups)||!Array.isArray(data.categories))throw Error();
    categoryRows.replaceChildren(text('h3','Categorías Radar'));
    const editor=(kind:string,item:any={})=>{
     const form=doc.createElement('form');form.className='tile';
     const fields:Record<string,any>={};
     const field=(key:string,label:string,val:any,choices?:any[])=>{
      const l=text('label',label),n=doc.createElement(choices?'select':'input');n.name=key;
      if(choices)for(const [id,title] of choices){const o=text('option',title);o.value=id;n.append(o);}
      n.value=String(val??'');l.append(n);form.append(l);fields[key]=n;return n;
     };
     const id=field('id','Código estable',item.id);id.required=true;id.maxLength=64;id.pattern='[a-z][a-z0-9-]{0,63}';id.readOnly=Boolean(item.id);
     const label=field('label','Nombre',item.label);label.required=true;label.maxLength=100;
     const order=field('sortOrder','Orden',item.sortOrder??0);order.type='number';order.min='0';order.max='10000';order.step='1';order.required=true;
     field('active','Estado',String(item.active??true),[['true','Activa'],['false','Inactiva']]);
     if(kind==='group'){const icon=field('icon','Icono',item.icon??'layers');icon.required=true;icon.maxLength=64;icon.pattern='[a-z][a-z0-9-]{0,63}';}
     else{field('groupId','Grupo',item.groupId??data.groups[0]?.id??'',data.groups.map((g:any)=>[g.id,g.label]));field('capacityUnit','Capacidad',item.capacityUnit??'units',[['tables','Mesas'],['rooms','Habitaciones'],['places','Cupos'],['units','Unidades']]);}
     const save=text('button','Guardar');save.type='submit';save.className='btn';const status=text('p','');status.setAttribute('role','status');form.append(save,status);
     form.onsubmit=async(e:any)=>{e.preventDefault();if(!form.reportValidity())return;save.disabled=true;
      try{const entry:any={kind,id:id.value.trim(),label:label.value.trim(),sortOrder:Number(order.value),active:fields.active.value==='true'};
       if(kind==='group')entry.icon=fields.icon.value.trim();else{entry.groupId=fields.groupId.value;entry.capacityUnit=fields.capacityUnit.value;}
       const result=await send({action:'categories_save',entry});if(!result.ok)throw Error();await loadCategories();
      }catch{status.textContent='No se guardó. Revisa los datos y vuelve a consultar.';save.disabled=false;}
     };return form;
    };
    const addGroup=text('button','Nueva categoría principal');addGroup.type='button';addGroup.onclick=()=>{addGroup.disabled=true;categoryRows.append(editor('group'));};categoryRows.append(addGroup);
    if(data.groups.length){const addCategory=text('button','Nueva subcategoría');addCategory.type='button';addCategory.onclick=()=>{addCategory.disabled=true;categoryRows.append(editor('category'));};categoryRows.append(addCategory);}
    for(const group of data.groups){const section=doc.createElement('details');section.append(text('summary',group.label+(group.active?'':' · Inactiva')),editor('group',group));for(const item of data.categories.filter((c:any)=>c.groupId===group.id)){const detail=doc.createElement('details');detail.append(text('summary',item.label+(item.active?'':' · Inactiva')),editor('category',item));section.append(detail);}categoryRows.append(section);}
   }catch{categoryRows.replaceChildren(text('p','El catálogo no está disponible. No se modificaron datos.'));}
  };
  categoryButton.onclick=()=>{categoryRows.hidden=!categoryRows.hidden;if(!categoryRows.hidden)return loadCategories();};
 }
 const search=doc.getElementById('radarAdminSearch'),filter=doc.getElementById('radarAdminFilter');
 if(filter)filter.onclick=()=>{query=search.value.trim();offset=0;load();};
 tile.onclick=()=>{offset=0;return load();};doc.getElementById('radarClose').onclick=()=>view.classList.add('hidden');
}
export function withCoreRadarAdmin(html:string,env:Record<string,string|undefined>){
 if(!coreRadarAdminEnabled(env))return html;
 const territoryMarkup=env.RADAR_TERRITORIAL_REVIEW_ENABLED==='true'?'<button type="button" id="radarTerritorialButton" class="btn">Expansión territorial</button><div id="radarTerritorialRows" class="rows" hidden aria-live="polite"></div>':'';
 const categoryMarkup=env.RADAR_CATEGORY_CATALOG_ENABLED==='true'?'<button type="button" id="radarCategoryButton" class="btn">Categorías Radar</button><div id="radarCategoryRows" hidden aria-live="polite"></div>':'';
 return html.replace('<button id="statsTile"','<button id="radarTile" class="tile action"><b>Radar</b><span class="muted">Establecimientos y verificación voluntaria</span></button><button id="statsTile"')
  .replace('</main>','<section id="radarView" class="card list hidden"><div class="listhead"><h2>Radar</h2><button type="button" id="radarClose" class="btn">Cerrar</button></div><p>La verificación es manual e independiente de pagos. No publicar videos ni documentos de comprobación. Listas limitadas a 100 registros por sección.</p>'+territoryMarkup+categoryMarkup+'<label>Buscar establecimiento<input id="radarAdminSearch" type="search" maxlength="100"></label><button type="button" id="radarAdminFilter" class="btn">Buscar</button><div id="radarAdminRows" class="rows" aria-live="polite"></div></section></main>')
  .replace('</body>',()=>'<script>('+installCoreRadarAdmin.toString()+')(undefined,undefined,'+(env.RADAR_OWNER_PRIVATE_ENABLED==='true')+','+(env.RADAR_COMMERCIAL_MODEL_ENABLED==='true')+','+(env.RADAR_COMMERCIAL_MODEL_ENABLED==='true'&&env.RADAR_PROMOTION_SIMULATION_ENABLED==='true'&&env.RAILWAY_ENVIRONMENT_NAME?.toLowerCase()!=='production')+','+(env.RADAR_TERRITORIAL_APPROVAL_ENABLED==='true')+','+(env.RADAR_TERRITORIAL_BATCH_ENABLED==='true')+');</script></body>');
}
