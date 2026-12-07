import {getGccCoverage} from "../lib/gcc-coverage";
const labels={fixed:"Prix fixes",auction:"Enchères",closed:"Ventes déclarées"};
const statuses={not_started:"Non démarré",ready:"En progression",reserved:"Lecture réservée",retry:"Nouvelle tentative prévue",blocked:"Bloqué",complete:"Fin de pagination"};
function date(value:number){return new Intl.DateTimeFormat("fr-FR",{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Paris"}).format(value);}
export async function GccCoveragePanel(){
 const report=await getGccCoverage();
 return <section className="dashboard-section" aria-labelledby="gcc-coverage-title">
  <div className="dashboard-section-heading"><div><p className="native-eyebrow">COLLECTE / GCC</p><h2 id="gcc-coverage-title">Couverture du marché Pokémon</h2></div>{report&&<span className="dashboard-date">Export : {date(report.generatedAt)}</span>}</div>
  {!report?<p className="dashboard-empty" role="status">Aucun rapport de collecte GCC disponible. Couverture, annonces et ventes inconnues.</p>:<>
  {Date.now()-report.generatedAt>3600000&&<p className="dashboard-warning" role="status">Export de plus d’une heure : ces données ne décrivent pas nécessairement la collecte actuelle.</p>}
  <div className="gcc-coverage-grid">{report.coverage.map(row=><article key={row.lane} className="dashboard-metric"><span>{labels[row.lane]} · {statuses[row.status]}</span><strong>{row.pages===null?"—":row.pages.toLocaleString("fr-FR")}</strong><small>Pages parcourues dans le cycle {row.cycle??"inconnu"}</small><small>{row.observations===null?"Observations inconnues":row.observations.toLocaleString("fr-FR")+" observations traitées"} · {row.excluded===null?"Exclusions inconnues":row.excluded+" exclues"}</small>{row.nextEligibleAt!==null&&row.nextEligibleAt>report.generatedAt&&<small>Prochaine lecture admissible : {date(row.nextEligibleAt)}</small>}</article>)}</div>
  <p className="dashboard-empty">Les observations peuvent inclure des doublons entre pages ou cycles. La fin de pagination ne garantit pas une couverture exhaustive. Les paiements ne sont pas vérifiés par ce rapport.</p>
  </>}
 </section>;
}
