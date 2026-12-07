// Dedicated staging only. No production deployment or automatic paid provider calls.
const assert=require("node:assert/strict");
const {resolve}=require("node:path");
const {readFileSync,mkdirSync,writeFileSync,renameSync}=require("node:fs");
const {runGccTick}=require(resolve(process.env.EDGE_COMPILED,"gcc-cycle.js"));
const {CLOUDFLARE_ACCOUNT_ID:account,EDGE_STAGING_D1_ID:database,CLOUDFLARE_API_TOKEN:token}=process.env;
assert.match(account||"",/^[a-f0-9]{32}$/i);assert.match(database||"",/^[a-f0-9-]{36}$/i);assert.ok(token);
const root="https://api.cloudflare.com/client/v4/accounts/"+account+"/d1/database/"+database;
async function api(path,body){
 const res=await fetch(root+path,{method:body?"POST":"GET",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(30000),redirect:"error"});
 const json=await res.json();if(!res.ok||!json.success)throw Error("staging D1 API failed HTTP "+res.status);return json.result;
}
class Statement{
 constructor(sql,params=[]){this.sql=sql;this.params=params;}
 bind(...params){return new Statement(this.sql,params);}
 async run(){const r=await api("/query",{sql:this.sql,params:this.params});assert.equal(r.length,1);assert.equal(r[0].success,true);return r[0];}
 all(){return this.run();}
 async first(){return (await this.run()).results[0]??null;}
}
// GCC entries have no evidence links; refuse any multi-statement batch rather than fake atomicity.
const db={prepare:sql=>new Statement(sql),async batch(statements){assert.equal(statements.length,1,"REST staging supports only single-statement batches here");return [await statements[0].run()];}};
(async()=>{
 const info=await api("");assert.equal(info.name,"edge-ecosystem-staging");assert.equal(info.uuid,database);
 for(const name of ["memory","history-progress"]){
  const sql=readFileSync("ecosystem/"+name+".sql","utf8").replace(/^--.*$/gm,"");
  for(const statement of sql.match(/CREATE TRIGGER[\s\S]*?END;|CREATE (?:TABLE|INDEX)[\s\S]*?;/gi)||[])await db.prepare(statement).run();
 }
 const result=await runGccTick(db);
 mkdirSync("data",{recursive:true});
 writeFileSync("data/gcc-coverage.json.tmp",JSON.stringify(result.coverage,null,2)+"\n");
 renameSync("data/gcc-coverage.json.tmp","data/gcc-coverage.json");
 console.log(JSON.stringify(result,null,2));
 if(result.outcomes.some(o=>["internal_error","blocked","retry","conflict"].includes(o.status)))process.exitCode=1;
})().catch(e=>{console.error(e.message);process.exitCode=1;});
