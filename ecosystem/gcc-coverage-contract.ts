const lanes=["fixed","auction","closed"] as const;
const statuses=["not_started","ready","reserved","retry","blocked","complete"] as const;
type Lane=typeof lanes[number];
type Status=typeof statuses[number];
export type GccCoverageRow={lane:Lane;status:Status;cycle:number|null;pages:number|null;observations:number|null;excluded:number|null;nextEligibleAt:number|null};
export type GccCoverageReport={schema:"edge.gcc.coverage.v1";generatedAt:number;scope:"Pokemon";coverage:GccCoverageRow[];marketCensusEstablished:false;paidSalesVerified:false};
const count=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
export function parseGccCoverage(value:unknown,now:number):GccCoverageReport|null{
 if(!count(now)||!record(value)||value.schema!=="edge.gcc.coverage.v1"||value.scope!=="Pokemon"||value.marketCensusEstablished!==false||value.paidSalesVerified!==false||!count(value.generatedAt)||value.generatedAt>now||!Array.isArray(value.coverage)||value.coverage.length!==3)return null;
 const rows:GccCoverageRow[]=[];
 for(const lane of lanes){
  const matches=value.coverage.filter(r=>record(r)&&r.lane===lane);
  if(matches.length!==1)return null;
  const r=matches[0] as Record<string,unknown>;
  if(!statuses.includes(r.status as Status))return null;
  const fields=[r.cycle,r.pages,r.observations,r.excluded,r.nextEligibleAt];
  if(r.status==="not_started"?fields.some(v=>v!==null):!fields.every(count)||r.cycle===0)return null;
  rows.push({lane,status:r.status as Status,cycle:r.cycle as number|null,pages:r.pages as number|null,observations:r.observations as number|null,excluded:r.excluded as number|null,nextEligibleAt:r.nextEligibleAt as number|null});
 }
 return {schema:"edge.gcc.coverage.v1",generatedAt:value.generatedAt,scope:"Pokemon",coverage:rows,marketCensusEstablished:false,paidSalesVerified:false};
}
