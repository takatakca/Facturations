# Liste de revue — brouillon #283 et état de la pile #255–#283

Aucune PR de #255 à #283 n'est fusionnée. #283 s'empile après #282 (liste de revue #280–#281). Aucun code d'exécution modifié par #283 ni par la présente PR.

| PR | Nature | Effet à l'exécution | Prouve | Ne prouve pas |
| --- | --- | --- | --- | --- |
| #283 | test statique : `Dockerfile` à `COPY` explicite, `USER node`, `npm ci --omit=dev`, aucun secret en `ENV`/`ARG` ; `.gitignore`/`.dockerignore` excluent `.env*`, clés, certificats | aucun | le contenu des fichiers du dépôt | l'image construite, un scan de vulnérabilités |

## Essai de fusion combinée (local, jetable, rien poussé)
`main` d3a4647 + #255–#264 + la pile #265 → #283 (la tête de #283 contient toute la pile) : conflits de texte seulement (`WORKLOG.md`, `docs/CADRAGE_TROIS_CHANTIERS_2026-12-12.md`), résolus en gardant les deux côtés ; aucun conflit de code. `npm run check` PASS ; `check:project-docs` PASS ; `check:migrations` PASS 001–060 (SHA-256 b75b2cfa…) ; `npm test` PostgreSQL jetable : 691 tests, 690 réussis, 0 échec, 1 ignoré. Les essais précédents (#255–#278 : 682/681) sont remplacés par celui-ci.

## Constat résiduel (décision de Matt)
Courriel réel dans `docs/CARTE-WAVE-2026-12-04.md` (exception écrite dans #281, non expurgée).

## Ordre de revue proposé
#255–#264 (sur `main`), puis la pile #265 → #283 dans l'ordre, chacune après un « oui » explicite de Matt. Rien vérifié en production.
