import {createHash} from "node:crypto";
import {remember,type MemoryStore} from "./memory";

export type GccLane="fixed"|"auction"|"closed";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const positive=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>0;
const date=(v:unknown)=>typeof v==="string"&&/^\d{4}-\d\d-\d\dT/.test(v)?Date.parse(v):NaN;
export function gccUrl(lane:GccLane,cursor:string|null=null){
 if(!["fixed","auction","closed"].includes(lane)||cursor!==null&&!/^[A-Za-z0-9_-]{10,768}$/.test(cursor))throw Error("invalid GCC page request");
 const u=new URL("https://api.gradedcardcenter.com/on-sale-items");
 u.searchParams.set("categories","Pokemon");u.searchParams.set("limit","24");
 u.searchParams.set("status",lane==="closed"?"SOLD":"ON_SALE");
 if(lane==="closed")u.searchParams.append("status","WAITING_FOR_PAYMENT");
 else u.searchParams.set("sellingTypeGroup",lane==="auction"?"AUCTION":"FIXED_PRICE");
 u.searchParams.set("sortType",lane==="closed"?"SOLD_LAST":lane==="auction"?"ENDING_SOON":"MOST_RECENT");
 if(cursor)u.searchParams.set("cursor",cursor);else u.searchParams.set("includeCounts","true");
 return u;
}
/** Native lot identity is intentionally separate from raw TCGdex card identity. */
export async function collectGccPage(store:MemoryStore,lane:GccLane,now:number,cursor:string|null=null,fetcher:typeof fetch=fetch){
 if(!Number.isSafeInteger(now)||now<0)throw Error("invalid clock");
 const url=gccUrl(lane,cursor);
 const response=await fetcher(url,{redirect:"error",cache:"no-store",headers:{Accept:"application/json","Accept-Language":"fr"},signal:AbortSignal.timeout(8000)});
 if(!response.ok)throw Error("GCC unavailable: "+response.status);
 if(!response.headers.get("content-type")?.includes("application/json"))throw Error("GCC invalid content type");
 const body=await response.text();if(Buffer.byteLength(body)>1500000)throw Error("GCC oversized page");
 const data=JSON.parse(body);
 if(!Array.isArray(data?.results)||data.results.length>24||!positive(data?.info?.currentPage))throw Error("GCC invalid page");
 const next=data.info.nextCursor;
 if(next!=null&&(typeof next!=="string"||!/^[A-Za-z0-9_-]{10,768}$/.test(next)||next===cursor))throw Error("GCC invalid next cursor");
 const hash=createHash("sha256").update(body).digest("hex");
 const summary={lane,page:data.info.currentPage as number,nextCursor:next??null as string|null,inserted:0,duplicate:0,excluded:0,asking:0,auction:0,declaredSold:0,awaitingPayment:0};
 for(const row of data.results){
  const item=row?.item;
  if(typeof row?.id!=="string"||!uuid.test(row.id)||item?.collectible?.category!=="Pokemon"||typeof item.title!=="string"||!item.title.trim()||!positive(row.priceInCents)){summary.excluded++;continue;}
  const ends=date(row.endTime),sold=date(row.soldAt);
  let kind:"asking"|"auction"|"declaredSold"|"awaitingPayment";
  if(lane==="fixed"&&row.status==="ON_SALE"&&row.sellingType==="FIXED_PRICE")kind="asking";
  else if(lane==="auction"&&row.status==="ON_SALE"&&row.sellingType!=="FIXED_PRICE"&&Number.isFinite(ends)&&ends>now)kind="auction";
  else if(lane==="closed"&&["SOLD","WAITING_FOR_PAYMENT"].includes(row.status)&&Number.isFinite(sold)&&sold>=0&&sold<=now)kind=row.status==="SOLD"?"declaredSold":"awaitingPayment";
  else{summary.excluded++;continue;}
  const subject="gcc_lot_"+row.id;
  const statement=JSON.stringify({schema:"edge.ecosystem.gcc.v1",source:"Graded Card Center",lotId:row.id,title:item.title.slice(0,180),subtitle:typeof item.subtitle==="string"?item.subtitle.slice(0,250):null,series:typeof item.collectible.set==="string"?item.collectible.set.slice(0,100):null,priceMinor:row.priceInCents,currency:"EUR",priceKind:kind,sourceStatus:row.status,endsAt:kind==="auction"?ends:null,soldAt:lane==="closed"?sold:null,paymentVerified:false,independentlyVerified:false,canonicalCardId:null,marketLanguageVerified:false,bodySha256:hash});
  const evidenceId=JSON.stringify(["gcc-page",row.id,hash]);
  const old=await store.get(evidenceId);
  const result=await remember(store,{id:evidenceId,subject,kind:"observation",recordedAt:old?.recordedAt??now,occurredAt:old?.occurredAt??(lane==="closed"?sold:now),sourceUrl:"https://gradedcardcenter.com/item/"+row.id,evidenceIds:[],statement},now);
  summary[result]++;summary[kind]++;
 }
 return summary;
}
