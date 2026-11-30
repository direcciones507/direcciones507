import {createHash,timingSafeEqual} from "node:crypto";
import {readRadarJson} from "./request-body";
import {radarActor,type CoreAuth} from "./auth";
import {validateRegistration} from "./registration";
type DB={unsafe(query:string,params:any[]):PromiseLike<any[]>};
const stagePath="/v1/radar/internal/territorial/review",adminPath="/v1/radar/admin/territorial-review";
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
 const enabled=env.RADAR_ENABLED==="true"&&env.RADAR_TERRITORIAL_REVIEW_ENABLED==="true";
 const stageEnabled=enabled&&token.length>=32;
 return async(req:Request):Promise<Response|null>=>{
  const u=new URL(req.url);
  if(u.pathname!==stagePath&&u.pathname!==adminPath)return null;
  if(!enabled||u.pathname===stagePath&&!stageEnabled)return json(404,{error:"NOT_FOUND"});
  if(req.method!=="POST")return json(405,{error:"METHOD_NOT_ALLOWED"});
  if(u.protocol!=="https:")return json(403,{error:"AUTH_REQUIRED"});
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
  const p=await readRadarJson(req,2048);if(!p.ok)return json(p.status,{error:p.error});
  const b=p.body as any;
  if(b?.action==="list"&&Object.keys(b).length===1){
   const items=await db.unsafe("SELECT source_id,name,latitude,longitude,confidence,evidence_url,evidence_date,activity_status,staged_at FROM radar.territorial_review WHERE establishment_id IS NULL ORDER BY staged_at,source_id LIMIT 100",[]);
   return json(200,{items});
  }
  if(b?.action!=="approve"||!id(b.sourceId)||b.evidenceReviewed!==true||Object.keys(b).some(k=>!["action","sourceId","evidenceReviewed"].includes(k)))return json(400,{error:"INVALID_ACTION"});
  if(env.RADAR_TERRITORIAL_APPROVAL_ENABLED!=="true")return json(503,{error:"APPROVAL_DISABLED"});
  const rows=await db.unsafe("SELECT radar.approve_territorial_review($1::text,$2::uuid) AS status",[b.sourceId,actor.accountRef]);
  const status=rows[0]?.status;
  if(status==="published")return json(201,{status});
  if(status==="forbidden")return json(403,{status});
  if(status==="not_found")return json(404,{status});
  if(status==="daily_limit")return json(429,{status});
  if(["already_published","duplicate","stale_evidence"].includes(status))return json(409,{status});
  return json(503,{error:"APPROVAL_UNAVAILABLE"});
 };
}
