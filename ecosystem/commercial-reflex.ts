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
    try{await remember(store,{id,subject,kind:"observation",recordedAt:now,occurredAt:v.currentUpdatedAt,sourceUrl:v.sourceUrl,evidenceIds:[v.previousEvidenceId,v.currentEvidenceId],statement:JSON.stringify(v)},now);}catch(error){if(!await store.get(id))throw error;}
   }
   const saved=await store.get(id);
   if(!saved||saved.subject!==subject||saved.kind!=="observation"||saved.sourceUrl!==v.sourceUrl)throw Error("invalid stored reflex");
   const original=JSON.parse(saved.statement);
   if(original.kind!==v.kind||original.previousMinor!==v.previousMinor||original.currentMinor!==v.currentMinor||original.previousUpdatedAt!==v.previousUpdatedAt||original.currentUpdatedAt!==v.currentUpdatedAt||saved.evidenceIds.length!==2)throw Error("commercial reflex identity conflict");
   const expiresAt=saved.recordedAt+ttlMs;
   if(expiresAt>now)signals.push({id,kind:"commercial.variation",subject,observedAt:saved.recordedAt,expiresAt});
  }
 }
 return signals;
}
/** Persist the nervous checkpoint before exposing work. No market inference or AI call. */
export async function commercialReflexCycle(db:Database,scope:string,initial:CycleState,subjects:readonly string[],now:number,policy:CyclePolicy){
 await commercialReflexes(new D1Memory(db),subjects,now,policy.ttlMs);
 const signals=await pendingCommercialSignals(db,scope,now,policy.ttlMs);
 const input:CycleInput={observations:[],previous:[],references:[],signals,marketSignals:[],channels:[],feedback:[]};
 const result=await persistentCycle(db,scope,initial,input,now,policy);
 if(result.committed){
  const seen=result.result.state.nervous.seen;
  for(const s of signals)if(Object.hasOwn(seen,s.id)){
   const receipt=await db.prepare("INSERT INTO ecosystem_commercial_delivery(scope,event_id,delivered_at) VALUES(?,?,?) ON CONFLICT(scope,event_id) DO NOTHING").bind(scope,s.id,now).run();
   if(!receipt.success)throw Error("commercial delivery receipt failed");
  }
 }
 return result;
}

/** Immutable memory doubles as an outbox. Receipts are written only after a durable
 * nervous checkpoint. A crash between checkpoint and receipt safely replays. */
export async function pendingCommercialSignals(db:Database,scope:string,now:number,ttlMs:number):Promise<Signal[]>{
 if(!scope.trim()||!Number.isSafeInteger(now)||now<0||!Number.isSafeInteger(ttlMs)||ttlMs<=0||!Number.isSafeInteger(now+ttlMs))throw Error("invalid delivery policy");
 const rows=await db.prepare("SELECT m.id,m.subject,m.recorded_at FROM ecosystem_memory m WHERE m.kind='observation' AND m.id LIKE '[\"commercial.variation\",%' AND m.recorded_at<=? AND m.recorded_at>? AND NOT EXISTS (SELECT 1 FROM ecosystem_commercial_delivery d WHERE d.scope=? AND d.event_id=m.id) ORDER BY m.recorded_at,m.id LIMIT 100").bind(now,now-ttlMs,scope).all<{id:string;subject:string;recorded_at:number}>();
 if(!rows.success||!Array.isArray(rows.results))throw Error("commercial outbox read failed");
 return rows.results.map(r=>({id:r.id,subject:r.subject,kind:"commercial.variation",observedAt:r.recorded_at,expiresAt:r.recorded_at+ttlMs}));
}
