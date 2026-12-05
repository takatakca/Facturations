# Work log

Newest first, one line per piece of work. Rule: `AGENTS.md` › Work log rule.
Format: `YYYY-MM-DD | agent | branch → PR | status | what | next step`

- 2026-12-05 | claude (session 01Hdrs2X) | claude/adoring-sagan-ki1p4h → PR (à ouvrir) | active | audit du démarrage production : verrous de lignes refusés au rôle runtime (503 approbation), garde taux TPS 5 % / TVQ 9,975 %, liste de contrôle production | CI verte, puis FACTURATIONS_BUSINESS_ID dans Coolify (geste propriétaire)
- 2026-12-04 | taktak | decouplage-wave-demarrage → PR #178 | PR #178 | découplage Wave au démarrage (décision app maison 2026-12-04) : FACTURATIONS_BUSINESS_ID propre à l'app, WAVE_BUSINESS_ID en repli hérité seulement, démarrage sans aucune variable Wave | fusion seulement si les checks requis sont verts; ensuite poser FACTURATIONS_BUSINESS_ID dans Coolify (geste séparé)
- 2026-12-03 | claude (session 01KBGh1v) | claude/compassionate-dijkstra-kmyerl → PR #174 | PR #174 | ré-intégration du lecteur JSON borné de la PR #165 (coupure client ne bloque plus) | fusion après CI verte; puis gestes du propriétaire (FINALISATION)
- 2026-12-02 | claude (session 01KBGh1v) | claude/compassionate-dijkstra-kmyerl → PR #172 | done (fusionnée 909887a) | audit Coolify (WAVE_BUSINESS_ID manquant → boucle → 0/46), FINALISATION.md, ré-intégration #171, diagnostic des variables manquantes, skills TAKATAK | gestes du propriétaire : FINALISATION items 10–12 puis 14
- 2026-10-08 | claude (owner setup) | default branch | done | Added the work log rule, this log and the stop reminder | every agent follows AGENTS.md › Work log rule
