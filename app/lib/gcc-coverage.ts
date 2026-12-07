import {parseGccCoverage,type GccCoverageReport} from "../../ecosystem/gcc-coverage-contract";
import {readFile} from "node:fs/promises";
import {join} from "node:path";

/** Deployment-owned read-only snapshot. No public credential or user input. */
export async function getGccCoverage(now=Date.now()):Promise<GccCoverageReport|null>{
 try{
  const path=join(process.cwd(),"data","gcc-coverage.json");
  const raw=await readFile(path,"utf8");
  if(Buffer.byteLength(raw)>32768)return null;
  return parseGccCoverage(JSON.parse(raw),now);
 }catch{return null;}
}
