# Liste de revue — brouillons #272 à #275 (suite de REVUE_BROUILLONS_265_271)

Aucune de ces PR n'est fusionnée. Elles s'empilent après #271 dans l'ordre ci-dessous (chaque base = la précédente). Seule modification hors tests/docs : un commentaire d'en-tête de `ops/runtime-db-grants.sql` (#274).

| PR | Nature | Effet à l'exécution | Prouve | Ne prouve pas |
| --- | --- | --- | --- | --- |
| #272 | doc : liste de revue #265–#271 + essai combiné | aucun | ordre, preuves, conflits attendus | production |
| #273 | test statique : points d'entrée d'identifiants (limiteur avant TOTP, lien client 256 bits haché à usage unique, récupération MFA/invitations sans HTTP) | aucun | texte du code | proxy réel ; **écart noté** : le rachat du lien client n'a pas de limiteur par adresse (décision de Matt) |
| #274 | test d'intégration PostgreSQL jetable : `prepare-db` → rôle d'exécution → droits → `/ready` ; + garde statique : les 58 tables figurent dans les droits | aucun (commentaire SQL seulement) | l'enchaînement opérateur en local/CI ; couverture des droits par table | base de production, `check:runtime-db` réel, `ops:prepare-db` réel |
| #275 | test statique : chaque `npm run` et chemin cité dans les docs existe | aucun | 0 dérive documentaire | que la commande fait ce que la doc dit |

## Essai de fusion combinée (local, jetable, rien poussé)
`main` d3a4647 + #255 à #275 : seuls conflits `WORKLOG.md` et documents `docs/` (lignes concurrentes), résolus en gardant les deux côtés ; aucun conflit de code. `npm run check` PASS ; `check:migrations` PASS 001–060 (SHA-256 b75b2cfa…) ; `check:project-docs` PASS ; `npm test` **680 tests, 679 réussis, 0 échec, 1 ignoré** (PostgreSQL 16 jetable). Ce n'est pas un déploiement : rien n'est vérifié en production.

## Effet sur la liste de finalisation (`docs/FINALISATION_ETAT_2026-12-12.md`)
Items 14–15 (`ops:prepare-db`, `check:runtime-db`) : l'enchaînement migrations → rôle → `/ready` est maintenant prouvé sur PostgreSQL jetable (#274) ; l'exécution réelle par l'opérateur reste **non faite**. Aucun autre statut ne change.

## Ordre de revue proposé
#255–#264 (sur `main`), puis la pile #265 → #275 dans l'ordre, chacune après un « oui » explicite de Matt.
