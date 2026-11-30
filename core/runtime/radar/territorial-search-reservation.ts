import {createHash,timingSafeEqual} from "node:crypto";
import {readRadarJson} from "./request-body";
type DB={unsafe(query:string,params:any[]):PromiseLike<any[]>};
const path="/v1/radar/internal/territorial/search-reservation";
const json=(status:number,body:unknown)=>Response.json(body,{status,headers:{"cache-control":"no-store"}});
const digest=(value:string)=>createHash("sha256").update(value).digest();
export function createTerritorialSearchReservation(db:DB,env:Record<string,string|undefined>){
 const token=env.RADAR_TERRITORIAL_BUDGET_TOKEN??"";
 const enabled=env.RADAR_ENABLED==="true"&&env.RADAR_TERRITORIAL_BUDGET_ENABLED==="true"&&token.length>=32;
 return async(req:Request):Promise<Response|null>=>{
  if(new URL(req.url).pathname!==path)return null;
  if(!enabled)return json(404,{error:"NOT_FOUND"});
  if(req.method!=="POST")return json(405,{error:"METHOD_NOT_ALLOWED"});
  if(new URL(req.url).protocol!=="https:"||!timingSafeEqual(digest(req.headers.get("authorization")??""),digest("Bearer "+token)))return json(403,{error:"AUTH_REQUIRED"});
  const parsed=await readRadarJson(req,2048);if(!parsed.ok)return json(parsed.status,{error:parsed.error});
  const b=parsed.body as any;
  if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).some(k=>!["requestId","sourceId","searchDepth"].includes(k))||b.searchDepth!=="basic"||typeof b.requestId!=="string"||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(b.requestId)||typeof b.sourceId!=="string"||! /^[A-Za-z0-9_-]{1,100}$/.test(b.sourceId))return json(400,{error:"INVALID_RESERVATION"});
  try{
   const rows=await db.unsafe("SELECT radar.reserve_territorial_basic_search($1::uuid,$2::text) AS status",[b.requestId,b.sourceId]);
   const status=rows[0]?.status;
   if(status==="reserved")return json(201,{status,requestId:b.requestId,allowed:true,credits:1});
   if(status==="already_reserved")return json(409,{status,allowed:false});
   if(["daily_limit","monthly_limit","not_started"].includes(status))return json(429,{status,allowed:false});
   return json(503,{status:"budget_unavailable",allowed:false});
  }catch{return json(503,{status:"budget_unavailable",allowed:false});}
 };
}
