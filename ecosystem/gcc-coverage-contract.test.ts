import {test} from "node:test";
import {strict as assert} from "node:assert";
import {parseGccCoverage} from "./gcc-coverage-contract";
const now=1000;
const row={status:"not_started",cycle:null,pages:null,observations:null,excluded:null,nextEligibleAt:null};
const fixture=()=>({schema:"edge.gcc.coverage.v1",generatedAt:now,scope:"Pokemon",marketCensusEstablished:false,paidSalesVerified:false,coverage:["fixed","auction","closed"].map(lane=>({...row,lane}))});
test("coverage preserves unknown lanes and rejects fabricated completeness",()=>{const f=fixture();assert.equal(parseGccCoverage(f,now)?.coverage[0].observations,null);assert.equal(parseGccCoverage({...f,paidSalesVerified:true},now),null);assert.equal(parseGccCoverage({...f,marketCensusEstablished:true},now),null);assert.equal(parseGccCoverage(f,now-1),null);});
test("coverage requires one row per lane and nonnegative integer counts",()=>{const f=fixture();assert.equal(parseGccCoverage({...f,coverage:[f.coverage[0],f.coverage[0],f.coverage[2]]},now),null);const active={...f.coverage[0],status:"ready",cycle:1,pages:0,observations:0,excluded:0,nextEligibleAt:0};assert.equal(parseGccCoverage({...f,coverage:[active,...f.coverage.slice(1)]},now)?.coverage[0].pages,0);assert.equal(parseGccCoverage({...f,coverage:[{...active,pages:-1},...f.coverage.slice(1)]},now),null);});
