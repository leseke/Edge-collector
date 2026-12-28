"use client";
import { useState } from "react";
import { planSearch, type SearchPlan, type SearchMode } from "../lib/searchlab-planner";
export function SearchLab() {
  const [query,setQuery]=useState(""); const [mode,setMode]=useState<SearchMode>("discovery");
  const [plan,setPlan]=useState<SearchPlan|null>(null); const [error,setError]=useState("");
  function submit(e:React.FormEvent){e.preventDefault();try{setPlan(planSearch(query,mode));setError("");}catch(err){setPlan(null);setError(err instanceof Error?err.message:"Recherche invalide.");}}
  return <div className="searchlab-page">
    <header className="searchlab-hero"><p className="native-eyebrow">EDGE / RECHERCHE TCG</p><h1>Partir d’une question. Construire une enquête.</h1><p>Le planificateur identifie les jeux, les intentions et les axes de recherche avant toute collecte.</p><span className="searchlab-status">PLANIFICATION LOCALE · SANS APPEL EXTERNE</span></header>
    <form className="searchlab-form" onSubmit={submit}><label htmlFor="searchlab-query">Que veux-tu rechercher ?</label><textarea id="searchlab-query" value={query} onChange={e=>setQuery(e.target.value)} maxLength={200} placeholder="Ex. Pokémon 151 sous-évalué, rare et intéressant à long terme…" /><div className="searchlab-form-footer"><span>{query.length}/200 caractères</span><div><label className="sr-only" htmlFor="searchlab-mode">Type d’enquête</label><select id="searchlab-mode" value={mode} onChange={e=>setMode(e.target.value as SearchMode)}><option value="discovery">Découverte d’opportunités</option><option value="investigation">Enquête ciblée</option></select><button type="submit" disabled={!query.trim()}>Construire le plan</button></div></div></form>
    {error&&<p className="searchlab-error" role="alert">{error}</p>}
    {plan&&<section className="searchlab-results" aria-live="polite"><div className="searchlab-result-heading"><div><p className="native-eyebrow">PLAN D’ENQUÊTE</p><h2>{plan.user_query}</h2></div><span className="searchlab-status">NON EXÉCUTÉ</span></div>
      <div className="searchlab-facts"><div><span>Famille principale</span><strong>{plan.family}</strong></div><div><span>Horizon</span><strong>{plan.strategy==="FLIP"?"Court terme / flip":"Long terme / classique"}</strong></div><div><span>Sources prévues</span><strong>{plan.sources.join(" · ")}</strong></div><div><span>Budget maximal d’appels prévu</span><strong>{plan.max_calls}</strong></div></div>
      <h3>Spécialités et axes détectés</h3><div className="searchlab-tags">{plan.detected.entities.map(x=><span key={x}>{x}</span>)}{plan.detected.intents.map(x=><span key={x}>{x}</span>)}{plan.detected.entities.length===0&&<span>Univers TCG multi-jeux</span>}</div>
      <h3>Requêtes proposées</h3>{plan.queries.length?<ol className="searchlab-query-list">{plan.queries.map((q,i)=><li key={q}><span>{q}</span><small>Requête {i+1}</small></li>)}</ol>:<p className="searchlab-muted">Aucune requête exploitable générée pour cette formulation.</p>}
      <p className="searchlab-disclaimer"><strong>Limite importante :</strong> cet écran construit un plan déterministe côté navigateur. Il n’exécute pas le moteur Python, ne contacte aucune source, ne collecte aucun prix et ne prétend pas avoir interrogé des spécialistes. Les résultats de marché restent à connecter.</p>
    </section>}
    <section className="searchlab-method"><h2>Règles de transparence</h2><ul><li>Les univers hors TCG direct sont rejetés.</li><li>Un plan n’est pas une preuve ni une opportunité validée.</li><li>Une annonce de prix n’est jamais assimilée à une vente conclue.</li><li>Les données absentes restent inconnues, jamais égales à zéro.</li></ul></section>
  </div>;
}
