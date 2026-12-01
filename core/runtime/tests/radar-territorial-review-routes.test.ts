import {test,expect} from "bun:test";
import {createTerritorialReviewRoutes} from "../radar/territorial-review-routes";
const token="test-only-territorial-review-token";
const origin="https://radar.direcciones.lat",origins=new Set([origin]);
const env={RADAR_ENABLED:"true",RADAR_TERRITORIAL_REVIEW_ENABLED:"true",RADAR_TERRITORIAL_REVIEW_TOKEN:token};
const admin={id:"00000000-0000-4000-8000-000000000001",roles:["ADMIN"]};
const auth={currentUser:async()=>admin},guest={currentUser:async()=>null};
const c={source:"Overture Maps",sourceId:"fixture",requestId:"00000000-0000-4000-8000-000000000002",name:"Test cafe",country:"PA",latitude:8.1,longitude:-80.98,confidence:.95,activityStatus:"official_listing_candidate",evidenceUrl:"https://example.com/store",evidenceDate:null,publishable:false};
const req=(path:string,body:unknown,key=token)=>new Request(origin+"/v1/radar/"+path,{method:"POST",headers:{origin,authorization:"Bearer "+key,"content-type":"application/json"},body:JSON.stringify(body)});
const stage="internal/territorial/review",approval="admin/territorial-review",approve={action:"approve",sourceId:"fixture",evidenceReviewed:true};
const deniedDb={unsafe:async()=>{throw Error("unexpected query")}};
test("review closed by default and rejects credentials or invalid payload",async()=>{expect((await createTerritorialReviewRoutes(deniedDb,auth,origins,{})(req(stage,c)))?.status).toBe(404);const f=createTerritorialReviewRoutes(deniedDb,auth,origins,env);expect((await f(req(stage,c,"wrong")))?.status).toBe(403);for(const value of [{...c,publishable:true},{...c,latitude:9},{...c,activityStatus:"closed_candidate"},{...c,evidenceUrl:"http://example.com"},{...c,activityStatus:"active_candidate",evidenceDate:"2026-02-30"}])expect((await f(req(stage,value)))?.status).toBe(400);});
test("machine credential stages only; no approval authority",async()=>{const f=createTerritorialReviewRoutes({unsafe:async(q,p)=>{expect(q).toContain("stage_territorial_review");expect(p[0]).toBe("fixture");return [{status:"review_required"}];}},guest,origins,{...env,RADAR_TERRITORIAL_APPROVAL_ENABLED:"true"});const r=await f(req(stage,c));expect(r?.status).toBe(201);expect((await r!.json()).publishable).toBe(false);expect((await f(req(approval,approve)))?.status).toBe(403);});
test("approval requires human admin session, separate flag and explicit evidence review",async()=>{const f=createTerritorialReviewRoutes(deniedDb,auth,origins,env);expect((await f(req(approval,approve)))?.status).toBe(503);const g=createTerritorialReviewRoutes({unsafe:async(q,p)=>{expect(q).toContain("approve_territorial_review");expect(p).toEqual(["fixture",admin.id]);return [{status:"published"}];}},auth,origins,{...env,RADAR_TERRITORIAL_APPROVAL_ENABLED:"true"});expect((await g(req(approval,{...approve,evidenceReviewed:false})))?.status).toBe(400);expect((await g(req(approval,{...approve,accountRef:admin.id})))?.status).toBe(400);expect((await g(req(approval,approve)))?.status).toBe(201);});

test("private batch worker can resume a batch but cannot authorize candidates",async()=>{
 const batchToken="test-only-territorial-publication-token";
 const batchId="00000000-0000-4000-8000-000000000003";
 const path="internal/territorial/publication";
 const process={action:"process",batchId};
 let blocks=0;
 const f=createTerritorialReviewRoutes({
  unsafe:async(query,params)=>{
   expect(query).toContain("process_territorial_batch");
   expect(params).toEqual([batchId]);
   blocks++;
   return [{result:{status:"processed",counts:blocks===1?{approved:1}:{published:11}}}];
  },
 },guest,origins,{...env,RADAR_TERRITORIAL_BATCH_ENABLED:"true",RADAR_TERRITORIAL_APPROVAL_ENABLED:"true",RADAR_TERRITORIAL_PUBLICATION_TOKEN:batchToken});
 expect((await f(req(path,process)))?.status).toBe(403);
 expect((await f(req(path,{...process,sourceIds:["fixture"]},batchToken)))?.status).toBe(400);
 expect((await f(req(path,{action:"authorize_batch",sourceIds:["fixture"]},batchToken)))?.status).toBe(400);
 const result=await f(req(path,process,batchToken));
 expect(result?.status).toBe(200);
 expect(blocks).toBe(2);
 expect((await result!.json()).counts).toEqual({published:11});
});
