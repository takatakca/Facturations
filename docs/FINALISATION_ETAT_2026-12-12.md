# Liste de finalisation — état au 12 décembre 2026 (remplace les statuts périmés de FINALISATION.md)

Portée : relecture de `docs/FINALISATION.md` (28 items, diagnostic du 2 décembre) face au dépôt actuel. Lecture et tests locaux seulement : aucun accès Coolify, base de production, SMTP ni paiement. **Rien n'est vérifié en production** ; ce document ne vaut pas preuve de déploiement.

Légende : **IMPLÉMENTÉ** (code sur `main`), **TESTÉ** (test automatisé ou CI, jamais en production), **NON TESTÉ**, **BLOQUÉ** (attend un tiers). « Brouillon #n » = PR ouverte, non fusionnée, en attente du « oui » de Matt PR par PR.

## Ce qui ne dépend pas du propriétaire — fait, avec preuve locale

| Item | État | Preuve |
| --- | --- | --- |
| 3 Migrations verrouillées | Le verrou couvre maintenant 001–060 (et non 001–046) | `npm run check:migrations` PASS, preuve SHA-256 b75b2cfa… ; garde SQL statique (brouillon #262) |
| 4, 27 Arrêt propre, lecteur JSON borné | IMPLÉMENTÉ + TESTÉ | tests existants ; garde des plafonds de corps sur les 19 lecteurs (brouillon #267) |
| 5, 10 Diagnostic de démarrage ; « WAVE_BUSINESS_ID manquant » | **Périmé** : la production ne demande plus aucune variable Wave ; le nom manquant est `FACTURATIONS_BUSINESS_ID` | `src/config.js` ; `tests/no-wave-startup.test.js` (brouillon #266). Un message « WAVE_BUSINESS_ID manquant » ne peut venir que d'un déploiement antérieur à la PR #178 : à confirmer par l'opérateur dans les journaux de déploiement |
| 1 Isolation entreprise / client | IMPLÉMENTÉ + TESTÉ | gardes de portée entreprise (#250 fusionnée), portail client (brouillon #269), clé admin absente du navigateur et CSRF/Origin (fusionnées #251–#254) |
| 19 Journaux, en-têtes, témoins, CSP | TESTÉ en statique seulement | brouillons #257 (journaux), #258 (CSP), #265 (témoins), #268 (en-têtes) ; **journaux de staging non examinés** |
| Chaîne de dépendances et CI | TESTÉ | brouillons #260 (workflows), #261 (dépendances), #263 (SQL paramétré), #259 (argent/taxes) |
| Dérive de la documentation d'environnement | TESTÉ | brouillon #256 |
| Preuve du SHA servi (outil) | IMPLÉMENTÉ, **non exécutable d'ici** (nom d'hôte non résolu) | brouillon #255 ajoute l'identifiant de build à `/health` ; `scripts/verify-public-production.js` |

## Dépend du propriétaire ou de l'opérateur — NON vérifié, non fait ici

| Item | État | Qui |
| --- | --- | --- |
| 9–12 Variables Coolify (`FACTURATIONS_BUSINESS_ID`, base, origine, clés) | BLOQUÉ | opérateur (secrets : jamais dans le dépôt) |
| 13 Certificat HTTPS, `/health` + `/ready` HTTP 200 | BLOQUÉ | opérateur, puis `FACTURATIONS_EXPECTED_SHA=<sha> node scripts/verify-public-production.js` depuis une machine réseau |
| 14–15 `ops:prepare-db` 60/60, `check:runtime-db` | BLOQUÉ | opérateur (action sur la base isolée, jamais un effet de fusion) |
| 16, 18 OWNER + MFA, exercice de récupération | BLOQUÉ | Matt présent |
| 17 Sauvegarde chiffrée + restauration réelle | BLOQUÉ | opérateur (la restauration CI ne prouve pas la production) |
| 20 Accessibilité / mobile en staging | BLOQUÉ (revue réelle) ; bases HTML gardées en statique par le brouillon #271 | après le déploiement |
| 21 Revue légale et fiscale (TPS 5 % / TVQ 9,975 % seulement) | BLOQUÉ | professionnel externe ; aucune facture réelle avant |
| 22 Émission native | IMPLÉMENTÉ côté code (brouillon → approbation → émission) mais **non homologué** ; réconciliation 047/SMTP (issue #182) | Matt |
| 23–25 Courriel, paiement, intégration TAKATAK | BLOQUÉ | aucun envoi, débit ni remboursement sans le « oui » de Matt par item |
| 26 GO/NO-GO indépendant | BLOQUÉ | revue humaine + MochaHost |
| 28 Flux IA / voix | BLOQUÉ | autorisation séparée |

## Décisions réservées à Matt (non tranchées par un agent)
Rappels de paiement : décision 1 (NO_EVIDENCE), 2 (langue de correspondance), 3 (textes) ; sélecteur d'entreprise ; taxes par défaut par fiche client ; pilote de navigateur en CI (Playwright ou autre) ; confirmation de l'item WAVE_BUSINESS_ID. Cadrage : `docs/CADRAGE_TROIS_CHANTIERS_2026-12-12.md`.

## Prochaine étape
Revue PR par PR par Matt (ordre : #255–#264 sur `main`, puis la pile #265 → #269 dans cet ordre, puis cette PR). Rien n'est fusionné ni déployé tant qu'il n'a pas dit « oui ».
