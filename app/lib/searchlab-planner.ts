export type SearchMode = "discovery" | "investigation";
export type SearchHorizon = "FLIP" | "FUTURE_CLASSIC";
export type SearchPlan = {
  family: string; queries: string[]; sources: string[]; expansion_sources: string[];
  max_calls: number; max_expansions: number; limit_per_query: number;
  origin: "searchlab-ui"; user_query: string; mode: SearchMode; strategy: SearchHorizon;
  detected: { entities: string[]; intents: string[]; set_numbers: string[]; universe: string[] | null };
};
const ENTITIES: [string,string][] = [
  ["pokemon","Pokemon"],["one piece","One Piece"],["lorcana","Lorcana"],["riftbound","Riftbound"],
  ["magic","Magic The Gathering"],["yu-gi-oh!","Yu-Gi-Oh!"],["yu gi oh","Yu-Gi-Oh!"],["yugioh","Yu-Gi-Oh!"],
  ["digimon","Digimon Card Game"],["flesh and blood","Flesh and Blood"],["weiss schwarz","Weiss Schwarz"],
  ["union arena","Union Arena"],["dragon ball","Dragon Ball Super Card Game"],["star wars unlimited","Star Wars Unlimited"],["tcg","TCG multi-jeux"]
];
const OUT_OF_SCOPE = ["lego","funko","console","consoles","nintendo","playstation","game boy"];
const INTENTS: [string,string[]][] = [
  ["end_of_life",["fin de","arret","s'arrete","retir","rupture","fin de serie","discontinu"]],
  ["catalyst",["anniversaire","film","jeu video","annonce","sortie"]],
  ["price_anomaly",["sous-evalu","sous evalu","erreur de prix","promo","bon plan","liquidation","destockage"]],
  ["rarity",["collection","rare","prometteur","limite","collector"]],
  ["emerging",["emergent","nouveau","tendance","nouveaute"]]
];
const SUFFIXES: Record<string,string[]> = {
  end_of_life:["fin de serie","bientot retire"], catalyst:["anniversaire","collector"],
  price_anomaly:["promo","destockage"], rarity:["edition limitee"], emerging:["nouveaute"]
};
const DEFAULT_UNIVERSE = ["Pokemon","One Piece","Magic The Gathering","Yu-Gi-Oh!","Disney Lorcana","Digimon Card Game","Riftbound","Flesh and Blood","Weiss Schwarz","Union Arena","Dragon Ball Super Card Game","Star Wars Unlimited"];
const fold = (s:string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const slug = (s:string) => fold(s).replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
export function planSearch(raw:string, mode:SearchMode="discovery", horizon?:SearchHorizon):SearchPlan {
  if(typeof raw!=="string" || !raw.trim() || raw.length>200) throw new Error("Recherche vide ou trop longue (200 caractères maximum).");
  const t=fold(raw).replace(/[^a-z0-9]+/g," ").trim();
  const outside=OUT_OF_SCOPE.filter(term=>new RegExp("(^|\\s)"+term.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"(\\s|$)").test(t));
  if(outside.length) throw new Error("Hors périmètre EDGE TCG : "+outside.join(", "));
  const entities:string[]=[];
  for(const [key,value] of ENTITIES){const k=fold(key).replace(/[^a-z0-9]+/g," ").trim();if(new RegExp("(^|\\s)"+k.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"(\\s|$)").test(t)&&!entities.includes(value))entities.push(value);}
  const intents=INTENTS.filter(([,tokens])=>tokens.some(token=>t.includes(token))).map(([name])=>name);
  if(/\b\d{1,3} ans (de|d)\b/.test(t)&&!intents.includes("catalyst"))intents.unshift("catalyst");
  const sets=[...t.matchAll(/(?:^|\D)(\d{3,6})(?=\D|$)/g)].map(m=>m[1]).filter(n=>!(Number(n)>=1950&&Number(n)<=2040));
  const strategy=horizon || (/cinq\s*ans|\b5\s*ans|dix\s*ans|\b10\s*ans|plusieurs\s*ans|long terme/.test(t)?"FUTURE_CLASSIC":"FLIP");
  const families=intents.length?intents:["price_anomaly","rarity"];
  const queries:string[]=(entities.length||sets.length)?[raw.trim()]:[];
  for(const n of sets)queries.push(`${entities.join(" ")||DEFAULT_UNIVERSE[0]} ${n}`);
  const bases=entities.length?[entities.join(" ")]:DEFAULT_UNIVERSE;
  for(const family of families)for(const suffix of SUFFIXES[family])for(const base of bases)queries.push(`${base} ${suffix}`);
  const unique=[...new Map(queries.map(q=>[fold(q),q])).values()].slice(0,6);
  const sources=(mode==="investigation"||sets.length)?["scavio_retail_fr","ebay_sold"]:["scavio_retail_fr"];
  return {family:mode==="investigation"?"price_anomaly":families[0],queries:unique,sources,expansion_sources:["ebay_sold"],max_calls:Math.max(unique.length*sources.length,4)+4,max_expansions:mode==="investigation"?0:4,limit_per_query:20,origin:"searchlab-ui",user_query:raw.trim(),mode,strategy,detected:{entities,intents:families,set_numbers:sets,universe:entities.length?null:bases}};
}
