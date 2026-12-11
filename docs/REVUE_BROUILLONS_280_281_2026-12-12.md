# Liste de revue — brouillons #280 et #281 (suite de REVUE_BROUILLONS_276_278)

Aucune de ces PR n'est fusionnée ; elles s'empilent après #279 dans l'ordre ci-dessous. #279 (liste de revue #276–#278) précède #280. Aucun code d'exécution modifié.

| PR | Nature | Effet à l'exécution | Prouve | Ne prouve pas |
| --- | --- | --- | --- | --- |
| #280 | test d'intégration PostgreSQL jetable : périmètre du rôle d'exécution (aucun attribut privilégié, aucune appartenance, CONNECT+USAGE seulement, pas de CREATE/TEMP/SET ROLE/COPY PROGRAM, séquences) | aucun | privilèges réels après migrations 001–060 et `ops/runtime-db-grants.sql` | le rôle réel de production |
| #281 | test statique : aucun secret, jeton, URL PostgreSQL privée, courriel réel ni fichier de secrets suivi | aucun | l'état des fichiers suivis (hors historique git) | l'historique git ; analyse de secrets dédiée |

## Constat résiduel (décision de Matt)
`docs/CARTE-WAVE-2026-12-04.md` contient une adresse courriel réelle (exception écrite dans #281, non expurgée). Expurger ou conserver ? La purge de l'historique est une décision distincte.

## Limites
Essai de fusion combinée #255–#281 non refait pour cette liste ; dernier essai consigné : #255–#278 (voir REVUE_BROUILLONS_276_278). Rien vérifié en production.

## Ordre de revue proposé
#255–#264 (sur `main`), puis la pile #265 → #281 dans l'ordre, chacune après un « oui » explicite de Matt.
