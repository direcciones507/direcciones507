import {createHash,timingSafeEqual} from "node:crypto";
import {readRadarJson} from "./request-body";
import {radarActor,type CoreAuth} from "./auth";
import {validateRegistration} from "./registration";
type DB={unsafe(query:string,params:any[]):PromiseLike<any[]>};
const stagePath="/v1/radar/internal/territorial/review",adminPath="/v1/radar/admin/territorial-review",batchPath="/v1/radar/internal/territorial/publication";
const json=(status:number,body:unknown)=>Response.json(body,{status,headers:{"cache-control":"no-store"}});
const digest=(v:string)=>createHash("sha256").update(v).digest();
const id=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const isDate=(v:unknown):v is string=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+"T00:00:00Z"))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
function safeUrl(v:unknown):v is string{
 if(typeof v!=="string"||v.length>2048)return false;
 try{const u=new URL(v);return u.protocol==="https:"&&!u.username&&!u.password&&(!u.port||u.port==="443")&&u.hostname.includes(".");}catch{return false;}
}
export function createTerritorialReviewRoutes(db:DB,auth:CoreAuth,origins:ReadonlySet<string>,env:Record<string,string|undefined>){
 const token=env.RADAR_TERRITORIAL_REVIEW_TOKEN??"";
 const batchToken=env.RADAR_TERRITORIAL_PUBLICATION_TOKEN??"";
 const batchesEnabled=env.RADAR_TERRITORIAL_BATCH_ENABLED==="true";
 const enabled=env.RADAR_ENABLED==="true"&&env.RADAR_TERRITORIAL_REVIEW_ENABLED==="true";
 const stageEnabled=enabled&&token.length>=32;
 return async(req:Request):Promise<Response|null>=>{
  const u=new URL(req.url);
  if(![stagePath,adminPath,batchPath].includes(u.pathname))return null;
  if(!enabled||u.pathname===stagePath&&!stageEnabled)return json(404,{error:"NOT_FOUND"});
  if(req.method!=="POST")return json(405,{error:"METHOD_NOT_ALLOWED"});
  if(u.protocol!=="https:")return json(403,{error:"AUTH_REQUIRED"});
  if(u.pathname===batchPath){
   if(!batchesEnabled||batchToken.length<32||batchToken===token)return json(404,{error:"NOT_FOUND"});
   if(!timingSafeEqual(digest(req.headers.get("authorization")??""),digest("Bearer "+batchToken)))return json(403,{error:"AUTH_REQUIRED"});
   const p=await readRadarJson(req,1024);if(!p.ok)return json(p.status,{error:p.error});
   const body=p.body as Record<string,unknown>|null;
   if(body?.action==="list"&&Object.keys(body).every(k=>["action","after"].includes(k))&&(body.after===undefined||id(body.after))){
    const items=await db.unsafe("SELECT source_id,name,latitude,longitude,evidence_url,evidence_date,activity_status,staged_at FROM radar.territorial_review WHERE establishment_id IS NULL AND discarded_at IS NULL AND source_id>$1 ORDER BY source_id LIMIT 200",[body.after??""]);
    return json(200,{items});
   }
   if(body?.action!=="process"||!uuid(body.batchId)||Object.keys(body).length!==2)return json(400,{error:"INVALID_ACTION"});
   if(env.RADAR_TERRITORIAL_APPROVAL_ENABLED!=="true")return json(503,{error:"APPROVAL_DISABLED"});
   const deadline=Date.now()+8000;
   for(let block=0;block<20;block++){
    const [row]=await db.unsafe("SELECT radar.process_territorial_batch($1::uuid,10) AS result",[body.batchId]);
    const result=row.result;
    if(result.status!=="processed"||!result.counts?.approved||Date.now()>=deadline||block===19)return json(200,result);
   }
   return json(503,{error:"APPROVAL_UNAVAILABLE"});
  }
  if(u.pathname===stagePath){
   if(!timingSafeEqual(digest(req.headers.get("authorization")??""),digest("Bearer "+token)))return json(403,{error:"AUTH_REQUIRED"});
   const p=await readRadarJson(req,6144);if(!p.ok)return json(p.status,{error:p.error});
   const c=p.body as any;
   if(!c||typeof c!=="object"||Array.isArray(c)||Object.keys(c).some(k=>!["source","sourceId","requestId","name","country","latitude","longitude","confidence","activityStatus","evidenceUrl","evidenceDate","publishable"].includes(k))||c.source!=="Overture Maps"||c.country!=="PA"||c.publishable!==false||!id(c.sourceId)||!uuid(c.requestId)||!Number.isFinite(c.latitude)||!Number.isFinite(c.longitude)||c.latitude<8.07||c.latitude>8.14||c.longitude< -81.02||c.longitude> -80.92||!Number.isFinite(c.confidence)||c.confidence<.7||c.confidence>1||!safeUrl(c.evidenceUrl)||!["active_candidate","official_listing_candidate"].includes(c.activityStatus)||(c.activityStatus==="active_candidate"?!isDate(c.evidenceDate):c.evidenceDate!==null))return json(400,{error:"INVALID_CANDIDATE"});
   const d=validateRegistration({name:c.name,country:"PA",category:"shop",latitude:c.latitude,longitude:c.longitude});if(!d)return json(400,{error:"INVALID_CANDIDATE"});
   try{
    const rows=await db.unsafe("SELECT radar.stage_territorial_review($1::text,$2::uuid,$3::text,$4::double precision,$5::double precision,$6::double precision,$7::text,$8::date,$9::text) AS status",[c.sourceId,c.requestId,d.name,d.latitude,d.longitude,c.confidence,c.evidenceUrl,c.evidenceDate,c.activityStatus]);
    const status=rows[0]?.status;
    if(status==="review_required")return json(201,{status,sourceId:c.sourceId,publishable:false});
    if(["already_staged","reservation_required","stale_evidence"].includes(status))return json(409,{status,publishable:false});
   }catch{}
   return json(503,{error:"REVIEW_UNAVAILABLE",publishable:false});
  }
  const actor=await radarActor(req,auth,origins);if(!actor?.isAdmin)return json(403,{error:"FORBIDDEN"});
  const p=await readRadarJson(req,batchesEnabled?24576:2048);if(!p.ok)return json(p.status,{error:p.error});
  const b=p.body as any;
  if(b?.action==="list"&&Object.keys(b).length===1){
   const pending=batchesEnabled?" AND discarded_at IS NULL":"";
   const items=await db.unsafe("SELECT source_id,name,latitude,longitude,confidence,evidence_url,evidence_date,activity_status,staged_at FROM radar.territorial_review WHERE establishment_id IS NULL"+pending+" ORDER BY staged_at,source_id LIMIT "+(batchesEnabled?"200":"100"),[]);
   return json(200,{items});
  }
  if(batchesEnabled&&b?.action==="discard"){
   if(!id(b.sourceId)||typeof b.reason!=="string"||b.reason.trim().length<1||b.reason.length>500||Object.keys(b).length!==3)return json(400,{error:"INVALID_ACTION"});
   const [row]=await db.unsafe("SELECT radar.discard_territorial_review($1::text,$2::uuid,$3::text) AS status",[b.sourceId,actor.accountRef,b.reason]);
   return json(row.status==="discarded"||row.status==="already_discarded"?200:409,{status:row.status});
  }
  if(batchesEnabled&&b?.action==="correct_coordinates"){
   if(!id(b.sourceId)||!Number.isFinite(b.latitude)||!Number.isFinite(b.longitude)||Object.keys(b).length!==4)return json(400,{error:"INVALID_ACTION"});
   const [row]=await db.unsafe("SELECT radar.correct_territorial_coordinates($1::text,$2::uuid,$3::double precision,$4::double precision) AS status",[b.sourceId,actor.accountRef,b.latitude,b.longitude]);
   return json(["corrected","unchanged"].includes(row.status)?200:409,{status:row.status});
  }
  if(batchesEnabled&&b?.action==="authorize_batch"){
   if(!Array.isArray(b.sourceIds)||![10,50,100,200].includes(b.size)||b.sourceIds.length<1||b.sourceIds.length>b.size||!b.sourceIds.every(id)||new Set(b.sourceIds).size!==b.sourceIds.length||b.evidenceReviewed!==true||Object.keys(b).length!==4)return json(400,{error:"INVALID_ACTION"});
   if(env.RADAR_TERRITORIAL_APPROVAL_ENABLED!=="true")return json(503,{error:"APPROVAL_DISABLED"});
   try {
    const [row]=await db.unsafe("SELECT radar.authorize_territorial_batch(ARRAY(SELECT jsonb_array_elements_text($1::text::jsonb)),$2::uuid,$3::integer) AS batch_id",[JSON.stringify(b.sourceIds),actor.accountRef,b.size]);
    return json(201,{batchId:row.batch_id,status:"authorized"});
   } catch (error) {
    const code=(error as {code?:unknown}|null)?.code;
    if(code==="22023"||code==="23505")return json(409,{error:"BATCH_CONFLICT"});
    if(code==="42501")return json(403,{error:"FORBIDDEN"});
    throw error;
   }
  }
  if(b?.action!=="approve"||!id(b.sourceId)||b.evidenceReviewed!==true||Object.keys(b).some(k=>!["action","sourceId","evidenceReviewed"].includes(k)))return json(400,{error:"INVALID_ACTION"});
  if(env.RADAR_TERRITORIAL_APPROVAL_ENABLED!=="true")return json(503,{error:"APPROVAL_DISABLED"});
  let status: string | undefined;
  try {
   const rows=await db.unsafe("SELECT radar.approve_territorial_review($1::text,$2::uuid) AS status",[b.sourceId,actor.accountRef]);
   status=rows[0]?.status;
  } catch (error) {
   const code=(error as {code?:unknown}|null)?.code;
   console.error("RADAR_TERRITORIAL_APPROVAL_FAILED",typeof code==="string"&&/^[0-9A-Z]{5}$/.test(code)?code:"UNKNOWN");
   return json(503,{error:"APPROVAL_UNAVAILABLE"});
  }
  if(status==="published")return json(201,{status});
  if(status==="forbidden")return json(403,{status});
  if(status==="not_found")return json(404,{status});
  if(status==="daily_limit")return json(429,{status});
  if(["already_published","duplicate","stale_evidence","discarded"].includes(status))return json(409,{status});
  return json(503,{error:"APPROVAL_UNAVAILABLE"});
 };
}
