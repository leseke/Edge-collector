const {createRequire}=require("node:module");
const {readFileSync}=require("node:fs");
const {resolve}=require("node:path");
const assert=require("node:assert/strict");
const {randomUUID}=require("node:crypto");
console.log("[D1] Loading Miniflare");
const {Miniflare}=createRequire(resolve(process.env.EDGE_VALIDATION_PREFIX,"package.json"))("miniflare");
console.log("[D1] Loading compiled ecosystem modules");
const compiled=process.env.EDGE_COMPILED;
const {D1Memory,D1Checkpoints}=require(resolve(compiled,"d1-store.js"));
const {JobLeases}=require(resolve(compiled,"job-lease.js"));
const {executeExternal}=require(resolve(compiled,"external-operation.js"));
const {RecoveryStore}=require(resolve(compiled,"recovery-store.js"));
const {dispatchRead}=require(resolve(compiled,"persistent-dispatcher.js"));
(async()=>{
 console.log("[D1] Starting isolated runtime");
 const mf=new Miniflare({modules:true,script:"export default {fetch(){return new Response('test')}}",compatibilityDate:"2026-02-05",d1Databases:{DB:randomUUID()}});
 try{
  console.log("[D1] Acquiring binding");
  const db=await mf.getD1Database("DB");
  assert.equal((await db.prepare("SELECT 1 AS ok").first()).ok,1);
  console.log("[D1] Binding responds to SELECT 1");
  for(const name of ["memory","checkpoint","job-lease","job-result","recovery-state","dispatch-lock","external-operation","history-progress","commercial-delivery"]){
   // D1 exec accepts one statement per line; keep complete trigger bodies on one line.
   const sql=readFileSync("ecosystem/"+name+".sql","utf8").replace(/^--.*$/gm,"");
   const statements=sql.match(/CREATE TRIGGER[\s\S]*?END;|CREATE (?:TABLE|INDEX)[\s\S]*?;/gi)||[];
   assert.ok(statements.length,name);
   for(const [i,statement] of statements.entries()){
    console.log(`[D1] Migration ${name} statement ${i+1}/${statements.length}`);
    const result=await db.prepare(statement).run();
    assert.equal(result.success,true,`migration ${name} statement ${i+1}`);
   }
  }
  console.log("[D1] Memory and transaction rollback");
  const memory=new D1Memory(db);
  const observation={id:"o",subject:"p",kind:"observation",recordedAt:10,occurredAt:9,statement:"test fixture",sourceUrl:"https://example.com",evidenceIds:[]};
  assert.equal(await memory.append(observation),"inserted");
  assert.equal(await memory.append(observation),"duplicate");
  await assert.rejects(memory.append({...observation,id:"bad",kind:"hypothesis",evidenceIds:["missing"]}));
  assert.equal(await memory.get("bad"),null);
  console.log("[D1] Versioned checkpoints");
  const checkpoints=new D1Checkpoints(db);
  const state={nervous:{resources:{capacity:100,available:80,reserve:20,refillPerMs:1,updatedAt:10,pending:[]},seen:{},inbox:[]},outstanding:[]};
  assert.equal(await checkpoints.save("test",null,state,10),true);
  assert.equal(await checkpoints.save("test",null,state,10),false);
  assert.deepEqual((await checkpoints.load("test")).state,state);
  console.log("[D1] Job leases and result ledger");
  const leases=new JobLeases(db);
  assert.equal((await Promise.all([leases.claim("test","j","a",10,20),leases.claim("test","j","b",10,20)])).filter(Boolean).length,1);
  assert.equal(await leases.claim("test","j","c",30,20),true);
  assert.equal(await leases.completeWithResult("test","j","a",31,"{}"),false);
  assert.equal(await leases.completeWithResult("test","j","c",31,"{}"),true);
  console.log("[D1] External deduplication");
  const q={scope:"test",id:"external",fingerprint:"fixture",token:"a"};
  let calls=0;const invoke=async()=>{calls++;return "{}";};
  assert.equal((await executeExternal(db,q,()=>10,invoke)).status,"completed");
  assert.equal((await executeExternal(db,{...q,token:"b"},()=>11,invoke)).status,"cached");
  assert.equal(calls,1);
  console.log("[D1] Persistent dispatch");
  const store=new RecoveryStore(db);
  await store.save("test",null,{work:[{id:"read",sourceId:"a",capability:"sold",attempts:0,dueAt:0,status:"pending"}],sources:[{id:"a",capability:"sold",failures:0,blockedUntil:0,disabled:false}]});
  const policy={baseMs:100,maxDelayMs:1000,maxAttempts:3,circuitThreshold:2,cooldownMs:5000};
  assert.equal((await dispatchRead(db,"test","read","read-token",{async read(){return {ok:true,resultJson:"{}"};}},()=>10,100,policy)).status,"completed");
  assert.equal((await store.load("test")).state.work[0].attempts,1);
  console.log("[D1] Import current published commercial capture");
  const {pullCommercial}=require(resolve(compiled,"commercial-ingestion.js"));
  const imported=await pullCommercial(memory,Date.now());
  assert.ok(imported.inserted>0,"published capture contains no usable TCG observations");
  const replay=await pullCommercial(memory,Date.now());
  if(replay.snapshotId===imported.snapshotId){assert.equal(replay.inserted,0);assert.equal(replay.duplicate,imported.inserted);}
  console.log("[D1] Published capture summary",JSON.stringify(imported));
  const {commercialVariations}=require(resolve(compiled,"commercial-variation.js"));
  const {pullCommercialHistory}=require(resolve(compiled,"commercial-ingestion.js"));
  // Known immutable publisher commits, verified during development; deterministic CI without API quota dependency.
  const historical=await pullCommercialHistory(memory,Date.now(),["c012b45873589b964abd3de830e1a1f35b6d70bc","80906ee2b7a164c04463ed2b1cb7138c72a6baa2","1c59a0ae7a465d2f0013b3825e53285fb1b517fd"]);
  assert.equal(historical.failures.length,0,JSON.stringify(historical.failures));
  assert.equal(historical.results.length,3);
  const subjects=[...new Set([...imported.subjects,...historical.subjects])];
  const variations=[];
  for(const subject of subjects) variations.push(...await commercialVariations(memory,subject,Date.now()));
  console.log("[D1] Historical capture summary",JSON.stringify(historical.results));
  console.log("[D1] Historical variation summary",JSON.stringify({subjects:subjects.length,variations:variations.length,coverage:"three pinned historical captures plus latest; indicative changes only"}));
  for(const v of variations){assert.equal(v.executionAllowed,false);assert.ok(await memory.get(v.previousEvidenceId));assert.ok(await memory.get(v.currentEvidenceId));}
  const {advanceHistory,HistoryProgress}=require(resolve(compiled,"history-progress.js"));
  const head="1c59a0ae7a465d2f0013b3825e53285fb1b517fd";
  const archive="c012b45873589b964abd3de830e1a1f35b6d70bc";
  // Deterministic index fixture; archive contents are real and hash-checked.
  const historyFetch=async(input,init)=>String(input).startsWith("https://api.github.com/")?new Response(JSON.stringify(new URL(String(input)).searchParams.get("page")==="1"?[{sha:archive}]:[])):fetch(input,init);
  assert.equal((await advanceHistory(db,memory,head,Date.now,historyFetch)).status,"advanced");
  assert.deepEqual((await new HistoryProgress(db).load(head)).state.pending,[archive]);
  assert.equal((await advanceHistory(db,memory,head,Date.now,historyFetch)).status,"advanced");
  assert.equal((await new HistoryProgress(db).load(head)).state.completed,1);
  assert.equal((await advanceHistory(db,memory,head,Date.now,historyFetch)).status,"done");
  console.log("[D1] Persistent historical cursor validated");
  const {commercialReflexCycle}=require(resolve(compiled,"commercial-reflex.js"));
  const reflexNow=Date.now();
  const reflexInitial={nervous:{resources:{capacity:100,available:80,reserve:20,refillPerMs:1,updatedAt:reflexNow,pending:[]},seen:{},inbox:[]},outstanding:[]};
  const reflexPolicy={costs:{collect:10,verify:10,archive:5,analyze:20},ttlMs:86400000,marketWindowMs:86400000,adaptation:{windowMs:1000,minSamples:5,minIntervalMs:10,maxIntervalMs:1000}};
  const reflex=await commercialReflexCycle(db,"commercial-reflex",reflexInitial,subjects,reflexNow,reflexPolicy);
  assert.equal(reflex.committed,true);
  assert.equal(reflex.result.leads.length,0);
  assert.ok(reflex.result.state.outstanding.every(j=>j.kind==="verify"));
  const reflexReplay=await commercialReflexCycle(db,"commercial-reflex",reflexInitial,subjects,reflexNow,reflexPolicy);
  assert.equal(reflexReplay.committed,true);
  assert.equal(reflexReplay.result.processed.length,0);
  console.log("[D1] Commercial reflex summary",JSON.stringify({processed:reflex.result.processed.length,verificationJobs:reflex.result.state.outstanding.length,deferred:reflex.result.state.nervous.resources.pending.length}));
  const {pendingCommercialSignals}=require(resolve(compiled,"commercial-reflex.js"));
  const pendingReflex=await pendingCommercialSignals(db,"commercial-reflex",reflexNow,reflexPolicy.ttlMs);
  assert.ok(pendingReflex.every(s=>!Object.hasOwn(reflexReplay.result.state.nervous.seen,s.id)));
  console.log("[D1] Commercial delivery receipts checked");
  const {runCommercialInvestigation}=require(resolve(compiled,"commercial-investigation.js"));
  const investigation=await runCommercialInvestigation(db,"commercial-reflex",Date.now);
  assert.equal(investigation.status,reflexReplay.result.state.outstanding.length?"completed":"idle");
  if(investigation.status==="completed"){assert.equal(investigation.finding.independentlyVerified,false);assert.equal(investigation.finding.demandEstablished,false);}
  console.log("[D1] Commercial investigation summary",JSON.stringify(investigation));
  const {advanceGcc,GccProgress}=require(resolve(compiled,"gcc-progress.js"));
  const gccNow=Date.now();
  const gccFetch=async(input)=>{const second=new URL(String(input)).searchParams.has("cursor");return new Response(JSON.stringify({results:[],info:{currentPage:second?2:1,nextCursor:second?null:"abcdefghijk"}}),{headers:{"Content-Type":"application/json"}});};
  assert.equal((await advanceGcc(db,memory,"fixed",()=>gccNow,gccFetch)).status,"ready");
  assert.equal((await new GccProgress(db).load("fixed")).state.cursor,"abcdefghijk");
  assert.equal((await advanceGcc(db,memory,"fixed",()=>gccNow,gccFetch)).status,"complete");
  assert.equal((await advanceGcc(db,memory,"fixed",()=>gccNow,gccFetch)).status,"deferred");
  console.log("[D1] GCC persistent pagination validated with fixture");
  const {runGccTick,gccCoverage}=require(resolve(compiled,"gcc-cycle.js"));
  const beforeGcc=await gccCoverage(db,gccNow);
  assert.equal(beforeGcc.coverage.find(x=>x.lane==="auction").observations,null);
  const cycleGcc=await runGccTick(db,()=>gccNow,async()=>new Response(JSON.stringify({results:[],info:{currentPage:1,nextCursor:null}}),{headers:{"Content-Type":"application/json"}}));
  assert.deepEqual(cycleGcc.outcomes.map(x=>x.status),["deferred","complete","complete"]);
  assert.equal(cycleGcc.coverage.marketCensusEstablished,false);
  console.log("[D1] GCC cycle coverage",JSON.stringify(cycleGcc.coverage));
  console.log("D1 local runtime integration passed");
 }catch(error){console.error("[D1] Integration failure:",error);if(error?.cause)console.error("[D1] Underlying cause:",error.cause);throw error;}finally{await mf.dispose();}
})().catch(e=>{console.error(e);process.exitCode=1;});
