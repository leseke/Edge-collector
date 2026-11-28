import type {Database} from "./d1-store";
import type {MemoryStore} from "./memory";
import {pullCommercialHistory} from "./commercial-ingestion";
const shaPattern=/^[a-f0-9]{40}$/;
type State={page:number;pending:string[];attempts:number;dueAt:number;done:boolean;blocked:boolean;completed:number;lastFailure:boolean};
const initial:State={page:1,pending:[],attempts:0,dueAt:0,done:false,blocked:false,completed:0,lastFailure:false};
export class HistoryProgress {
 constructor(private readonly db:Database){}
 async load(head:string):Promise<{version:number;state:State}|null>{
  const r=await this.db.prepare("SELECT version,state_json FROM ecosystem_history_progress WHERE head=?").bind(head).first<{version:number;state_json:string}>();
  return r?{version:r.version,state:JSON.parse(r.state_json) as State}:null;
 }
 async save(head:string,version:number|null,state:State){
  const q=version===null?this.db.prepare("INSERT INTO ecosystem_history_progress(head,version,state_json) VALUES(?,0,?) ON CONFLICT(head) DO NOTHING").bind(head,JSON.stringify(state)):this.db.prepare("UPDATE ecosystem_history_progress SET version=version+1,state_json=? WHERE head=? AND version=?").bind(JSON.stringify(state),head,version);
  const r=await q.run();if(!r.success||typeof r.meta?.changes!=="number")throw Error("history checkpoint write failed");return r.meta.changes===1;
 }
}
export async function discoverPinnedHistory(head:string,page:number,fetcher:typeof fetch=fetch):Promise<string[]>{
 if(!shaPattern.test(head)||!Number.isSafeInteger(page)||page<1||page>1000)throw Error("invalid history cursor");
 const res=await fetcher("https://api.github.com/repos/leseke/Edge-collector/commits?sha="+head+"&path=latest.json&per_page=10&page="+page,{redirect:"error",headers:{Accept:"application/vnd.github+json"},signal:AbortSignal.timeout(10000)});
 if(!res.ok)throw Error("history index unavailable: "+res.status);
 const rows:unknown=await res.json();
 if(!Array.isArray(rows)||rows.length>10||rows.some(r=>!r||typeof r.sha!=="string"||!shaPattern.test(r.sha)))throw Error("invalid history index");
 const ids=rows.map(r=>r.sha as string);if(new Set(ids).size!==ids.length)throw Error("duplicate history index");
 return ids;
}
export async function resolveHistoryHead(fetcher:typeof fetch=fetch){
 const res=await fetcher("https://api.github.com/repos/leseke/Edge-collector/branches/edge/commercial-history",{redirect:"error",signal:AbortSignal.timeout(10000)});
 if(!res.ok)throw Error("history head unavailable: "+res.status);
 const body=await res.json();if(typeof body.commit?.sha!=="string"||!shaPattern.test(body.commit.sha))throw Error("invalid history head");
 return body.commit.sha as string;
}
/** One bounded operation per call. CAS reserves the attempt before external reads.
 * A crashed operation is retried after its cooldown; immutable imports may replay safely.
 * Caller supplies a real clock and schedules the next tick. */
export async function advanceHistory(db:Database,store:MemoryStore,head:string,clock:()=>number,fetcher:typeof fetch=fetch){
 if(!shaPattern.test(head))throw Error("invalid history head");
 const now=clock();if(!Number.isSafeInteger(now)||now<0||!Number.isSafeInteger(now+300000))throw Error("invalid history clock");
 const progress=new HistoryProgress(db);
 let current=await progress.load(head);
 if(!current){await progress.save(head,null,initial);current=await progress.load(head);}
 if(!current)throw Error("history checkpoint missing");
 const s=current.state;
 if(s.done||s.blocked)return {status:s.done?"done":"blocked",state:s};
 if(s.dueAt>now)return {status:"deferred",state:s};
 if(s.attempts>=3||s.page>1000){
  const next={...s,blocked:true,lastFailure:true};
  return {status:await progress.save(head,current.version,next)?"blocked":"conflict",state:next};
 }
 const reserved={...s,attempts:s.attempts+1,dueAt:now+300000};
 if(!await progress.save(head,current.version,reserved))return {status:"conflict",state:s};
 let next:State;
 let subjects:string[]=[];
 try{
  if(s.pending.length){
   const result=await pullCommercialHistory(store,now,[s.pending[0]],fetcher);
   if(result.failures.length||result.results.length!==1)throw Error("archive import failed");
   const pending=s.pending.slice(1);
   subjects=result.subjects;
   next={...reserved,pending,page:pending.length?s.page:s.page+1,completed:s.completed+1,attempts:0,dueAt:0,lastFailure:false};
  }else{
   const ids=await discoverPinnedHistory(head,s.page,fetcher);
   next={...reserved,pending:ids,done:ids.length===0,attempts:0,dueAt:0,lastFailure:false};
  }
 }catch{
  next={...reserved,lastFailure:true,blocked:reserved.attempts>=3};
 }
 const committed=await progress.save(head,current.version+1,next);
 return {status:!committed?"conflict":next.blocked?"blocked":next.lastFailure?"retry":next.done?"done":"advanced",state:next,subjects:committed?subjects:[]};
}
