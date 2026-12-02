import type {Database} from "./d1-store";
import type {MemoryStore} from "./memory";
import {collectGccPage,gccUrl,type GccLane} from "./gcc-ingestion";

const cooldown=300000, refresh=3600000, maxPages=10000;
type State={cursor:string|null;page:number;attempts:number;dueAt:number;status:"ready"|"reserved"|"retry"|"blocked"|"complete";cycle:number;pages:number;observations:number;excluded:number};
const initial:State={cursor:null,page:1,attempts:0,dueAt:0,status:"ready",cycle:1,pages:0,observations:0,excluded:0};
type Versioned={version:number;state:State};
export class GccProgress{
 constructor(private readonly db:Database){}
 async load(lane:GccLane):Promise<Versioned|null>{
  const row=await this.db.prepare("SELECT version,state_json FROM ecosystem_gcc_progress WHERE lane=?").bind(lane).first<{version:number;state_json:string}>();
  return row?{version:row.version,state:JSON.parse(row.state_json) as State}:null;
 }
 async save(lane:GccLane,version:number|null,state:State){
  const q=version===null?this.db.prepare("INSERT INTO ecosystem_gcc_progress(lane,version,state_json) VALUES(?,0,?) ON CONFLICT(lane) DO NOTHING").bind(lane,JSON.stringify(state)):this.db.prepare("UPDATE ecosystem_gcc_progress SET version=version+1,state_json=? WHERE lane=? AND version=?").bind(JSON.stringify(state),lane,version);
  const r=await q.run();if(!r.success||typeof r.meta?.changes!=="number")throw Error("GCC progress write failed");
  return r.meta.changes===1;
 }
}
/** One bounded page per tick, with reservation before network access and CAS publication. */
export async function advanceGcc(db:Database,store:MemoryStore,lane:GccLane,clock:()=>number,fetcher:typeof fetch=fetch){
 gccUrl(lane);
 const now=clock();if(!Number.isSafeInteger(now)||now<0||!Number.isSafeInteger(now+refresh))throw Error("invalid GCC clock");
 const progress=new GccProgress(db);
 let current=await progress.load(lane);
 if(!current){await progress.save(lane,null,initial);current=await progress.load(lane);}
 if(!current)throw Error("GCC checkpoint missing");
 let s=current.state;
 if(s.status==="blocked")return {status:"blocked" as const,state:s};
 if(s.dueAt>now)return {status:"deferred" as const,state:s};
 if(s.status==="complete")s={...initial,cycle:s.cycle+1};
 if(s.attempts>=3||s.page>maxPages){
  const blocked:State={...s,status:"blocked"};
  return {status:await progress.save(lane,current.version,blocked)?"blocked" as const:"conflict" as const,state:blocked};
 }
 const reserved:State={...s,attempts:s.attempts+1,dueAt:now+cooldown,status:"reserved"};
 if(!await progress.save(lane,current.version,reserved))return {status:"conflict" as const,state:s};
 let next:State;
 try{
  const result=await collectGccPage(store,lane,now,s.cursor,fetcher);
  if(result.page!==s.page)throw Error("GCC unexpected page");
  next={...reserved,cursor:result.nextCursor,page:s.page+1,attempts:0,dueAt:result.nextCursor?0:now+refresh,status:result.nextCursor?"ready":"complete",pages:s.pages+1,observations:s.observations+result.inserted+result.duplicate,excluded:s.excluded+result.excluded};
 }catch{
  next={...reserved,status:reserved.attempts>=3?"blocked":"retry"};
 }
 const committed=await progress.save(lane,current.version+1,next);
 return {status:committed?next.status:"conflict" as const,state:next};
}
