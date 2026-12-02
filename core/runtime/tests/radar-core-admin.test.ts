import {test} from 'bun:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {Script,runInNewContext} from 'node:vm';
import {createCoreRadarAdmin,withCoreRadarAdmin,installCoreRadarAdmin} from '../radar/core-admin';
import {createModerationStore} from '../radar/moderation-repository';
import {renderRadarAccount} from '../radar/account-panel';
const origin='https://direcciones.lat',id='00000000-0000-4000-8000-000000000001',owner='00000000-0000-4000-8000-000000000002',adminId='00000000-0000-4000-8000-000000000003',other='00000000-0000-4000-8000-000000000004';
const env={RADAR_ENABLED:'true',RADAR_OWNERSHIP_ENABLED:'true',RADAR_BUSINESS_DETAILS_ENABLED:'true',RADAR_CORE_ADMIN_ENABLED:'true'};
const admin={currentUser:async()=>({id:adminId,roles:['ADMIN']})};
function request(body:any,path='/v1/admin/radar',site=origin){return new Request(site+path,{method:'POST',headers:{origin:site},body:JSON.stringify(body)});}
test('CORE Radar admin fails closed for gates, hosts, origins, methods and non-admins before reading data',async()=>{
 let calls=0;const db={unsafe:async()=>{calls++;return [];}};
 for(const key of Object.keys(env))assert.equal((await createCoreRadarAdmin(db,admin,{...env,[key]:'false'})(request({action:'overview'})))!.status,503);
 const handler=createCoreRadarAdmin(db,admin,env);
 assert.equal(await handler(new Request(origin+'/unrelated')),null);
 assert.equal((await handler(request({action:'overview'},undefined,'https://radar.direcciones.lat')))!.status,403);
 assert.equal((await handler(new Request(origin+'/v1/admin/radar',{method:'POST',headers:{origin:'https://evil.test'},body:'{}'})))!.status,403);
 assert.equal((await handler(new Request(origin+'/v1/admin/radar')))!.status,405);
 assert.equal((await handler(request({action:'verify_owner',id,accountRef:owner})))!.status,400);
 assert.equal((await createCoreRadarAdmin(db,{currentUser:async()=>({id:owner,roles:['CLIENT']})},env)(request({action:'overview'})))!.status,403);
 assert.equal(calls,0);
});
test('Panama ADMIN can load Radar only from its exact first-party origin and ADMIN role',async()=>{
 const host='https://cuenta.direcciones507.com';
 const db={unsafe:async(q:string,p:any[])=>[]};
 const handler=createCoreRadarAdmin(db,admin,env);
 const req=(url:string,requestOrigin:string)=>new Request(url+'/v1/admin/radar',{method:'POST',headers:{origin:requestOrigin,'content-type':'application/json'},body:JSON.stringify({action:'overview'})});
 assert.equal((await handler(req(host,host)))!.status,200);
 assert.equal((await handler(req(host,origin)))!.status,403);
 assert.equal((await handler(req(origin,host)))!.status,403);
 assert.equal((await handler(req('https://radar.direcciones.lat','https://radar.direcciones.lat')))!.status,403);
 const noAdmin=createCoreRadarAdmin(db,{currentUser:async()=>({id:owner,roles:['CLIENT']})},env);
 assert.equal((await noAdmin(req(host,host)))!.status,403);
});
test('CORE forwards verification claims using session identity and blocks admin actions on the user path',async()=>{
 const calls:any[]=[];const db={unsafe:async(q:string,p:any[])=>{calls.push({q,p});return [{establishment_id:id}];}};
 const handler=createCoreRadarAdmin(db,{currentUser:async()=>({id:owner,roles:['CLIENT']})},env);
 const result=await handler(request({action:'claim',id,accountRef:other,reason:'Solicito verificación voluntaria'},'/v1/user/radar/verification'));
 assert.equal(result!.status,201);assert.equal(calls[0].p[1],owner);
 assert.equal((await handler(request({action:'verify_owner',id,accountRef:other,evidenceReviewed:true},'/v1/user/radar/verification')))!.status,400);
 const forwarded=new Request('http://direcciones.lat:8080/v1/user/radar/verification',{method:'POST',headers:{origin,'x-forwarded-proto':'https'},body:JSON.stringify({action:'claim',id,reason:'Solicito verificación voluntaria'})});
 assert.equal((await handler(forwarded))!.status,201);
});
test('manual verification and revocation audit atomically; audit failure rolls back ownership',async()=>{
 const pg=new PGlite();try{
  await pg.exec(`CREATE SCHEMA ad507;CREATE TABLE ad507.users(id uuid PRIMARY KEY,display_name text);
   CREATE TABLE ad507.audit_log(id bigserial PRIMARY KEY,actor_user_id uuid REFERENCES ad507.users(id),actor_type text,action text,entity_type text,entity_id text,before_json jsonb,after_json jsonb);`);
  for(const file of ['schema.sql','ownership.sql','business-details.sql'])await pg.exec(readFileSync(new URL('../radar/'+file,import.meta.url),'utf8'));
  await pg.query('INSERT INTO ad507.users(id,display_name) VALUES($1,$2),($3,$4),($5,$6)',[owner,'Applicant',adminId,'Administrator',other,'Other account']);
  await pg.query("INSERT INTO radar.establishments(id,account_ref,name,category,country,latitude,longitude,published) VALUES($1,$2,'Synthetic','shop','PA',8,-80,true)",[id,owner]);
  await pg.query('INSERT INTO radar.ownership_requests(establishment_id,account_ref,reason) VALUES($1,$2,$3)',[id,owner,'Solicito verificación voluntaria']);
  const db={unsafe:async(q:string,p:any[])=>(await pg.query(q,p)).rows as any[]},store=createModerationStore(db);
  const handler=createCoreRadarAdmin(db,admin,env);
  const overview=await (await handler(request({action:'overview'})))!.json();
  assert.equal(overview.requests[0].name,'Synthetic');assert.equal(overview.requests[0].accountName,'Applicant');assert.equal(overview.requests[0].email,undefined);
  assert.equal((await pg.query('SELECT * FROM radar.verified_owners')).rows.length,0);
  assert.equal((await handler(request({action:'verify_owner',id,accountRef:owner,evidenceReviewed:true})))!.status,200);
  assert.equal(await store.verifyOwner(id,owner,adminId),false);
  assert.equal(await store.revokeOwner(id,other,adminId),false);
  assert.equal(await store.revokeOwner(id,owner,adminId),true);
  const audits=(await pg.query('SELECT * FROM ad507.audit_log ORDER BY id')).rows as any[];
  assert.deepEqual(audits.map(a=>a.action),['RADAR_OWNER_VERIFIED','RADAR_OWNER_REVOKED']);assert.equal(audits[0].actor_user_id,adminId);
  assert.deepEqual(audits[0].after_json,{accountRef:owner,evidenceReviewed:true});
  // A failed audit must undo the INSERT, then the DELETE, in each single statement.
  await pg.exec("CREATE FUNCTION ad507.reject_radar_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic audit failure'; END $$;CREATE TRIGGER reject_audit BEFORE INSERT ON ad507.audit_log FOR EACH ROW EXECUTE FUNCTION ad507.reject_radar_audit();");
  await assert.rejects(()=>store.verifyOwner(id,owner,adminId));assert.equal((await pg.query('SELECT * FROM radar.verified_owners')).rows.length,0);
  await pg.query('INSERT INTO radar.verified_owners(establishment_id,account_ref) VALUES($1,$2)',[id,owner]);
  await assert.rejects(()=>store.revokeOwner(id,owner,adminId));assert.equal((await pg.query('SELECT * FROM radar.verified_owners')).rows.length,1);
 }finally{await pg.close();}
},20000);

function ui(){
 const nodes:any={};const doc:any={getElementById:(id:string)=>nodes[id],createElement:(tag:string)=>({tag,children:[] as any[],textContent:'',disabled:false,checked:false,style:{},classList:{add(){},remove(){},toggle(){}},setAttribute(){},append(...v:any[]){this.children.push(...v);},replaceChildren(...v:any[]){this.children=v;}})};
 for(const id of ['radarTile','radarView','radarAdminRows','radarClose','radarAccountSection','radarAccountItems'])nodes[id]=doc.createElement('div');
 return {doc,nodes};
}
test('central ADMIN uses text nodes and explicit evidence confirmation, without manual ID fields',async()=>{
 const u=ui(),calls:any[]=[];
 const send=async(body:any)=>{calls.push(body);return {ok:true,json:async()=>({requests:[{id,accountRef:owner,name:'<img src=x onerror=alert(1)>',accountName:'Applicant',country:'PA'}],owners:[],pending:[]})};};
 installCoreRadarAdmin(u.doc,send);await u.nodes.radarTile.onclick();
 const row=u.nodes.radarAdminRows.children.find((n:any)=>n.tag==='article');assert.equal(row.children[0].textContent,'<img src=x onerror=alert(1)>');
 const check=row.children.find((n:any)=>n.tag==='label').children[0],button=row.children.find((n:any)=>n.tag==='button');
 assert.equal(button.disabled,true);check.checked=true;check.onchange();assert.equal(button.disabled,false);
 await button.onclick();assert.equal(calls.length,1);await button.onclick();
 assert.deepEqual(calls[1],{action:'verify_owner',id,accountRef:owner,evidenceReviewed:true});
 const html='<body><button id="statsTile"></button></main></body>';
 assert.equal(withCoreRadarAdmin(html,{}),html);const rendered=withCoreRadarAdmin(html,env);assert.match(rendered,/radarTile/);assert.match(rendered,/radarView/);
 for(const match of rendered.matchAll(/<script>([\s\S]*?)<\/script>/g))new Script(match[1]);
});
test('declared owner requests voluntary verification from CORE without sending identity or evidence files',async()=>{
 const u=ui(),calls:any[]=[];
 renderRadarAccount({available:true,verificationAvailable:true,items:[{id,name:'Synthetic',declared:true,authorized:false,requested:false}]},u.doc,async(body:any)=>{calls.push(body);return {ok:true};});
 const row=u.nodes.radarAccountItems.children[0],button=row.children.find((n:any)=>n.tag==='button');assert.ok(button);await button.onclick();
 assert.deepEqual(Object.keys(calls[0]).sort(),['action','id','reason']);assert.equal(calls[0].action,'claim');assert.equal(button.disabled,true);
 const v=ui();runInNewContext('('+renderRadarAccount.toString()+')(data,document,send);',{data:{available:true,items:[]},document:v.doc,send:async()=>({ok:true})});
});

test('commercial campaign history requires ADMIN and classifies dates in the database',async()=>{
 const pg=new PGlite();
 try{
  await pg.exec(`CREATE SCHEMA radar; CREATE TABLE radar.campaigns(id uuid DEFAULT gen_random_uuid(),establishment_id uuid,kind text,starts_at timestamptz,ends_at timestamptz,status text);`);
  await pg.query(`INSERT INTO radar.campaigns(establishment_id,kind,starts_at,ends_at,status)
   VALUES ($1,'live',now()-interval '2 hours',now()-interval '1 hour','APPROVED'),
   ($1,'featured',now()-interval '1 hour',now()+interval '1 hour','APPROVED'),
   ($2,'live',now(),now()+interval '1 hour','APPROVED')`,[id,other]);
  let calls=0;
  const db={unsafe:async(q:string,p:any[])=>{calls++;return (await pg.query(q,p)).rows as any[];}};
  const req=(value:string)=>new Request(origin+'/v1/admin/radar',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({action:'campaigns_list',id:value})});
  const enabled={...env,RADAR_COMMERCIAL_MODEL_ENABLED:'true'};
  assert.equal((await createCoreRadarAdmin(db,admin,env)(req(id)))?.status,503);
  assert.equal((await createCoreRadarAdmin(db,{currentUser:async()=>({id:owner,roles:['CLIENT']})},enabled)(req(id)))?.status,403);
  const api=createCoreRadarAdmin(db,admin,enabled);
  assert.equal((await api(req('invalid')))?.status,400);
  assert.equal(calls,0);
  const result=await api(req(id));
  assert.equal(result?.status,200);
  assert.deepEqual((await result!.json()).items.map((item:any)=>item.status),['ACTIVE','EXPIRED']);
  assert.equal(calls,1);
 }finally{await pg.close();}
});

test('territorial ADMIN reuses session, scope and explicit approval; budget counts reservations only',async()=>{
 const calls:any[]=[];const enabled={...env,RADAR_TERRITORIAL_REVIEW_ENABLED:'true',RADAR_TERRITORIAL_APPROVAL_ENABLED:'true'};
 const db={unsafe:async(q:string,p:any[])=>{calls.push({q,p});if(q.includes('approve_territorial_review'))return [{status:'published'}];if(q.includes('territorial_search_reservations'))return [{reserved:12}];return [{source_id:id,name:'Fixture'}];}};
 const api=createCoreRadarAdmin(db,admin,enabled);
 const list={action:'territorial_list'},approve={action:'territorial_approve',sourceId:id,evidenceReviewed:true};
 assert.equal((await createCoreRadarAdmin(db,admin,env)(request(list)))?.status,503);
 assert.equal((await createCoreRadarAdmin(db,{currentUser:async()=>({id:owner,roles:['CLIENT']})},enabled)(request(list)))?.status,403);
 assert.equal((await api(request(list,'/v1/user/radar/business')))?.status,503);
 assert.equal((await api(request({...approve,evidenceReviewed:false})))?.status,400);
 assert.equal((await api(request({...approve,accountRef:other})))?.status,400);
 assert.equal((await createCoreRadarAdmin(db,admin,{...enabled,RADAR_TERRITORIAL_APPROVAL_ENABLED:'false'})(request(approve)))?.status,503);
 assert.equal(calls.length,0);
 const host='https://cuenta.direcciones507.com';
 assert.equal((await api(request(list,undefined,host)))?.status,200);
 assert.equal((await api(request(approve,undefined,host)))?.status,201);
 assert.deepEqual(calls[1].p,[id,adminId]);
 assert.deepEqual(await (await api(request({action:'territorial_budget'})))!.json(),{reserved:12,limit:700});
});
test('territorial panel requires evidence checkbox and two clicks, does not trust unsafe URLs',async()=>{
 const u=ui(),calls:any[]=[];
 for(const key of ['radarTerritorialButton','radarTerritorialRows'])u.nodes[key]=u.doc.createElement('div');
 const item={source_id:id,name:'<img onerror=alert(1)>',activity_status:'official_listing_candidate',evidence_url:'https://example.com/evidence',latitude:8.1,longitude:-80.98};
 const send=async(b:any)=>{calls.push(b);return {ok:true,status:b.action==='territorial_approve'?201:200,json:async()=>b.action==='territorial_list'?{items:[item,{...item,source_id:other,evidence_url:'javascript:alert(1)'}]}:b.action==='territorial_budget'?{reserved:12,limit:700}:{status:'published'}};};
 installCoreRadarAdmin(u.doc,send,false,false,false,true);await u.nodes.radarTerritorialButton.onclick();
 const rows=u.nodes.radarTerritorialRows.children.filter((n:any)=>n.tag==='article');
 assert.equal(rows.length,2);assert.equal(rows[0].children[0].textContent,item.name);
 const check=rows[0].children.find((n:any)=>n.tag==='label').children[0],button=rows[0].children.find((n:any)=>n.tag==='button');
 assert.equal(button.disabled,true);await button.onclick();assert.equal(calls.length,2);
 check.checked=true;check.onchange();await button.onclick();assert.equal(calls.length,2);
 await button.onclick();assert.deepEqual(calls[2],{action:'territorial_approve',sourceId:id,evidenceReviewed:true});assert.equal(button.disabled,true);
 assert.equal(rows[1].children.some((n:any)=>n.tag==='a'),false);assert.equal(rows[1].children.find((n:any)=>n.tag==='label').children[0].disabled,true);
 const html='<body><button id="statsTile"></button></main></body>';
 assert.doesNotMatch(withCoreRadarAdmin(html,env),/id="radarTerritorialButton"/);
 const rendered=withCoreRadarAdmin(html,{...env,RADAR_TERRITORIAL_REVIEW_ENABLED:'true'});
 assert.match(rendered,/id="radarTerritorialButton"/);for(const match of rendered.matchAll(/<script>([\s\S]*?)<\/script>/g))new Script(match[1]);
});

test('ADMIN deletes only a confirmed pending Radar record with no linked rows and audits atomically',async()=>{
 const pg=new PGlite();
 try{
  await pg.exec(`CREATE SCHEMA radar;CREATE SCHEMA ad507;
   CREATE TABLE radar.establishments(id uuid PRIMARY KEY,account_ref uuid,name text,country text,latitude double precision,longitude double precision,created_at timestamptz DEFAULT now(),published boolean NOT NULL DEFAULT false,digital_address_ref uuid);
   CREATE TABLE radar.future_dependency(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),establishment_id uuid REFERENCES radar.establishments(id) ON DELETE CASCADE);
   CREATE TABLE ad507.audit_log(actor_user_id uuid,actor_type text,action text,entity_type text,entity_id text,before_json jsonb);`);
  const linked='00000000-0000-4000-8000-000000000005',published='00000000-0000-4000-8000-000000000006',address='00000000-0000-4000-8000-000000000007';
  await pg.query("INSERT INTO radar.establishments(id,name,country,latitude,longitude,published,digital_address_ref) VALUES($1,'Same name','PA',8.1,-80.98,false,NULL),($2,'Same name','PA',8.2,-80.98,false,NULL),($3,'Same name','PA',8.3,-80.98,true,NULL),($4,'Same name','PA',8.4,-80.98,false,$4)",[id,linked,published,address]);
  await pg.query('INSERT INTO radar.future_dependency(establishment_id) VALUES($1)',[linked]);
  const query={unsafe:async(q:string,p:any[])=>(await pg.query(q,p)).rows as any[]};
  const db={...query,begin:async(fn:any)=>{await pg.exec('BEGIN');try{const result=await fn(query);await pg.exec('COMMIT');return result;}catch(error){await pg.exec('ROLLBACK');throw error;}}};
  const handler=createCoreRadarAdmin(db,admin,env);
  const deletion=(target:string=id)=>({action:'delete_pending',id:target,confirmName:'Same name',confirmed:true});
  assert.equal((await createCoreRadarAdmin(db,{currentUser:async()=>({id:owner,roles:['CLIENT']})},env)(request(deletion())))?.status,403);
  assert.equal((await handler(request({...deletion(),confirmed:false})))?.status,400);
  assert.equal((await handler(request({...deletion(),confirmName:'Incorrect'})))?.status,409);
  for(const target of [linked,published,address])assert.equal((await handler(request(deletion(target))))?.status,409);
  assert.equal((await pg.query('SELECT * FROM radar.establishments')).rows.length,4);
  await pg.exec("ALTER TABLE ad507.audit_log ADD CONSTRAINT reject_test CHECK (action<>'RADAR_PENDING_DELETED')");
  assert.equal((await handler(request(deletion())))?.status,503);
  assert.equal((await pg.query('SELECT * FROM radar.establishments')).rows.length,4);
  await pg.exec('ALTER TABLE ad507.audit_log DROP CONSTRAINT reject_test');
  const response=await handler(request(deletion()));
  assert.equal(response?.status,200);
  assert.equal((await response!.json()).status,'deleted');
  assert.equal((await pg.query('SELECT * FROM radar.establishments')).rows.length,3);
  assert.equal((await pg.query('SELECT * FROM radar.future_dependency')).rows.length,1);
  const audits=(await pg.query('SELECT * FROM ad507.audit_log')).rows as any[];
  assert.equal(audits.length,1);assert.equal(audits[0].actor_user_id,adminId);assert.equal(audits[0].entity_id,id);
  assert.equal((await handler(request(deletion())))?.status,409);
 }finally{await pg.close();}
},20000);
test('pending delete UI requires confirmation and allows cancellation',async()=>{
 const u=ui(),calls:any[]=[];
 const send=async(body:any)=>{calls.push(body);return {ok:true,json:async()=>body.action==='delete_pending'?{status:'deleted'}:{requests:[],owners:[],pending:[{id,name:'Same name',country:'PA',latitude:8.1,longitude:-80.98,mayDelete:true},{id:other,name:'Protected',mayDelete:false}],establishments:[]}};};
 installCoreRadarAdmin(u.doc,send);await u.nodes.radarTile.onclick();
 const rows=u.nodes.radarAdminRows.children.filter((n:any)=>n.tag==='article');
 const remove=rows[0].children.find((n:any)=>n.textContent==='Eliminar'),cancel=rows[0].children.find((n:any)=>n.textContent==='Cancelar');
 assert.equal(remove.disabled,false);await remove.onclick();assert.equal(remove.textContent,'Confirmar eliminación');assert.equal(calls.length,1);
 cancel.onclick();assert.equal(remove.textContent,'Eliminar');assert.equal(calls.length,1);
 await remove.onclick();await remove.onclick();assert.deepEqual(calls[1],{action:'delete_pending',id,confirmName:'Same name',confirmed:true});
 assert.equal(rows[1].children.find((n:any)=>n.textContent==='Eliminar').disabled,true);
});

test('ADMIN can delete own retired registration data but not foreign profiles or media',async()=>{
 const pg=new PGlite();
 try{
  await pg.exec(`CREATE SCHEMA radar;CREATE SCHEMA ad507;
   CREATE TABLE radar.establishments(id uuid PRIMARY KEY,account_ref uuid,name text,country text,latitude double precision,longitude double precision,created_at timestamptz DEFAULT now(),published boolean NOT NULL DEFAULT false,digital_address_ref uuid);
   CREATE TABLE radar.registration_profiles(establishment_id uuid PRIMARY KEY REFERENCES radar.establishments(id) ON DELETE CASCADE,submitted_by uuid NOT NULL);
   CREATE TABLE radar.business_details(establishment_id uuid PRIMARY KEY REFERENCES radar.establishments(id) ON DELETE CASCADE,updated_by uuid NOT NULL);
   CREATE TABLE radar.owner_private_declarations(establishment_id uuid PRIMARY KEY REFERENCES radar.establishments(id) ON DELETE CASCADE,submitted_by uuid NOT NULL);
   CREATE TABLE radar.cover_objects(establishment_id uuid NOT NULL);
   CREATE TABLE ad507.audit_log(actor_user_id uuid,actor_type text,action text,entity_type text,entity_id text,before_json jsonb);`);
  const media='00000000-0000-4000-8000-000000000009',foreign='00000000-0000-4000-8000-000000000010';
  for(const target of [id,media,foreign])await pg.query("INSERT INTO radar.establishments(id,account_ref,name,country,latitude,longitude) VALUES($1,$2,'Test','PA',8.1,-80.98)",[target,adminId]);
  for(const table of ['registration_profiles','business_details','owner_private_declarations'])await pg.query('INSERT INTO radar.'+table+' VALUES($1,$2)',[id,adminId]);
  await pg.query('INSERT INTO radar.registration_profiles VALUES($1,$2)',[foreign,owner]);
  await pg.query('INSERT INTO radar.cover_objects VALUES($1)',[media]);
  const query={unsafe:async(q:string,p:any[])=>(await pg.query(q,p)).rows as any[]};
  const db={...query,begin:async(fn:any)=>{await pg.exec('BEGIN');try{const result=await fn(query);await pg.exec('COMMIT');return result;}catch(error){await pg.exec('ROLLBACK');throw error;}}};
  const handler=createCoreRadarAdmin(db,admin,env);
  const deletion=(target:string)=>({action:'delete_pending',id:target,confirmName:'Test',confirmed:true});
  const denied=await handler(request(deletion(foreign)));assert.equal(denied?.status,409);assert.equal((await denied!.json()).reason,'protected_dependency');
  const blocked=await handler(request(deletion(media)));assert.equal(blocked?.status,409);assert.equal((await blocked!.json()).reason,'protected_media');
  const removed=await handler(request(deletion(id)));assert.equal(removed?.status,200);
  assert.equal((await pg.query('SELECT * FROM radar.establishments')).rows.length,2);
  assert.equal((await pg.query('SELECT * FROM radar.registration_profiles')).rows.length,1);
  assert.equal((await pg.query('SELECT * FROM radar.business_details')).rows.length,0);
  assert.equal((await pg.query('SELECT * FROM radar.owner_private_declarations')).rows.length,0);
  const audits=(await pg.query('SELECT * FROM ad507.audit_log')).rows as any[];
  assert.equal(audits.length,1);assert.equal(audits[0].before_json.ownProfileTables.length,3);
 }finally{await pg.close();}
},20000);

test('territorial ADMIN panel is private, same-origin and read-only on GET',async()=>{
 const host='https://cuenta.direcciones507.com',path='/v1/admin/radar/territorial-panel';
 const db={unsafe:async()=>{throw Error('GET must not query candidates')}};
 const yes=createCoreRadarAdmin(db,admin,{...env,RADAR_TERRITORIAL_REVIEW_ENABLED:'true'});
 const response=await yes(new Request(host+path));
 assert.equal(response?.status,200);
 const html=await response!.text();
 assert.match(html,/Negocios pendientes de revisión/);
 assert.match(html,/territorial_approve_categorized/);
 assert.match(response?.headers.get('content-security-policy')??'',/nonce-/);
 assert.equal(response?.headers.get('cache-control'),'no-store');
 assert.equal((await yes(new Request(host+path,{method:'POST'})))?.status,405);
 assert.equal((await yes(new Request('https://radar.direcciones.lat'+path)))?.status,403);
 const no=createCoreRadarAdmin(db,{currentUser:async()=>({id:owner,roles:['CLIENT']})},{...env,RADAR_TERRITORIAL_REVIEW_ENABLED:'true'});
 assert.equal((await no(new Request(host+path)))?.status,403);
});
test('categorized territorial publication requires ADMIN, exact name and audit in transaction',async()=>{
 const source='test-candidate',name='Fonda de prueba';
 const calls:string[]=[];
 const tx={unsafe:async(q:string,p:any[])=>{
  calls.push(q);
  if(q.includes('FROM radar.territorial_review WHERE source_id'))return [{name,discarded_at:null,establishment_id:null}];
  if(q.includes('approve_territorial_review'))return [{status:'published'}];
  if(q.includes('UPDATE radar.establishments')){assert.equal(p[0],'fonda');return [{id:'00000000-0000-4000-8000-000000000099'}];}
  if(q.includes('RADAR_TERRITORIAL_CATEGORY_CONFIRMED'))return [];
  throw Error('Unexpected query');
 }};
 const db={unsafe:tx.unsafe,begin:async(fn:(tx:any)=>Promise<any>)=>fn(tx)};
 const fn=createCoreRadarAdmin(db,admin,{...env,RADAR_TERRITORIAL_REVIEW_ENABLED:'true',RADAR_TERRITORIAL_APPROVAL_ENABLED:'true'});
 const body={action:'territorial_approve_categorized',sourceId:source,confirmName:name,category:'fonda',evidenceReviewed:true};
 assert.equal((await fn(request({...body,evidenceReviewed:false})))?.status,400);
 assert.equal((await fn(request({...body,category:'invalid'})))?.status,400);
 assert.equal((await fn(request({...body,confirmName:'Incorrecto'})))?.status,409);
 assert.equal(calls.filter(q=>q.includes('approve_territorial_review')).length,0);
 const result=await fn(request(body));
 assert.equal(result?.status,201);
 assert.deepEqual(await result?.json(),{status:'published',category:'fonda'});
 assert.equal(calls.filter(q=>q.includes('approve_territorial_review')).length,1);
 assert.equal(calls.filter(q=>q.includes('UPDATE radar.establishments')).length,1);
 assert.equal(calls.filter(q=>q.includes('RADAR_TERRITORIAL_CATEGORY_CONFIRMED')).length,1);
});
