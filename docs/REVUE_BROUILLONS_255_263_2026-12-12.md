# Liste de revue — brouillons #255 à #263 (12 décembre 2026)

Document de relève pour Matt. **Rien ici n’est fusionné, déployé, envoyé ni vérifié en production.** Chaque fusion exige son oui, PR par PR. Aucune donnée client ni secret.

## Tableau

| PR | Tête | Nature | Change l’exécution ? | Ce que la fusion apporte |
|---|---|---|---|---|
| [#255](https://github.com/takatakca/Facturations/pull/255) | 2537ce7 | fonctionnalité | **Oui** : `/health` renvoie `build` | Identifiant de build non secret (`FACTURATIONS_BUILD_ID` ou `SOURCE_COMMIT`, hex 7–40, sinon `unknown`) + `verify-public-production` compare à `FACTURATIONS_EXPECTED_SHA`. Condition préalable à toute preuve du SHA servi. |
| [#256](https://github.com/takatakca/Facturations/pull/256) | b64757d | garde + doc | Non | Dérive des variables `FACTURATIONS_*` entre code et documentation; documente `FACTURATIONS_RUNTIME_DATABASE_URL`. |
| [#257](https://github.com/takatakca/Facturations/pull/257) | 81dff22 | garde | Non | Écritures console limitées à deux points revus; aucun nom porteur de secret. |
| [#258](https://github.com/takatakca/Facturations/pull/258) | 7048c7f | garde | Non | Chaque CSP navigateur refuse par défaut (pas de `unsafe-eval`, scripts `'self'` seulement). |
| [#259](https://github.com/takatakca/Facturations/pull/259) | 43f421b | garde | Non | Argent en centimes entiers, taux légaux TPS 5 % / TVQ 9,975 % seulement, pas de TVH/PST. |
| [#260](https://github.com/takatakca/Facturations/pull/260) | 8d1bc2d | garde | Non | Workflows GitHub : `contents: read`, actions épinglées, délais, aucun secret, sonde réelle jamais sur PR/push. |
| [#261](https://github.com/takatakca/Facturations/pull/261) | 3114551 | garde | Non | Surface des dépendances : liste blanche, verrou registre + intégrité, aucun script d’installation. |
| [#262](https://github.com/takatakca/Facturations/pull/262) | c2b3890 | garde | Non | Migrations SQL : `business_id` partout, non destructif, centimes entiers, `SECURITY DEFINER` sûr. |
| [#263](https://github.com/takatakca/Facturations/pull/263) | 115c460 | garde | Non | SQL paramétré : aucune donnée interpolée dans le SQL de `src/`. |

Les huit PR « garde » ne modifient que `tests/`, `docs/` et `WORKLOG.md` (#256 touche aussi `docs/PRODUCTION_STARTUP_NO_WAVE.md`). Seule #255 modifie du code exécuté (`src/server.js`, `src/build-info.js`, `scripts/verify-public-production.js`).

## Vérifications faites (ce qui est prouvé, et seulement cela)
- Chaque PR : CI 10 sur 10 verte sur sa tête exacte, `npm run check` et `check:project-docs` locaux PASS.
- **Intégration des neuf ensemble** (branche jetable locale, jamais poussée) : fusion de #255 à #263 sur `main` d3a4647, puis `npm run check`, `check:project-docs` et `npm test` : **624 tests, 623 réussis, 0 échec, 1 ignoré**. Les gardes interagissent donc sans contradiction (notamment #256 avec la variable ajoutée par #255).
- Aucune migration modifiée (verrou 001–060 intact).

## Points d’attention pour la fusion
1. **Conflits de documentation attendus.** Chaque PR ajoute une ligne en tête de `WORKLOG.md` et une section à la fin de `docs/CADRAGE_TROIS_CHANTIERS_2026-12-12.md`. Après la première fusion, les suivantes entrent en conflit sur ces deux fichiers (résolution : garder les deux côtés). Les fichiers de code ne se chevauchent pas, sauf `docs/PRODUCTION_STARTUP_NO_WAVE.md` (#255 et #256) qui a fusionné sans conflit dans l’essai.
2. **Ordre suggéré** : #255 en dernier ou isolée (seule à changer l’exécution, relecture dédiée); les huit gardes dans n’importe quel ordre.
3. `docs/PROJECT_STATUS.md` est à 65 416 octets sur 65 536 permis : aucune de ces PR n’y écrit; ne pas y ajouter de texte sans en retirer.

## Ce qui n’est PAS prouvé
- Rien en production : le domaine n’est pas résolu depuis le bac à sable (`ENOTFOUND`); `/health` de production n’expose aucun identifiant de build tant que #255 n’est pas fusionnée **et** déployée avec `FACTURATIONS_BUILD_ID`.
- Les gardes sont des heuristiques textuelles; elles complètent, sans les remplacer, les tests de comportement et d’intégration.

## Décisions et gestes qui ne sont pas à moi
- Matt : oui par PR; rappels (1 preuve manquante, 2 langue de correspondance, 3 textes); sélecteur d’entreprise; taxes par fiche; pilote navigateur.
- Opérateur : déploiement, `FACTURATIONS_BUILD_ID`, preuve du SHA servi (`FACTURATIONS_EXPECTED_SHA=<sha> node scripts/verify-public-production.js` depuis une machine avec réseau), `ops:prepare-db` 60/60, OWNER + MFA, sauvegarde/restauration réelle, SMTP, Loi 25, validation fiscale par le comptable.
