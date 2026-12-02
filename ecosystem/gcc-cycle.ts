import {D1Memory,type Database} from "./d1-store";
import {advanceGcc,GccProgress} from "./gcc-progress";
import type {GccLane} from "./gcc-ingestion";

const lanes=["fixed","auction","closed"] as const;
export async function gccCoverage(db:Database,now:number){
 if(!Number.isSafeInteger(now)||now<0)throw Error("invalid coverage clock");
 const progress=new GccProgress(db);
 const coverage=await Promise.all(lanes.map(async lane=>{
  const p=await progress.load(lane);
  return {lane,status:p?.state.status??"not_started",cycle:p?.state.cycle??null,pages:p?.state.pages??null,observations:p?.state.observations??null,excluded:p?.state.excluded??null,nextEligibleAt:p?.state.dueAt??null};
 }));
 return {schema:"edge.gcc.coverage.v1" as const,generatedAt:now,scope:"Pokemon",coverage,marketCensusEstablished:false,paidSalesVerified:false};
}
/** A scheduler invocation processes at most one page per lane. No paid calls. */
export async function runGccTick(db:Database,clock:()=>number=Date.now,fetcher:typeof fetch=fetch){
 const memory=new D1Memory(db);
 const outcomes:{lane:GccLane;status:string}[]=[];
 for(const lane of lanes){
  try{const r=await advanceGcc(db,memory,lane,clock,fetcher);outcomes.push({lane,status:r.status});}
  catch{outcomes.push({lane,status:"internal_error"});}
 }
 return {outcomes,coverage:await gccCoverage(db,clock())};
}
