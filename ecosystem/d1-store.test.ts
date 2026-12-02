import { test } from "node:test";
import { strict as assert } from "node:assert";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { D1Memory, D1Checkpoints, type Database, type Statement } from "./d1-store";
import { remember } from "./memory";
import { JobLeases } from "./job-lease";
import { executeExternal } from "./external-operation";
import { RecoveryStore } from "./recovery-store";
import { dispatchRead } from "./persistent-dispatcher";
import { persistentCycle } from "./persistent-cycle";
import type { MemoryEntry } from "./memory";
import type { CycleState } from "./homeostasis";
function database(){
 const sqlite=new DatabaseSync(":memory:");
 sqlite.exec("PRAGMA foreign_keys=ON");
 for(const f of ["memory.sql","checkpoint.sql","job-lease.sql","job-result.sql","recovery-state.sql","dispatch-lock.sql","external-operation.sql","history-progress.sql","commercial-delivery.sql"])sqlite.exec(readFileSync("ecosystem/"+f,"utf8"));
 type V=string|number|null;
 class Query implements Statement{
  constructor(readonly sql:string,readonly args:V[]=[]){}
  bind(...args:V[]){return new Query(this.sql,args);}
  async first<T>(){return (sqlite.prepare(this.sql).get(...this.args)??null) as T|null;}
  async all<T>(){return {success:true,results:sqlite.prepare(this.sql).all(...this.args) as T[]};}
  execute(){return {success:true,meta:{changes:Number(sqlite.prepare(this.sql).run(...this.args).changes)}};}
  async run(){return this.execute();}
 }
 const db:Database={prepare:s=>new Query(s),async batch(statements){sqlite.exec("BEGIN");try{const result=statements.map(s=>(s as Query).execute());sqlite.exec("COMMIT");return result;}catch(e){sqlite.exec("ROLLBACK");throw e;}}};
 return {db,sqlite};
}
const entry:MemoryEntry={id:"o",subject:"p",kind:"observation",recordedAt:10,occurredAt:9,statement:"test",sourceUrl:"https://example.com",evidenceIds:[]};
const state:CycleState={nervous:{resources:{capacity:100,available:80,reserve:20,refillPerMs:1,updatedAt:10,pending:[]},seen:{},inbox:[]},outstanding:[{id:"j",kind:"verify",cost:10,priority:90,dueAt:10}]};
test("memory survives adapter reconstruction and refuses conflicting ID",async()=>{const {db,sqlite}=database();try{await remember(new D1Memory(db),entry,10);const m=new D1Memory(db);assert.equal((await m.get("o"))?.statement,"test");assert.equal(await m.append(entry),"duplicate");await assert.rejects(m.append({...entry,statement:"changed"}));}finally{sqlite.close();}});
test("failed evidence insertion rolls back the whole batch",async()=>{const {db,sqlite}=database();try{const m=new D1Memory(db);await assert.rejects(m.append({...entry,id:"h",kind:"hypothesis",evidenceIds:["missing"]}));assert.equal(await m.get("h"),null);}finally{sqlite.close();}});
test("immutable records cannot be updated or deleted through SQL",async()=>{const {db,sqlite}=database();try{await new D1Memory(db).append(entry);assert.throws(()=>sqlite.exec("UPDATE ecosystem_memory SET statement='changed'"));assert.throws(()=>sqlite.exec("DELETE FROM ecosystem_memory"));}finally{sqlite.close();}});
test("checkpoint restores outstanding tasks and rejects stale concurrent writes",async()=>{const {db,sqlite}=database();try{const a=new D1Checkpoints(db),b=new D1Checkpoints(db);assert.equal(await a.save("edge",null,state,10),true);assert.equal(await b.save("edge",null,state,10),false);assert.deepEqual(await b.load("edge"),{version:0,state});assert.equal(await a.save("edge",0,state,11),true);assert.equal(await b.save("edge",0,{...state,outstanding:[]},12),false);assert.deepEqual(await b.load("edge"),{version:1,state});}finally{sqlite.close();}});

test("simultaneous claims admit only one active owner",async()=>{const {db,sqlite}=database();try{const a=new JobLeases(db),b=new JobLeases(db);const claims=await Promise.all([a.claim("edge","j","a",10,100),b.claim("edge","j","b",10,100)]);assert.equal(claims.filter(Boolean).length,1);assert.equal(await b.claim("edge","j","c",109,100),false);}finally{sqlite.close();}});
test("expired lease can be recovered and stale owner cannot complete",async()=>{const {db,sqlite}=database();try{const a=new JobLeases(db),b=new JobLeases(db);assert.equal(await a.claim("edge","j","a",10,20),true);assert.equal(await a.complete("edge","j","a",30),false);assert.equal(await b.claim("edge","j","b",30,20),true);assert.equal(await a.complete("edge","j","a",31),false);assert.equal(await b.complete("edge","j","b",31),true);assert.equal(await a.claim("edge","j","c",100,20),false);}finally{sqlite.close();}});
test("completed jobs cannot be completed twice or reclaimed",async()=>{const {db,sqlite}=database();try{const l=new JobLeases(db);await l.claim("edge","j","a",10,20);assert.equal(await l.complete("edge","j","a",11),true);assert.equal(await l.complete("edge","j","a",12),false);assert.equal(await l.claim("edge","j","b",100,20),false);}finally{sqlite.close();}});
test("leases are scoped by ecosystem and job identity",async()=>{const {db,sqlite}=database();try{const l=new JobLeases(db);assert.equal(await l.claim("edge","j","a",10,20),true);assert.equal(await l.claim("other","j","b",10,20),true);assert.equal(await l.claim("edge","k","c",10,20),true);}finally{sqlite.close();}});
test("invalid lease duration and completion without ownership are rejected",async()=>{const {db,sqlite}=database();try{const l=new JobLeases(db);await assert.rejects(l.claim("edge","j","a",10,0));assert.equal(await l.complete("edge","j","a",10),false);await l.claim("edge","j","b",10,20);assert.equal(await l.complete("edge","j","a",11),false);}finally{sqlite.close();}});

test("result and completion are committed together and replay is harmless",async()=>{const {db,sqlite}=database();try{const l=new JobLeases(db);await l.claim("edge","j","a",10,20);assert.equal(await l.completeWithResult("edge","j","a",11,'{"value":1}'),true);assert.equal(await l.completeWithResult("edge","j","a",12,'{"value":2}'),false);assert.equal(await l.claim("edge","j","b",40,20),false);assert.equal(sqlite.prepare("SELECT result_json FROM ecosystem_job_result").get()?.result_json,'{"value":1}');assert.equal(sqlite.prepare("SELECT completed_at FROM ecosystem_job_lease").get()?.completed_at,11);}finally{sqlite.close();}});
test("expired or superseded owners cannot publish results",async()=>{const {db,sqlite}=database();try{const l=new JobLeases(db);await l.claim("edge","j","a",10,20);assert.equal(await l.completeWithResult("edge","j","a",30,"{}"),false);await l.claim("edge","j","b",30,20);assert.equal(await l.completeWithResult("edge","j","a",31,"{}"),false);assert.equal(await l.completeWithResult("edge","j","b",31,"{}"),true);}finally{sqlite.close();}});
test("invalid JSON cannot mark a task complete",async()=>{const {db,sqlite}=database();try{const l=new JobLeases(db);await l.claim("edge","j","a",10,20);await assert.rejects(l.completeWithResult("edge","j","a",11,"invalid"));assert.equal(sqlite.prepare("SELECT completed_at FROM ecosystem_job_lease").get()?.completed_at,null);assert.equal(await l.completeWithResult("edge","j","a",12,"{}"),true);}finally{sqlite.close();}});
test("stored results are immutable",async()=>{const {db,sqlite}=database();try{const l=new JobLeases(db);await l.claim("edge","j","a",10,20);await l.completeWithResult("edge","j","a",11,"{}");assert.throws(()=>sqlite.exec("UPDATE ecosystem_job_result SET result_json='null'"));assert.throws(()=>sqlite.exec("DELETE FROM ecosystem_job_result"));}finally{sqlite.close();}});

const emptyCycle={observations:[],previous:[],references:[],signals:[],marketSignals:[],channels:[],feedback:[]};
const cyclePolicy={costs:{collect:10,verify:10,archive:5,analyze:20},ttlMs:1000,marketWindowMs:1000,adaptation:{windowMs:1000,minSamples:5,minIntervalMs:10,maxIntervalMs:1000}};
test("restart reconciles a committed result even when checkpoint still lists the job",async()=>{const {db,sqlite}=database();try{await new D1Checkpoints(db).save("edge",null,state,10);const l=new JobLeases(db);await l.claim("edge","j","a",10,20);await l.completeWithResult("edge","j","a",11,"{}");const r=await persistentCycle(db,"edge",state,emptyCycle,12,cyclePolicy);assert.ok(r.committed);if(r.committed)assert.deepEqual(r.result.state.outstanding,[]);assert.equal((await new D1Checkpoints(db).load("edge"))?.state.outstanding.length,0);}finally{sqlite.close();}});
test("restart preserves unfinished jobs and results belonging to another scope",async()=>{const {db,sqlite}=database();try{await new D1Checkpoints(db).save("edge",null,state,10);const l=new JobLeases(db);await l.claim("other","j","a",10,20);await l.completeWithResult("other","j","a",11,"{}");const r=await persistentCycle(db,"edge",state,emptyCycle,12,cyclePolicy);assert.ok(r.committed);if(r.committed)assert.deepEqual(r.result.state.outstanding,state.outstanding);}finally{sqlite.close();}});

const recoveryState:import("./recovery-store").RecoveryState={work:[{id:"read",sourceId:"a",capability:"sold",attempts:0,dueAt:0,status:"pending"}],sources:[{id:"a",capability:"sold",failures:2,blockedUntil:0,disabled:false}]};
test("attempt reserved before read survives restart and counts toward limit",async()=>{const {db,sqlite}=database();try{const a=new RecoveryStore(db);assert.equal(await a.save("edge",null,recoveryState),true);assert.equal((await a.reserveAttempt("edge","read",10,2))?.work.attempts,1);const b=new RecoveryStore(db);assert.equal((await b.load("edge"))?.state.sources[0].failures,2);assert.equal((await b.reserveAttempt("edge","read",11,2))?.work.attempts,2);assert.equal(await b.reserveAttempt("edge","read",12,2),null);}finally{sqlite.close();}});
test("concurrent reservations cannot overwrite the same recovery version",async()=>{const {db,sqlite}=database();try{const a=new RecoveryStore(db),b=new RecoveryStore(db);await a.save("edge",null,recoveryState);const r=await Promise.all([a.reserveAttempt("edge","read",10,3),b.reserveAttempt("edge","read",10,3)]);assert.equal(r.filter(Boolean).length,1);assert.equal((await a.load("edge"))?.state.work[0].attempts,1);}finally{sqlite.close();}});
test("blocked sources and stale recovery writes cannot consume attempts",async()=>{const {db,sqlite}=database();try{const a=new RecoveryStore(db);await a.save("edge",null,{...recoveryState,sources:[{...recoveryState.sources[0],blockedUntil:100}]});assert.equal(await a.reserveAttempt("edge","read",99,3),null);assert.equal((await a.reserveAttempt("edge","read",100,3))?.work.attempts,1);assert.equal(await a.save("edge",0,recoveryState),false);}finally{sqlite.close();}});

const dispatchPolicy={baseMs:100,maxDelayMs:1000,maxAttempts:3,circuitThreshold:2,cooldownMs:5000};
test("dispatcher counts a successful attempt once and reuses committed result",async()=>{const {db,sqlite}=database();try{const store=new RecoveryStore(db);await store.save("edge",null,recoveryState);let calls=0;const adapter={async read(){calls++;return {ok:true as const,resultJson:'{"data":1}'};}};const r=await dispatchRead(db,"edge","read","a",adapter,()=>10,100,dispatchPolicy);assert.equal(r.status,"completed");assert.equal((await store.load("edge"))?.state.work[0].attempts,1);assert.equal((await dispatchRead(db,"edge","read","b",adapter,()=>11,100,dispatchPolicy)).status,"already_completed");assert.equal(calls,1);}finally{sqlite.close();}});
test("dispatcher persists failed attempt and compatible failover",async()=>{const {db,sqlite}=database();try{const store=new RecoveryStore(db);await store.save("edge",null,{...recoveryState,sources:[...recoveryState.sources,{id:"b",capability:"sold",failures:0,blockedUntil:0,disabled:false}]});const r=await dispatchRead(db,"edge","read","a",{async read(){return {ok:false as const,failure:"transient" as const};}},()=>10,100,dispatchPolicy);assert.equal(r.status,"retry_scheduled");assert.equal((await store.load("edge"))?.state.work[0].sourceId,"b");const s=await dispatchRead(db,"edge","read","b",{async read(){return {ok:true as const,resultJson:"{}"};}},()=>11,100,dispatchPolicy);assert.equal(s.status,"completed");assert.equal((await store.load("edge"))?.state.work[0].attempts,2);}finally{sqlite.close();}});
test("transport interruption consumes attempt and protects active lease",async()=>{const {db,sqlite}=database();try{const store=new RecoveryStore(db);await store.save("edge",null,recoveryState);const broken={async read(){throw new Error("transport");}};await assert.rejects(dispatchRead(db,"edge","read","a",broken,()=>10,100,dispatchPolicy));assert.equal((await store.load("edge"))?.state.work[0].attempts,1);assert.equal((await dispatchRead(db,"edge","read","b",broken,()=>11,100,dispatchPolicy)).status,"busy");}finally{sqlite.close();}});
test("late read cannot publish result after lease expiry",async()=>{const {db,sqlite}=database();try{await new RecoveryStore(db).save("edge",null,recoveryState);let now=10;const r=await dispatchRead(db,"edge","read","a",{async read(){now=110;return {ok:true as const,resultJson:"{}"};}},()=>now,100,dispatchPolicy);assert.equal(r.status,"lease_lost");assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM ecosystem_job_result").get()?.n,0);}finally{sqlite.close();}});

test("distinct jobs sharing recovery state are serialized without losing attempts",async()=>{const {db,sqlite}=database();try{const store=new RecoveryStore(db);await store.save("edge",null,{...recoveryState,work:[...recoveryState.work,{...recoveryState.work[0],id:"second"}]});let entered!:()=>void;let resume!:()=>void;const started=new Promise<void>(r=>{entered=r;});const paused=new Promise<void>(r=>{resume=r;});const first=dispatchRead(db,"edge","read","a",{async read(){entered();await paused;return {ok:true as const,resultJson:"{}"};}},()=>10,100,dispatchPolicy);await started;try{const second=await dispatchRead(db,"edge","second","b",{async read(){throw new Error("must not call");}},()=>11,100,dispatchPolicy);assert.equal(second.status,"busy");}finally{resume();}assert.equal((await first).status,"completed");assert.equal((await dispatchRead(db,"edge","second","c",{async read(){return {ok:true as const,resultJson:"{}"};}},()=>12,100,dispatchPolicy)).status,"completed");assert.deepEqual((await store.load("edge"))?.state.work.map(w=>w.attempts),[1,1]);}finally{sqlite.close();}});
test("expired shared lock can be reclaimed after a crash",async()=>{const {db,sqlite}=database();try{await new RecoveryStore(db).save("edge",null,recoveryState);sqlite.prepare("INSERT INTO ecosystem_dispatch_lock(scope,token,expires_at) VALUES(?,?,?)").run("edge","old",20);const adapter={async read(){return {ok:true as const,resultJson:"{}"};}};assert.equal((await dispatchRead(db,"edge","read","a",adapter,()=>19,100,dispatchPolicy)).status,"busy");assert.equal((await dispatchRead(db,"edge","read","b",adapter,()=>20,100,dispatchPolicy)).status,"completed");assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM ecosystem_dispatch_lock").get()?.n,0);}finally{sqlite.close();}});
test("dispatch lock is released after transport exception",async()=>{const {db,sqlite}=database();try{await new RecoveryStore(db).save("edge",null,recoveryState);await assert.rejects(dispatchRead(db,"edge","read","a",{async read(){throw new Error("transport");}},()=>10,100,dispatchPolicy));assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM ecosystem_dispatch_lock").get()?.n,0);}finally{sqlite.close();}});

test("superseded dispatcher cannot modify recovery state or release new lock",async()=>{const {db,sqlite}=database();try{const store=new RecoveryStore(db);await store.save("edge",null,{...recoveryState,work:[...recoveryState.work,{...recoveryState.work[0],id:"second"}]});let now=10;let entered!:()=>void,resume!:()=>void;const started=new Promise<void>(r=>{entered=r;});const paused=new Promise<void>(r=>{resume=r;});const old=dispatchRead(db,"edge","read","old",{async read(){entered();await paused;return {ok:false as const,failure:"permanent" as const};}},()=>now,100,dispatchPolicy);await started;now=110;let enteredNew!:()=>void,resumeNew!:()=>void;const startedNew=new Promise<void>(r=>{enteredNew=r;});const pausedNew=new Promise<void>(r=>{resumeNew=r;});const fresh=dispatchRead(db,"edge","second","fresh",{async read(){enteredNew();await pausedNew;return {ok:true as const,resultJson:"{}"};}},()=>now,100,dispatchPolicy);await startedNew;resume();try{assert.equal((await old).status,"lease_lost");assert.equal(sqlite.prepare("SELECT token FROM ecosystem_dispatch_lock WHERE scope='edge'").get()?.token,"fresh");assert.equal((await store.load("edge"))?.state.sources[0].disabled,false);}finally{resumeNew();}assert.equal((await fresh).status,"completed");assert.deepEqual((await store.load("edge"))?.state.work.map(w=>w.attempts),[1,1]);}finally{sqlite.close();}});

const externalRequest={scope:"edge",id:"analysis-v1",fingerprint:"model+input+policy-v1",token:"a"};
test("external result is reused without a second call",async()=>{const {db,sqlite}=database();try{let calls=0;const invoke=async()=>{calls++;return '{"answer":1}';};assert.equal((await executeExternal(db,externalRequest,()=>10,invoke)).status,"completed");const cached=await executeExternal(db,{...externalRequest,token:"b"},()=>11,invoke);assert.equal(cached.status,"cached");assert.equal(calls,1);}finally{sqlite.close();}});
test("ambiguous external outcome is never automatically replayed",async()=>{const {db,sqlite}=database();try{await assert.rejects(executeExternal(db,externalRequest,()=>10,async()=>{throw new Error("response lost");}));const r=await executeExternal(db,{...externalRequest,token:"b"},()=>100,async()=>{throw new Error("must not call");});assert.equal(r.status,"unresolved");}finally{sqlite.close();}});
test("concurrent external requests invoke provider at most once",async()=>{const {db,sqlite}=database();try{let calls=0;const invoke=async()=>{calls++;return "{}";};const results=await Promise.all([executeExternal(db,externalRequest,()=>10,invoke),executeExternal(db,{...externalRequest,token:"b"},()=>10,invoke)]);assert.equal(calls,1);assert.equal(results.filter(r=>r.status==="completed").length,1);}finally{sqlite.close();}});
test("operation ID cannot be reused with different input fingerprint",async()=>{const {db,sqlite}=database();try{await executeExternal(db,externalRequest,()=>10,async()=>"{}");await assert.rejects(executeExternal(db,{...externalRequest,fingerprint:"different"},()=>11,async()=>{throw new Error("must not call");}),/identity conflict/);}finally{sqlite.close();}});
test("completed external result cannot be changed or deleted",async()=>{const {db,sqlite}=database();try{await executeExternal(db,externalRequest,()=>10,async()=>"{}");assert.throws(()=>sqlite.exec("UPDATE ecosystem_external_operation SET result_json='null'"));assert.throws(()=>sqlite.exec("DELETE FROM ecosystem_external_operation"));}finally{sqlite.close();}});

test("history cursor resumes across instances and reserves retries before reads",async()=>{const {db,sqlite}=database();try{
 const {advanceHistory,HistoryProgress}=await import("./history-progress");
 const head="a".repeat(40),archive="b".repeat(40);let now=1000,calls=0;
 const fetcher:typeof fetch=async()=>{calls++;return calls===1?new Response(JSON.stringify([{sha:archive}])):new Response("",{status:503});};
 const memory=new D1Memory(db);
 assert.equal((await advanceHistory(db,memory,head,()=>now,fetcher)).status,"advanced");
 assert.deepEqual((await new HistoryProgress(db).load(head))?.state.pending,[archive]);
 assert.equal((await advanceHistory(db,memory,head,()=>now,fetcher)).status,"retry");
 assert.equal((await advanceHistory(db,memory,head,()=>now,fetcher)).status,"deferred");
 now+=300000;assert.equal((await advanceHistory(db,memory,head,()=>now,fetcher)).status,"retry");
 now+=300000;assert.equal((await advanceHistory(db,memory,head,()=>now,fetcher)).status,"blocked");
 assert.equal((await advanceHistory(db,memory,head,()=>now+300000,fetcher)).status,"blocked");assert.equal(calls,4);
}finally{sqlite.close();}});
test("concurrent history ticks reserve only one page read",async()=>{const {db,sqlite}=database();try{
 const {advanceHistory}=await import("./history-progress");let calls=0;const fetcher:typeof fetch=async()=>{calls++;return new Response("[]");};
 const args=[db,new D1Memory(db),"a".repeat(40),()=>1000,fetcher] as const;
 await Promise.all([advanceHistory(...args),advanceHistory(...args)]);assert.equal(calls,1);
 assert.equal((await advanceHistory(...args)).status,"done");
}finally{sqlite.close();}});

async function reflexFixture(db:Database){
 const m=new D1Memory(db),subject="pokemon_card_base1-4";
 for(const [id,at,price] of [["old",100,1000],["new",200,1250]] as const){
 await remember(m,{id,subject,kind:"observation",recordedAt:at+10,occurredAt:at,sourceUrl:"https://api.tcgdex.net/v2/fr/cards/base1-4",evidenceIds:[],statement:JSON.stringify({schema:"edge.ecosystem.commercial.v1",priceKind:"indicative",currency:"EUR",marketLanguage:"UNKNOWN",marketLanguageVerified:false,source:"TCGdex",snapshotId:id,priceMinor:price,sourceUpdatedAt:new Date(at).toISOString()})},at+10);
 }
 return {m,subject};
}
test("commercial reflex persists both proofs and schedules verification only",async()=>{const {db,sqlite}=database();try{
 const {commercialReflexCycle}=await import("./commercial-reflex");
 const {m,subject}=await reflexFixture(db);
 const initial={...state,outstanding:[]};
 const r=await commercialReflexCycle(db,"reflex",initial,[subject],300,cyclePolicy);
 assert.ok(r.committed);
 if(!r.committed)throw Error("checkpoint conflict");
 assert.equal(r.result.leads.length,0);
 assert.deepEqual(r.result.state.outstanding.map(j=>j.kind),["verify"]);
 const signalId=JSON.parse(r.result.state.outstanding[0].id)[0];
 const event=await m.get(signalId);
 assert.deepEqual([...event!.evidenceIds].sort(),["new","old"]);
 assert.equal(JSON.parse(event!.statement).independentlyVerified,false);
 const replay=await commercialReflexCycle(db,"reflex",initial,[subject],301,cyclePolicy);
 assert.ok(replay.committed);
 if(replay.committed)assert.equal(replay.result.state.outstanding.length,1);
}finally{sqlite.close();}});
test("expired commercial reflex cannot renew its own lifetime",async()=>{const {db,sqlite}=database();try{
 const {commercialReflexes}=await import("./commercial-reflex");
 const {m,subject}=await reflexFixture(db);
 const first=await commercialReflexes(m,[subject],300,100);
 assert.equal(first.length,1);
 assert.deepEqual(await commercialReflexes(m,[subject],400,100),[]);
 assert.equal((await m.get(first[0].id))?.recordedAt,300);
}finally{sqlite.close();}});

test("persisted reflex is delivered after restart without recomputing its subject",async()=>{const {db,sqlite}=database();try{
 const {commercialReflexes,commercialReflexCycle,pendingCommercialSignals}=await import("./commercial-reflex");
 const {m,subject}=await reflexFixture(db);
 const first=await commercialReflexes(m,[subject],300,1000);
 assert.equal(first.length,1);
 assert.equal((await pendingCommercialSignals(db,"recover",301,1000)).length,1);
 const initial={...state,outstanding:[]};
 const result=await commercialReflexCycle(db,"recover",initial,[],301,cyclePolicy);
 assert.ok(result.committed);
 if(result.committed)assert.equal(result.result.state.outstanding.length,1);
 assert.equal((await pendingCommercialSignals(db,"recover",302,1000)).length,0);
 assert.equal((await pendingCommercialSignals(db,"other",302,1000)).length,1);
 // Simulate interruption after checkpoint but before receipt.
 sqlite.exec("DELETE FROM ecosystem_commercial_delivery WHERE scope='recover'");
 const replay=await commercialReflexCycle(db,"recover",initial,[],302,cyclePolicy);
 assert.ok(replay.committed);
 if(replay.committed){assert.equal(replay.result.processed.length,0);assert.equal(replay.result.state.outstanding.length,1);}
 assert.equal((await pendingCommercialSignals(db,"recover",303,1000)).length,0);
}finally{sqlite.close();}});

test("commercial investigator executes admitted verification and records missing coverage without inventing demand",async()=>{const {db,sqlite}=database();try{
 const {commercialReflexCycle}=await import("./commercial-reflex");
 const {runCommercialInvestigation}=await import("./commercial-investigation");
 const {createHash}=await import("node:crypto");
 const {subject}=await reflexFixture(db);
 const initial={...state,outstanding:[]};
 const result=await commercialReflexCycle(db,"investigation",initial,[subject],300,cyclePolicy);
 assert.ok(result.committed);
 const at=new Date(250).toISOString();
 const report=JSON.stringify({schema:"edge.commercial.snapshot.v1",status:"PARTIAL",observed_at:at,observations:[]});
 const pointer=JSON.stringify({schema:"edge.public.live_capture.v1",snapshot_id:"1-1",status:"PARTIAL",observed_at:at,files:{"report.json":{path:"snapshots/1-1/report.json",sha256:createHash("sha256").update(report).digest("hex")}}});
 let calls=0;const fetcher:typeof fetch=async(input)=>{calls++;return new Response(String(input).endsWith("latest.json")?pointer:report);};
 const investigated=await runCommercialInvestigation(db,"investigation",()=>301,fetcher);
 assert.equal(investigated.status,"completed");
 if(investigated.status==="completed"){assert.equal(investigated.finding.status,"missing_coverage");assert.equal(investigated.finding.observedPriceMinor,null);assert.equal(investigated.finding.independentlyVerified,false);assert.equal(investigated.finding.demandEstablished,false);}
 assert.equal((await runCommercialInvestigation(db,"investigation",()=>302,fetcher)).status,"idle");assert.equal(calls,2);
 const next=await commercialReflexCycle(db,"investigation",initial,[],303,cyclePolicy);
 assert.ok(next.committed);if(next.committed)assert.equal(next.result.state.outstanding.length,0);
}finally{sqlite.close();}});

test("commercial investigation persists retries across restarts and stops after three failed reads",async()=>{const {db,sqlite}=database();try{
 const {commercialReflexCycle}=await import("./commercial-reflex");
 const {runCommercialInvestigation}=await import("./commercial-investigation");
 const {subject}=await reflexFixture(db);
 const initial={...state,outstanding:[]};
 const result=await commercialReflexCycle(db,"retry-investigation",initial,[subject],300,cyclePolicy);
 assert.ok(result.committed);
 let now=301,calls=0;
 const fetcher:typeof fetch=async()=>{calls++;throw Error("offline");};
 const tick=()=>runCommercialInvestigation(db,"retry-investigation",()=>now,fetcher);
 assert.equal((await tick()).status,"retry_scheduled");
 assert.equal((await tick()).status,"idle");
 now+=299999;assert.equal((await tick()).status,"idle");
 now++;assert.equal((await tick()).status,"retry_scheduled");
 now+=300000;assert.equal((await tick()).status,"exhausted");
 assert.equal((await tick()).status,"idle");
 assert.equal(calls,3);
 const row=sqlite.prepare("SELECT attempts FROM ecosystem_investigation_attempt WHERE scope=?").get("retry-investigation");
 assert.equal(row?.attempts,3);
 const saved=sqlite.prepare("SELECT result_json FROM ecosystem_job_result WHERE scope=?").get("retry-investigation");
 const finding=JSON.parse(String(saved?.result_json));
 assert.equal(finding.status,"attempts_exhausted");
 assert.equal(finding.observedPriceMinor,null);
 assert.equal(finding.independentlyVerified,false);
 assert.equal(finding.demandEstablished,false);
 const next=await commercialReflexCycle(db,"retry-investigation",initial,[],now+1,cyclePolicy);
 assert.ok(next.committed);if(next.committed)assert.equal(next.result.state.outstanding.length,0);
 }finally{sqlite.close();}});

test("direct TCGdex fallback checks identity and records same-source evidence only",async()=>{const {db,sqlite}=database();try{
 const {investigateDirect}=await import("./commercial-investigation");
 const {commercialReflexes}=await import("./commercial-reflex");
 const m=new D1Memory(db),subject="pokemon_card_base1-4";
 for(const [id,at,price] of [["direct-old",100,1000],["direct-new",200,1250]] as const){
 await remember(m,{id,subject,kind:"observation",recordedAt:at+10,occurredAt:at,sourceUrl:"https://api.tcgdex.net/v2/fr/cards/base1-4",evidenceIds:[],statement:JSON.stringify({schema:"edge.ecosystem.commercial.v1",priceKind:"indicative",currency:"EUR",marketLanguage:"UNKNOWN",marketLanguageVerified:false,source:"Cardmarket indication via TCGdex",snapshotId:id,priceMinor:price,sourceUpdatedAt:new Date(at).toISOString()})},at+10);
 }
 const signals=await commercialReflexes(m,[subject],300,1000);
 assert.equal(signals.length,1);
 const event=(await m.get(signals[0].id))!;
 let calls=0;
 const fetcher:typeof fetch=async(input)=>{calls++;assert.equal(String(input),"https://api.tcgdex.net/v2/fr/cards/base1-4");return new Response(JSON.stringify({id:"base1-4",pricing:{cardmarket:{unit:"EUR",low:13.01,updated:new Date(250).toISOString()}}}));};
 const result=await investigateDirect(m,event,301,fetcher);
 assert.equal(result.status,"same_source_changed");assert.equal(result.observedPriceMinor,1301);assert.equal(result.readPath,"direct_tcgdex");assert.equal(result.independentlyVerified,false);assert.equal(result.demandEstablished,false);assert.equal(result.snapshotId,null);
 assert.ok(await m.get(result.evidenceIds[1]));
 assert.deepEqual(await investigateDirect(m,event,302,fetcher),result);
 assert.equal(calls,2);
 await assert.rejects(investigateDirect(m,event,303,async()=>new Response(JSON.stringify({id:"wrong",pricing:{cardmarket:{unit:"EUR",low:13,updated:new Date(250).toISOString()}}}))),/invalid direct observation/);
 }finally{sqlite.close();}});

test("publisher failure routes the next admitted attempt to direct TCGdex",async()=>{const {db,sqlite}=database();try{
 const {commercialReflexCycle}=await import("./commercial-reflex");
 const {runCommercialInvestigation}=await import("./commercial-investigation");
 const m=new D1Memory(db),subject="pokemon_card_base1-4";
 for(const [id,at,price] of [["fallback-old",100,1000],["fallback-new",200,1250]] as const){
 await remember(m,{id,subject,kind:"observation",recordedAt:at+10,occurredAt:at,sourceUrl:"https://api.tcgdex.net/v2/fr/cards/base1-4",evidenceIds:[],statement:JSON.stringify({schema:"edge.ecosystem.commercial.v1",priceKind:"indicative",currency:"EUR",marketLanguage:"UNKNOWN",marketLanguageVerified:false,source:"Cardmarket indication via TCGdex",snapshotId:id,priceMinor:price,sourceUpdatedAt:new Date(at).toISOString()})},at+10);
 }
 const admitted=await commercialReflexCycle(db,"fallback-route",{...state,outstanding:[]},[subject],300,cyclePolicy);
 assert.ok(admitted.committed);
 let now=301;const urls:string[]=[];
 const fetcher:typeof fetch=async(input)=>{const u=String(input);urls.push(u);if(u.includes("raw.githubusercontent.com"))return new Response("",{status:503});return new Response(JSON.stringify({id:"base1-4",pricing:{cardmarket:{unit:"EUR",low:13,updated:new Date(250).toISOString()}}}));};
 const tick=()=>runCommercialInvestigation(db,"fallback-route",()=>now,fetcher);
 assert.equal((await tick()).status,"retry_scheduled");
 now+=300000;const result=await tick();assert.equal(result.status,"completed");
 if(result.status==="completed"){assert.equal(result.finding.readPath,"direct_tcgdex");assert.equal(result.finding.independentlyVerified,false);}
 assert.equal(urls.length,2);assert.equal(urls[1],"https://api.tcgdex.net/v2/fr/cards/base1-4");
 assert.equal((await tick()).status,"idle");
 }finally{sqlite.close();}});

test("GCC cursor persists across ticks and refreshes only after completed cycle",async()=>{const {db,sqlite}=database();try{
 const {advanceGcc,GccProgress}=await import("./gcc-progress");const m=new D1Memory(db);
 let now=1000;const urls:string[]=[];
 const fetcher:typeof fetch=async(input)=>{const u=new URL(String(input));urls.push(String(u));const second=u.searchParams.has("cursor");return new Response(JSON.stringify({results:[],info:{currentPage:second?2:1,nextCursor:second?null:"abcdefghijk"}}),{headers:{"Content-Type":"application/json"}});};
 const tick=()=>advanceGcc(db,m,"fixed",()=>now,fetcher);
 assert.equal((await tick()).status,"ready");
 assert.equal((await new GccProgress(db).load("fixed"))?.state.cursor,"abcdefghijk");
 assert.equal((await tick()).status,"complete");
 assert.equal((await tick()).status,"deferred");assert.equal(urls.length,2);
 now+=3600000;assert.equal((await tick()).state.cycle,2);assert.equal(urls.length,3);
 }finally{sqlite.close();}});
test("GCC concurrent ticks reserve once and persistent failures block after three attempts",async()=>{const {db,sqlite}=database();try{
 const {advanceGcc,GccProgress}=await import("./gcc-progress");const m=new D1Memory(db);
 let now=1000,calls=0;
 const fetcher:typeof fetch=async()=>{calls++;return new Response("",{status:503});};
 const tick=()=>advanceGcc(db,m,"auction",()=>now,fetcher);
 await Promise.all([tick(),tick()]);assert.equal(calls,1);
 assert.equal((await tick()).status,"deferred");
 now+=300000;assert.equal((await tick()).status,"retry");
 now+=300000;assert.equal((await tick()).status,"blocked");
 now+=3600000;assert.equal((await tick()).status,"blocked");assert.equal(calls,3);
 assert.equal((await new GccProgress(db).load("auction"))?.state.page,1);
 }finally{sqlite.close();}});

test("GCC cycle reports unstarted coverage as unknown and isolates failed lanes",async()=>{const {db,sqlite}=database();try{
 const {runGccTick,gccCoverage}=await import("./gcc-cycle");
 const initial=await gccCoverage(db,1000);
 assert.ok(initial.coverage.every(c=>c.status==="not_started"&&c.observations===null));
 const requests:string[]=[];
 const fetcher:typeof fetch=async(input)=>{const u=new URL(String(input));const lane=u.searchParams.get("sellingTypeGroup")??"closed";requests.push(lane);if(lane==="AUCTION")return new Response("",{status:503});return new Response(JSON.stringify({results:[],info:{currentPage:1,nextCursor:null}}),{headers:{"Content-Type":"application/json"}});};
 const result=await runGccTick(db,()=>1000,fetcher);
 assert.deepEqual(requests,["FIXED_PRICE","AUCTION","closed"]);
 assert.deepEqual(result.outcomes.map(o=>o.status),["complete","retry","complete"]);
 assert.equal(result.coverage.coverage[0].observations,0);
 assert.equal(result.coverage.marketCensusEstablished,false);
 assert.equal(result.coverage.paidSalesVerified,false);
 await runGccTick(db,()=>1001,fetcher);assert.equal(requests.length,3);
 }finally{sqlite.close();}});
