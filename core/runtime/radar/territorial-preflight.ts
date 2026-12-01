import {createHash,timingSafeEqual} from "node:crypto";
import {readRadarJson} from "./request-body";
import {validateRegistration} from "./registration";
type DB={unsafe(query:string,params:any[]):PromiseLike<any[]>};
const path="/v1/radar/internal/territorial/preflight";
const json=(status:number,body:unknown)=>Response.json(body,{status,headers:{"cache-control":"no-store"}});
const digest=(value:string)=>createHash("sha256").update(value).digest();
export function createTerritorialPreflight(db:DB,env:Record<string,string|undefined>){
 const token=env.RADAR_TERRITORIAL_TOKEN??"";
 const reviewedCandidate=env.RADAR_TERRITORIAL_REVIEW_ENABLED==="true"
  ?"EXISTS(SELECT 1 FROM radar.territorial_review r WHERE r.source_id=b.source_id) OR "
  :"";
 const enabled=env.RADAR_ENABLED==="true"&&env.RADAR_TERRITORIAL_PREFLIGHT_ENABLED==="true"&&token.length>=32;
 return async(req:Request):Promise<Response|null>=>{
  if(new URL(req.url).pathname!==path)return null;
  if(!enabled)return json(404,{error:"NOT_FOUND"});
  if(req.method!=="POST")return json(405,{error:"METHOD_NOT_ALLOWED"});
  if(new URL(req.url).protocol!=="https:"||!timingSafeEqual(digest(req.headers.get("authorization")??""),digest("Bearer "+token)))return json(403,{error:"AUTH_REQUIRED"});
  const parsed=await readRadarJson(req,65536);if(!parsed.ok)return json(parsed.status,{error:parsed.error});
  const b=parsed.body as any;
  if(!b||b.mode!=="dry_run"||b.published!==0||!Array.isArray(b.candidates)||b.candidates.length<1||b.candidates.length>100)return json(400,{error:"INVALID_BATCH"});
  const ids=new Set<string>();const rows:{source_id:string;name:string;country:string;latitude:number;longitude:number}[]=[];
  for(const c of b.candidates){
   if(!c||c.source!=="Overture Maps"||typeof c.sourceId!=="string"||! /^[A-Za-z0-9_-]{1,100}$/.test(c.sourceId)||ids.has(c.sourceId)||c.country!=="PA"||c.publishable!==false||typeof c.latitude!=="number"||typeof c.longitude!=="number"||c.latitude<8.07||c.latitude>8.14||c.longitude< -81.02||c.longitude> -80.92)return json(400,{error:"INVALID_CANDIDATE"});
   const draft=validateRegistration({name:c.name,category:"shop",country:c.country,latitude:c.latitude,longitude:c.longitude});if(!draft)return json(400,{error:"INVALID_CANDIDATE"});
   ids.add(c.sourceId);rows.push({source_id:c.sourceId,name:draft.name,country:draft.country,latitude:draft.latitude,longitude:draft.longitude});
  }
  const matches=await db.unsafe(`WITH batch AS (SELECT * FROM jsonb_to_recordset($1::text::jsonb) AS b(source_id text,name text,country text,latitude double precision,longitude double precision))
 SELECT b.source_id,${reviewedCandidate}EXISTS(SELECT 1 FROM radar.establishments e WHERE e.country=b.country AND abs(e.latitude-b.latitude)<=0.0005 AND abs(e.longitude-b.longitude)<=0.0005 AND lower(trim(e.name))=lower(trim(b.name))) OR EXISTS(SELECT 1 FROM batch c WHERE c.source_id<b.source_id AND c.country=b.country AND abs(c.latitude-b.latitude)<=0.0005 AND abs(c.longitude-b.longitude)<=0.0005 AND lower(trim(c.name))=lower(trim(b.name))) AS duplicate FROM batch b ORDER BY b.source_id`,[JSON.stringify(rows)]);
  return json(200,{mode:"dry_run",received:rows.length,results:matches.map(r=>({sourceId:r.source_id,status:r.duplicate===true?"duplicate":"review_required",publishable:false})),published:0});
 };
}
