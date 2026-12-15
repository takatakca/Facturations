# Liste de revue — brouillons #265 à #271 (suite de REVUE_BROUILLONS_255_263)

Aide à la revue de Matt, PR par PR. **Aucune de ces PR n'est fusionnée** ; aucune ne change le code d'exécution (tests et documentation seulement). Les PR #255 (identifiant de build dans `/health`, seule PR touchant `src/`) et #256–#264 sont décrites dans `docs/REVUE_BROUILLONS_255_263_2026-12-12.md`.

## La pile (chaque PR a pour base la précédente ; fusionner dans cet ordre, chacune après un « oui » explicite)

| PR | Nature | Effet à l'exécution | Prouve | Ne prouve pas |
| --- | --- | --- | --- | --- |
| #265 (base `main`) | test : attributs des 6 témoins (`__Host-`, Secure, HttpOnly, SameSite, Path=/, sans Domain) | aucun | témoins posés par le code | comportement derrière le proxy Coolify |
| #266 | test : démarrage production sans variable Wave | aucun | `WAVE_BUSINESS_ID` jamais exigé ; `FACTURATIONS_BUSINESS_ID` nommé | l'état réel de Coolify |
| #267 | test : plafonds de corps de requête (19 lecteurs, 413) | aucun | chaque lecteur compte les octets | limites du proxy |
| #268 | test : en-têtes de réponse (nosniff, no-store, anti-cadrage HTML) | aucun | chaque `writeHead` | en-têtes ajoutés/retirés par le proxy |
| #269 | test : isolation du portail client (entreprise + client liés dans chaque requête) | aucun | texte des requêtes et modules | essai croisé sur base réelle déjà couvert ailleurs |
| #270 | doc : état à jour des 28 items de finalisation | aucun | séparation fait/testé/non testé/bloqué | rien en production |
| #271 | test : accessibilité/mobile statique des 23 pages | aucun | bases HTML | contrastes, focus, lecteurs d'écran, rendu mobile |

Chaque PR ajoute une ligne en tête de `WORKLOG.md` et une section « Suivi » en fin du cadrage : conflits de texte attendus à la fusion (tous résolus à la main dans l'essai ci-dessous, aucun conflit de code).

## Essai de fusion combinée (local, jetable, rien poussé)
`main` d3a4647 + #255 à #271 : seuls conflits `WORKLOG.md` et le cadrage (lignes concurrentes), résolus en gardant les deux côtés. Résultat : `npm run check` PASS ; `check:migrations` PASS 001–060 (preuve SHA-256 b75b2cfa…) ; `check:project-docs` PASS ; `npm test` **669 tests, 668 réussis, 0 échec, 1 ignoré** (PostgreSQL 16 jetable). Ce n'est pas un déploiement : rien n'est vérifié en production.

## Ce qui reste hors de ces PR
Décisions de Matt (rappels 1/2/3, sélecteur d'entreprise, taxes par défaut par client, pilote navigateur, WAVE_BUSINESS_ID) et gestes d'opérateur (Coolify, déploiement, `ops:prepare-db` 60/60, OWNER + MFA, sauvegarde/restauration réelle, SMTP, validation fiscale).
