import {randomUUID,createHash} from "node:crypto";
import {D1Memory,D1Checkpoints,type Database} from "./d1-store";
import {JobLeases} from "./job-lease";
import {pullCommercial} from "./commercial-ingestion";
import {remember,type MemoryEntry,type MemoryStore} from "./memory";
import type {PriceVariation} from "./commercial-variation";

export type Finding={status:"same_source_consistent"|"same_source_changed"|"same_source_conflict"|"stale_source"|"missing_coverage";eventId:string;subject:string;observedPriceMinor:number|null;sourceUpdatedAt:number|null;evidenceIds:string[];snapshotId:string|null;readPath?:"direct_tcgdex";independentlyVerified:false;demandEstablished:false};
function parseEvent(event:MemoryEntry):PriceVariation{
 const v=JSON.parse(event.statement) as PriceVariation;
 if(event.kind!=="observation"||v.kind!=="indicative_price_change"||v.subject!==event.subject||v.sourceUrl!==event.sourceUrl||v.currency!=="EUR"||v.independentlyVerified!==false||v.executionAllowed!==false||!Number.isSafeInteger(v.currentMinor)||v.currentMinor<=0||!Number.isSafeInteger(v.currentUpdatedAt)||event.evidenceIds.length!==2||!event.evidenceIds.includes(v.previousEvidenceId)||!event.evidenceIds.includes(v.currentEvidenceId))throw Error("invalid commercial event");
 return v;
}
/** Re-read the publisher, not arbitrary URLs from stored data. Same feed never counts as independent confirmation. */
export async function investigateCommercial(store:MemoryStore,event:MemoryEntry,now:number,fetcher:typeof fetch=fetch):Promise<Finding>{
 const v=parseEvent(event);
 const capture=await pullCommercial(store,now,fetcher);
 const rows=await store.timeline(event.subject,now,1000);
 const candidates=rows.flatMap(e=>{
  if(e.kind!=="observation"||e.sourceUrl!==v.sourceUrl)return [];
  try{const d=JSON.parse(e.statement);const at=Date.parse(d.sourceUpdatedAt);
   return d.schema==="edge.ecosystem.commercial.v1"&&d.snapshotId===capture.snapshotId&&d.source===v.source&&d.priceKind==="indicative"&&d.currency==="EUR"&&d.marketLanguage==="UNKNOWN"&&d.marketLanguageVerified===false&&Number.isSafeInteger(d.priceMinor)&&d.priceMinor>0&&Number.isFinite(at)&&at<=e.occurredAt?[{e,price:d.priceMinor as number,at}]:[];
  }catch{return [];}
 });
 const base={eventId:event.id,subject:event.subject,snapshotId:capture.snapshotId,independentlyVerified:false as const,demandEstablished:false as const};
 if(!candidates.length)return {...base,status:"missing_coverage",observedPriceMinor:null,sourceUpdatedAt:null,evidenceIds:[event.id]};
 const at=Math.max(...candidates.map(c=>c.at)),latest=candidates.filter(c=>c.at===at);
 const evidenceIds=[...new Set([event.id,...latest.map(c=>c.e.id)])];
 if(new Set(latest.map(c=>c.price)).size!==1)return {...base,status:"same_source_conflict",observedPriceMinor:null,sourceUpdatedAt:at,evidenceIds};
 const price=latest[0].price;
 const status=at<v.currentUpdatedAt?"stale_source":at===v.currentUpdatedAt&&price!==v.currentMinor?"same_source_conflict":price===v.currentMinor?"same_source_consistent":"same_source_changed";
 return {...base,status,observedPriceMinor:price,sourceUpdatedAt:at,evidenceIds};
}
/** Alternative transport for the SAME upstream aggregate; not independent evidence. */
export async function investigateDirect(store:MemoryStore,event:MemoryEntry,now:number,fetcher:typeof fetch=fetch):Promise<Finding>{
 const v=parseEvent(event);
 const id=event.subject.replace(/^pokemon_card_/,"");
 if(!/^pokemon_card_[a-zA-Z0-9_.-]+$/.test(event.subject)||id==="."||id==="..")throw Error("unsupported card identity");
 const url="https://api.tcgdex.net/v2/fr/cards/"+encodeURIComponent(id);
 if(v.sourceUrl!==url||v.source!=="Cardmarket indication via TCGdex")throw Error("unsupported direct source");
 const response=await fetcher(url,{redirect:"error",cache:"no-store",headers:{Accept:"application/json"},signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw Error("direct source unavailable");
 const body=await response.text();
 if(Buffer.byteLength(body)>1000000)throw Error("direct response too large");
 const card=JSON.parse(body),p=(card.pricing??card.prices)?.cardmarket;
 if(card.id!==id||p?.unit!=="EUR"||typeof p.low!=="number"&&typeof p.low!=="string")throw Error("invalid direct observation");
 const raw=String(p.low),at=Date.parse(p.updated);
 if(!/^\d+(?:\.\d{1,2})?$/.test(raw)||!Number.isSafeInteger(at)||at<0||at>now)throw Error("invalid direct price or time");
 const price=Math.round(Number(raw)*100);
 if(!Number.isSafeInteger(price)||price<=0)throw Error("invalid direct price");
 const hash=createHash("sha256").update(body).digest("hex");
 const evidenceId=JSON.stringify(["commercial-direct",event.subject,hash]);
 const old=await store.get(evidenceId);
 await remember(store,{id:evidenceId,subject:event.subject,kind:"observation",recordedAt:old?.recordedAt??now,occurredAt:at,sourceUrl:url,evidenceIds:[],statement:JSON.stringify({schema:"edge.ecosystem.direct.v1",source:v.source,priceKind:"indicative",currency:"EUR",priceMinor:price,sourceUpdatedAt:p.updated,bodySha256:hash,marketLanguage:"UNKNOWN",independentlyVerified:false})},now);
 const status=at<v.currentUpdatedAt?"stale_source":at===v.currentUpdatedAt&&price!==v.currentMinor?"same_source_conflict":price===v.currentMinor?"same_source_consistent":"same_source_changed";
 return {status,eventId:event.id,subject:event.subject,observedPriceMinor:price,sourceUpdatedAt:at,evidenceIds:[event.id,evidenceId],snapshotId:null,readPath:"direct_tcgdex",independentlyVerified:false,demandEstablished:false};
}
/** Execute at most one admitted commercial verification. Durable lease fences completion. */
export async function runCommercialInvestigation(db:Database,scope:string,clock:()=>number,fetcher:typeof fetch=fetch){
 const now=clock(),checkpoint=await new D1Checkpoints(db).load(scope);
 if(!checkpoint)return {status:"idle" as const};
 const memory=new D1Memory(db),leases=new JobLeases(db);
 for(const job of checkpoint.state.outstanding){
  if(job.kind!=="verify"||job.dueAt>now)continue;
  let id:unknown;try{const p=JSON.parse(job.id);if(!Array.isArray(p)||p[1]!=="verify")continue;id=p[0];}catch{continue;}
  if(typeof id!=="string"||!id.startsWith('["commercial.variation",'))continue;
  const event=await memory.get(id);if(!event)continue;
  const cached=await db.prepare("SELECT result_json FROM ecosystem_job_result WHERE scope=? AND job_id=?").bind(scope,job.id).first<{result_json:string}>();
  if(cached)continue;
  const previous=await db.prepare("SELECT attempts,next_at FROM ecosystem_investigation_attempt WHERE scope=? AND job_id=?").bind(scope,job.id).first<{attempts:number;next_at:number}>();
  if(previous&&previous.next_at>now)continue;
  const token=randomUUID();
  if(!await leases.claim(scope,job.id,token,now,60000))continue;
  // Reservation is fenced by the live lease and persisted before any external read.
  const reservation=await db.prepare("INSERT INTO ecosystem_investigation_attempt(scope,job_id,attempts,next_at) SELECT scope,job_id,1,? FROM ecosystem_job_lease WHERE scope=? AND job_id=? AND token=? AND completed_at IS NULL AND expires_at>? ON CONFLICT(scope,job_id) DO UPDATE SET attempts=ecosystem_investigation_attempt.attempts+1,next_at=excluded.next_at WHERE ecosystem_investigation_attempt.attempts<3 AND ecosystem_investigation_attempt.next_at<=? RETURNING attempts").bind(now+300000,scope,job.id,token,now,now).all<{attempts:number}>();
  if(!reservation.success||!Array.isArray(reservation.results))throw Error("investigation reservation failed");
  const attempt=reservation.results[0]?.attempts;
  const exhausted=async()=>{
   const finding={status:"attempts_exhausted" as const,eventId:event.id,subject:event.subject,observedPriceMinor:null,sourceUpdatedAt:null,evidenceIds:[event.id],snapshotId:null,independentlyVerified:false as const,demandEstablished:false as const};
   return await leases.completeWithResult(scope,job.id,token,clock(),JSON.stringify(finding))?{status:"exhausted" as const,finding}:{status:"lease_lost" as const};
  };
  if(!attempt){
   if(previous?.attempts===3)return exhausted();
   return {status:"lease_lost" as const};
  }
  let finding:Finding;
  try{finding=attempt===2&&event.sourceUrl?.startsWith("https://api.tcgdex.net/")&&parseEvent(event).source==="Cardmarket indication via TCGdex"?await investigateDirect(memory,event,now,fetcher):await investigateCommercial(memory,event,now,fetcher);}
  catch{
   if(attempt===3)return exhausted();
   // Keep the reservation and lease on failure; a later tick may retry after cooldown.
   return {status:"retry_scheduled" as const,attempt,dueAt:now+300000};
  }
  const completed=await leases.completeWithResult(scope,job.id,token,clock(),JSON.stringify(finding));
  return completed?{status:"completed" as const,finding}:{status:"lease_lost" as const};
 }
 return {status:"idle" as const};
}
