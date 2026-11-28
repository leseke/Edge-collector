# EDGE — canonical handoff

Updated 2026-11-24. Development branch: edge/tcg-multi-agent-orchestration-001. PR #5 (draft; recheck live status). Main must remain untouched.

## Verified baseline
- Next.js dashboard reads latest.json from edge/commercial-history and validates report and raw payload hashes. Current UI is Pokémon-card observations, not a comprehensive TCG catalog.
- Card evidence dossier, JSON corpus export and same-tab local inquiry handoff exist. Local companion is experimental and requires explicit local setup.
- TypeScript corpus generator and Python validator contract test exist; CI for e374e033dd391323c43923038d5f170769c20647 succeeded (Next.js #224, offline #301). Whether Node-dependent test was skipped needs job-log confirmation.
- app/lib/tcg-history.ts and tests/tcg_history_contract.mjs exist. Historical index is not yet confirmed wired into the dashboard. Standard history index paths tested returned 404; actual publisher layout needs inspection.
- Latest inspected commercial capture: 45179610868-1, 2026-11-23, PARTIAL. Do not treat as current without refreshing.
- No full audit or production readiness claim. Active offers, completed sales coverage, autonomous discovery, portfolio and full UI integration need verification.

## Next executable delivery
Market Explorer: connect actual active offers and completed sales to product detail, inspect existing collectors and routes first. Verify the new explorer in browser and wire its Node contract into CI if not already executed. Inspect historical publisher to connect real historical data rather than invent an index.

## Handoff discipline
Each session records actual delivered outcomes, code commit IDs, validation evidence, pending tests, known blockers and next executable task here. Reconcile against current HEAD, including automation commits. No conversation memory is required.

## Delivery — Market Explorer search
- Connected latest verified snapshot to interactive search (accent insensitive, name/number/rarity/series), series filter, currency-grouped indicative price sorting, reset and progressive display. Existing evidence details retained. Explicit partial catalog and unknown offer/sale coverage.
- Code commits: 35a75d2a7ef63a622fca0f7d7a3a21840bf90ac0, 9061ce8f151670e5e0818ddcbaf2649cb6eb3665, bd85cfe90327bed838c64f1159fdfdcf0f88bd9d, b980d48f1d2b64c2cfaf7bdbc38dc50133c7d044, 864b9137e27068757328bc8cd4b810cd6988f209.
- Node contract added; execution, final CI and browser preview not yet confirmed. PR #5 confirmed open draft before changes. No production deployment.

## Delivery — commercial observations
- Data adapter exposes exact product-ID matched observations, source URL (HTTPS only), price, currency, date, availability and collection status. Product cards separate asking prices, declared sales and indicative aggregates. Commits bc87c2af0552d44dae62a15e28bb6f7346be1b62 and 66a6e0b5ce9a82ee2410458d2eeae7039354e550.
- Actual capture 45380419399-1 (2026-11-24): 16 observations across categories, no declared completed sales. Auction coverage remains unknown. No independent transaction verification.
- CI at interface commit: [{"name":"Next.js build","status":"completed","conclusion":"success","id":45402073665},{"name":"EDGE MRI offline tests","status":"completed","conclusion":"success","id":45402073828}]. Browser not verified.
- Next: inspect existing listing collectors and connect real TCG listings and auctions; add production-code contract tests for classification and unknown coverage. No production deployment.

## 2026-11-28 — Autonomous ecosystem / ECO-011 initial commercial ingestion
- Active branch: edge/autonomous-ecosystem-001 (no merge or production deployment). HEAD before changes 4ea7036466106c35bbd82d907a35e89e3faf085e. Open draft PRs #5–9 relate to other branches; no open autonomous branch PR in inspected list.
- Owner screenshots show workflow #36 both ecosystem and remote-staging successful; 90 functional tests and local D1 integration configured. Remote REST smoke is narrower than remote Worker runtime validation. Connector did not return detailed run logs; event label discrepancy remains unresolved.
- Inspected latest commercial-history pointer and report: snapshot 46105293042-1, 2026-11-28 03:57 UTC, PARTIAL, 16 observations across categories; kinds ASKING_PRICE and AGGREGATED_INDICATIVE_LOW. Not full catalog or transaction coverage.
- Added commercial-ingestion.ts, five tests, and live published snapshot import into isolated local Miniflare D1 check. Commits 35016ab4c093f4c3a6a2e2ade5894ca55cae7223, 1b5da567c5407e28c470560a687643582cf6ac03, 4af16c921d5261c89041343f049039fa6bdf64c2. CI pending, no tests claimed run for these changes. Hash checks establish report integrity only; no independent commercial verification. EUR Pokémon-card scope initially; unsupported rows excluded, failed/invalid rows counted, unknown language preserved. No paid provider calls.
- Existing Python Cardmarket connector labels indicative trend aggregates as sold fields; eBay connector labels minimum sold as lowest ask. Do not directly map these legacy fields to verified individual transactions. Outlook collector is on separate branch.
- Next executable task: confirm latest CI incl. 95 configured tests and actual import summary, handle unavailable/empty captures without fabricated prices, then connect persistent scheduled ingestion and typed signal derivation with provenance, and expose real coverage/history in dashboard. This slice is not yet a live user-facing feature. Remote staging smoke remains opt-in; disable repository variable after validation if not needed. No main changes.

## ECO-011 — Historical aggregate comparison
- Owner screenshots show workflows #39 and #40 successful; #38 non-success status, exact conclusion unknown. 95 configured tests and live local D1 import covered by successful CI; detailed import counts unavailable.
- Added read-only commercialVariations comparing same subject/source/URL EUR TCGdex indicative aggregates with strictly increasing source timestamps and distinct snapshots; rejects conflicting values at same timestamp, verified-language rows outside initial aggregate scope, unchanged prices and future knowledge. Output links both memory evidence IDs; no demand inference or execution authorization. Commits 8df2120c6dac3f481c77676812ad5cad4c2db1d9 and 91437fb10dd8cb177ef00b48bbab9f9d28072c13 (five tests).
- Ingestion exposes imported subjects (f06533081db3147e2c98a0e963d4816d52c2dcf2); isolated D1 live capture check invokes comparison and logs coverage (6d0be9246c52c223fcb001b7f016f7789aa49be1). 100 configured unit tests; new CI not confirmed. Single current capture cannot establish history; no production changes or paid calls. No actual price movement claimed.
- Next: import historical published captures into staging with bounded paging and verified hashes, handle empty/unavailable captures distinctly, persist and route evidence-linked variation events to verification queue without promoting to demand signals; then expose coverage in dashboard. Persistent scheduled execution and full user journey remain unimplemented. Keep main untouched.

## ECO-011 — Historical replay
- Inspected commercial-history branch root and actual latest.json commit history: eight publications Nov 25–28. Three original pointers verified by reading immutable commits c012b45873589b964abd3de830e1a1f35b6d70bc, 80906ee2b7a164c04463ed2b1cb7138c72a6baa2 and 1c59a0ae7a465d2f0013b3825e53285fb1b517fd; all PARTIAL. Snapshot IDs 46000126703-1, 46074153752-1, 46105293042-1.
- Added bounded history discovery (10 commits/page) and replay (max 20 distinct SHA per call), pinned pointer and report to identical commit, reused existing report SHA validation and idempotent memory; per-commit failures explicit. Commits 522213cecc1d607dc842c76bc74096d2ad636f8b and 99254fe0c5434a472df1b11d61004d36f70fe2d4 (four tests). Local D1 integration configured to replay three real pinned captures and compute comparable variations: 2c65e76fee5a5b415897051a4e5aa14cae845a97. 104 configured tests, CI pending; no movement or import count claimed yet. Discovery uses unauthenticated GitHub API; rate limits and mutable page numbering mean no complete-history or durable-cursor guarantee yet. Actual full history and remote D1 import not implemented. No production deployment or main changes.
- Next: confirm CI logs, add durable history progress/checkpoints with pinned history head and retry semantics, then route evidence-linked variation events to verification queue and UI. Avoid interpreting indicative price movements as demand or transaction proof.

## ECO-011 — Durable historical progression
- Owner screenshot confirms workflow #48 successful (104 configured tests and three pinned actual archives in local D1); #49 non-success, exact conclusion unknown. Actual import and variation counts not available.
- Added history-progress.sql (b4634c664c6725a9660366e16705fd25ddf25a8b), history-progress.ts (a197271138c2237f1115f7aba27aa18aa759f602), two SQLite tests (7c78ac814c8ea03680692e0ab362d02e70008616) and local D1 integration (a1e8e3140c3b67b73fe3eaa44557550c90e09084). Cursor keyed by immutable publisher head, version CAS reserves attempts before reads, one operation per tick, five-minute retry delay, three-attempt cap, explicit blocked/done states. Integration uses deterministic index fixture with real pinned archive bytes. 106 configured tests; CI pending. No remote migration or production deployment.
- Limits: not scheduled yet; new publisher head discovery exists but scan selection and cross-head incremental frontier not wired. Blocked cursor needs explicit recovery policy; one unavailable archive blocks that scan, does not silently skip. Expired attempts may replay immutable writes; no claim of exactly-once network reads. Next: implement durable scan selection, recovery and event routing to verification queue, then connect dashboard. Main untouched.

## ECO-011 — Commercial reflex routing
- Owner screenshot confirms workflow #54 success (106 configured tests). #51 and #53 non-success status not diagnosed. No permanent scheduling established.
- Added commercial.variation nervous route (verification only), stable source/timestamp event identity, evidence-linked immutable memory observation and persistent cycle bridge. Commits e493cb68d095d21a667cdff7d85860d5a03df297, 5c0c81ce18d381bd453bc01ebc3e3b4a302a8a71. Tests for proof linkage, replay, expiry and verification-only routing: 40d72bfb853d02596d47cfa1b99135bea36f08a0. Local D1 archive integration: 9032ec18da6a74b9b7c82065d29c8a7faa538aab. 108 configured tests; CI pending, no actual variation counts claimed. No paid calls, main edits or deployment.
- Limitations: subjects supplied by caller; history progress is not yet atomically coupled to event routing. Existing events are only re-emitted while current comparable variation remains available and within TTL; durable outbox and concurrent event insert reconciliation remain to harden. No verification adapter dispatch or independent demand signal implemented. Next: validate CI, add durable pending event delivery and reconcile concurrent evidence writes, connect history tick and verification executor, then expose radar. No user-facing completion claim.
