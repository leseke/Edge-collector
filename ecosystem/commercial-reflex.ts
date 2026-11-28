import {commercialVariations} from "./commercial-variation";
import {remember,type MemoryStore} from "./memory";
import {D1Memory,type Database} from "./d1-store";
import {persistentCycle} from "./persistent-cycle";
import type {CycleInput,CyclePolicy,CycleState} from "./homeostasis";
import type {Signal} from "./nervous-system";

const eventId=(subject:string,url:string,source:string,previous:number,current:number)=>JSON.stringify(["commercial.variation",subject,url,source,previous,current]);
/** Derive from stored observations only. Stable identity survives archive replay. */
export async function commercialReflexes(store:MemoryStore,subjects:readonly string[],now:number,ttlMs:number):Promise<Signal[]>{
 if(!Number.isSafeInteger(now)||now<0||!Number.isSafeInteger(ttlMs)||ttlMs<=0||!Number.isSafeInteger(now+ttlMs))throw Error("invalid reflex clock");
 if(subjects.length>1000)throw Error("reflex batch too large");
 const signals:Signal[]=[];
 for(const subject of [...new Set(subjects)].sort()){
  for(const v of await commercialVariations(store,subject,now)){
   const id=eventId(subject,v.sourceUrl,v.source,v.previousUpdatedAt,v.currentUpdatedAt);
   const previous=await store.get(id);
   if(!previous){
    await remember(store,{id,subject,kind:"observation",recordedAt:now,occurredAt:v.currentUpdatedAt,sourceUrl:v.sourceUrl,evidenceIds:[v.previousEvidenceId,v.currentEvidenceId],statement:JSON.stringify(v)},now);
   }
   const saved=await store.get(id);
   if(!saved||saved.subject!==subject||saved.kind!=="observation"||saved.sourceUrl!==v.sourceUrl)throw Error("invalid stored reflex");
   const expiresAt=saved.recordedAt+ttlMs;
   if(expiresAt>now)signals.push({id,kind:"commercial.variation",subject,observedAt:saved.recordedAt,expiresAt});
  }
 }
 return signals;
}
/** Persist the nervous checkpoint before exposing work. No market inference or AI call. */
export async function commercialReflexCycle(db:Database,scope:string,initial:CycleState,subjects:readonly string[],now:number,policy:CyclePolicy){
 const signals=await commercialReflexes(new D1Memory(db),subjects,now,policy.ttlMs);
 const input:CycleInput={observations:[],previous:[],references:[],signals,marketSignals:[],channels:[],feedback:[]};
 return persistentCycle(db,scope,initial,input,now,policy);
}
