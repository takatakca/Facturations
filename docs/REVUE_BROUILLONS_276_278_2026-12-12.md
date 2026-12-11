# Liste de revue — brouillons #276 à #278 (suite de REVUE_BROUILLONS_272_275)

Aucune de ces PR n'est fusionnée ; elles s'empilent après #275 dans l'ordre ci-dessous. Aucun code d'exécution modifié.

| PR | Nature | Effet à l'exécution | Prouve | Ne prouve pas |
| --- | --- | --- | --- | --- |
| #276 | doc : liste de revue #272–#275 + essai combiné #255–#275 | aucun | ordre, preuves, conflits de texte | production |
| #277 | test d'intégration PostgreSQL jetable : le rôle d'exécution ne peut ni UPDATE, DELETE, TRUNCATE les 9 tables d'événements/audit (MFA-recovery réservé à l'opérateur) | aucun | privilèges après migrations + droits | production, droits du rôle propriétaire |
| #278 | test d'intégration : UPDATE borné à 13 tables, DELETE à 1, TRUNCATE aucune, 14 tables financières immuables pour le rôle d'exécution | aucun | liste écrite de droits | production ; une nouvelle table modifiable doit être ajoutée volontairement à la liste |

## Essai de fusion combinée (local, jetable, rien poussé)
`main` d3a4647 + #255 à #278 : conflits de texte seulement (`WORKLOG.md`, `docs/`), résolus en gardant les deux côtés ; aucun conflit de code. `npm run check` PASS ; `check:migrations` PASS 001–060 (SHA-256 b75b2cfa…) ; `check:project-docs` PASS ; `npm test` **682 tests, 681 réussis, 0 échec, 1 ignoré** (PostgreSQL 16 jetable avec `psql`). Ce n'est pas un déploiement : rien n'est vérifié en production.

## Effet sur la liste de finalisation (`docs/FINALISATION_ETAT_2026-12-12.md`)
Items 14–15 : l'enchaînement migrations → rôle → droits → `/ready` (#274), l'audit à ajout seul (#277) et l'immutabilité des enregistrements financiers (#278) sont prouvés sur PostgreSQL jetable ; `ops:prepare-db` et `check:runtime-db` réels (opérateur) restent **non faits**. Aucun autre statut ne change.

## Ordre de revue proposé
#255–#264 (sur `main`), puis la pile #265 → #278 dans l'ordre, chacune après un « oui » explicite de Matt.
