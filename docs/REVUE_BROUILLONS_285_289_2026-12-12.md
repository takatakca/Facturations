# Liste de revue — brouillons #285 à #289 (suite de REVUE_BROUILLONS_283)

Aucune PR de #255 à #289 n'est fusionnée. Pile : … → #283 → #284 → #285 → #286 → #287 → #288 → #289. #284 est la liste de revue #283.

| PR | Nature | Effet à l'exécution | Prouve | Ne prouve pas |
| --- | --- | --- | --- | --- |
| #285 | doc : `FINALISATION_ETAT` mis à jour (pile #270–#284) | aucun | état des 28 items | production |
| #286 | **correctif `src/`** (une ligne) : `ON CONFLICT DO NOTHING` sur `facturations_recurring_draft_jobs` + test déterministe | brouillons récurrents : plus d'erreur 23505 lors de planifications concurrentes ; aucune migration, aucun effet externe | le test échoue avant, passe après | charge réelle du planificateur |
| #287 | doc : `FINALISATION_ETAT` jusqu'à #286 ; branche Stripe Checkout sans PR signalée ; `WAVE_BUSINESS_ID` manquant | aucun | état documenté | la branche Stripe (non examinée) |
| #288 | test statique : `process.env` lu seulement aux endroits autorisés, jamais sérialisé/journalisé, enfant OCR = `PATH` seul | aucun | liste écrite d'accès | production |
| #289 | cette liste + tolérance de la garde `process.env` pour le module d’identifiant de build de #255 (#255) | aucun (test et doc) | compatibilité #255 + #288 | production |

## Trouvaille de l'essai combiné
Sans correctif, la garde de #288 échouait une fois #255 intégré (le module d’identifiant de build de #255 lit l'environnement pour l'identifiant de build). #289 l'autorise explicitement (optionnel) : un seul fichier, un seul accès.

## Essai de fusion combinée (local, jetable, rien poussé)
`main` d3a4647 + #255–#264 + pile #265 → #289 : conflits de texte seulement (`WORKLOG.md`, cadrage) ; aucun conflit de code. `check:project-docs` PASS ; `check:migrations` PASS 001–060 (SHA-256 b75b2cfa…) ; `npm test` PostgreSQL jetable : 696 tests, 695 réussis, 0 échec, 1 ignoré. Remplace l'essai #255–#283 (691/690).

## Décisions et blocages (Matt)
`WAVE_BUSINESS_ID` manquant : geste de Matt, aucune valeur inventée. Courriel réel dans `docs/CARTE-WAVE-2026-12-04.md` ; limiteur par IP du lien client ; rappels 1/2/3 ; sélecteur d'entité ; taxes par défaut ; pilote navigateur. Branche `claude/stripe-checkout-link-20261210` (autre session, sans PR) non examinée.

## Ordre de revue proposé
#255–#264 (sur `main`), puis la pile #265 → #289 dans l'ordre, chacune après un « oui » explicite de Matt. Rien vérifié en production.

## Mise à jour — `main` a bougé (#290 fusionnée par le propriétaire)
`main` est passé de d3a4647 à d800d3b6 (PR #290, portail client : facture conservée au changement de langue, mise en page mobile). Les PR de la pile sont donc « en retard » (`behind`) sans conflit de code. Essai de fusion combinée local refait sur le nouveau `main` : `main` d800d3b6 + #255–#264 + pile #265 → #289 : conflits de texte seulement (`WORKLOG.md`, cadrage) ; `npm run check` et `check:project-docs` PASS ; `npm test` PostgreSQL jetable : 701 tests, 700 réussis, 0 échec, 1 ignoré. Aucune branche réécrite ni rebasée ; la mise à jour de chaque base reste à faire à la fusion, PR par PR, après le « oui » de Matt.
