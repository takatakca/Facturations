# Liste de finalisation — état au 11 décembre 2026 (remplace les statuts périmés de FINALISATION.md)

Portée : relecture de `docs/FINALISATION.md` (28 items, diagnostic du 2 décembre) face au dépôt actuel. L'audit de base est local; un contrôle HTTPS public récent (voir l'addendum du 11 décembre plus bas) a néanmoins observé `/health` et `/ready` à 200 et le même SHA servi que `main`. **La certification complète demeure BLOQUÉE** : aucun accès Coolify (la requête HTTPS directe locale a aussi échoué par DNS `ENOTFOUND`), aucune preuve du registre ou des droits PostgreSQL de production, pas de backup/restore réel ni de parcours métier/OWNER/MFA homologué.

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
| Preuve du SHA servi (outil) | IMPLÉMENTÉ; runner GitHub a observé le SHA complet `50b63fa…` identique sur `/health` et `/ready`, mais l'ancien workflow planifié n'a pas défini `releaseShaVerified` car il omettait `FACTURATIONS_EXPECTED_SHA`; correction CI en PR #304. DNS du bac à sable toujours non résolu. | run #48723600140, rerun job 150035854233; PR #304 |

## Dépend du propriétaire ou de l'opérateur — NON vérifié, non fait ici

| Item | État | Qui |
| --- | --- | --- |
| 9–12 Variables Coolify (`FACTURATIONS_BUSINESS_ID`, base, origine, clés) | BLOQUÉ | opérateur (secrets : jamais dans le dépôt) |
| 13 Certificat HTTPS, `/health` + `/ready` HTTP 200 | **PARTIELLEMENT VÉRIFIÉ** : rerun du run #48723600140 a observé TLS autorisé, HTTP 200/200 et `ok:true`; les deux réponses indiquaient le SHA complet `50b63fa…` (égal au `main`), mais `releaseShaVerified:false` sur l'ancien workflow planifié; image Coolify non inspectée. | PR #304 doit être fusionnée selon contrôle opérateur, puis nouveau run strict `releaseShaVerified:true`; opérateur pour l'image Coolify |
| 14–15 `ops:prepare-db` 60/60, `check:runtime-db` | BLOQUÉ en réel ; **prouvé sur PostgreSQL jetable** : chaîne migrations → rôle → droits → `/ready` (brouillon #274), audit à ajout seul (#277), enregistrements financiers immuables (#278), périmètre du rôle d’exécution (#280) | opérateur (action sur la base isolée, jamais un effet de fusion) |
| 16, 18 OWNER + MFA, exercice de récupération | BLOQUÉ | Matt présent |
| 17 Sauvegarde chiffrée + restauration réelle | BLOQUÉ | opérateur (la restauration CI ne prouve pas la production) |
| 20 Accessibilité / mobile en staging | BLOQUÉ (revue réelle) ; bases HTML gardées en statique par le brouillon #271 (23 modules de pages) | après le déploiement |
| 21 Revue légale et fiscale (TPS 5 % / TVQ 9,975 % seulement) | BLOQUÉ | professionnel externe ; aucune facture réelle avant |
| 22 Émission native | IMPLÉMENTÉ côté code (brouillon → approbation → émission) mais **non homologué** ; réconciliation 047/SMTP (issue #182) | Matt |
| 23–25 Courriel, paiement, intégration TAKATAK | BLOQUÉ | aucun envoi, débit ni remboursement sans le « oui » de Matt par item |
| 26 GO/NO-GO indépendant | BLOQUÉ | revue humaine + MochaHost |
| 28 Flux IA / voix | BLOQUÉ | autorisation séparée |

## Mise à jour — brouillons #270–#286 (pile au 12 décembre 2026)
| Sujet | État | Preuve |
| --- | --- | --- |
| Authentification : limiteur de tentatives, lien client à usage unique | TESTÉ en statique | brouillon #273. **Écart non corrigé** : l’échange du lien d’accès client n’a pas de limiteur par IP (décision de Matt) |
| Références de la documentation (scripts npm, chemins) | TESTÉ, 0 dérive | brouillon #275 |
| Hygiène du dépôt public (secrets, jetons, URL privées) | TESTÉ en statique, historique git non examiné | brouillon #281. **Constat résiduel** : une adresse courriel réelle dans `docs/CARTE-WAVE-2026-12-04.md`, non expurgée (décision de Matt) |
| Conteneur : `Dockerfile`, `.dockerignore`, `.gitignore` | TESTÉ en statique ; image ni construite ni scannée | brouillon #283 |
| Essai de fusion combinée local #255–#283 | 691 tests / 690 réussis / 0 échec / 1 ignoré ; migrations 001–060 PASS ; conflits de texte seulement | brouillon #284 |

| Course sur les tâches de brouillons récurrents | Corrigée + test déterministe (échoue avant, passe après) | brouillon #286 (touche `src/`, une ligne, aucune migration) |
| Paiement : lien Stripe Checkout (item 24) | **Branche sans PR**, `claude/stripe-checkout-link-20261210` (commit f7d4b84, autre session) : appel simulé, aucun appel réel ; non examinée ni testée par la présente session | aucune PR ouverte ; aucun débit ni lien client sans le « oui » de Matt |
| `WAVE_BUSINESS_ID` | **Manquant, à ne pas inventer** : geste réservé à Matt ; non requis au démarrage (`FACTURATIONS_BUSINESS_ID` est l'identifiant courant) | `src/config.js`, `tests/no-wave-startup.test.js` (#266) |

| Portail client : conservation de la facture au changement de langue, mise en page mobile | **FUSIONNÉ sur `main` par le propriétaire** (PR #290, `main` d800d3b6) ; pas un travail de cette pile ; non vérifié en production | #290 ; essai combiné de la pile sur ce nouveau `main` : voir `docs/REVUE_BROUILLONS_285_289_2026-12-12.md` |

**Audit de la liste** : les brouillons réduisent le risque de régression sans certifier le produit. L'item 13 a maintenant une preuve HTTPS partielle (200/200, TLS, build annoncé égal à `main`) mais reste non certifié strictement jusqu'au résultat `releaseShaVerified:true` et au relevé Coolify. Items encore entièrement BLOQUÉS : 9–12, 14–18, 21–26, 28 (opérateur, Matt, professionnel externe ou autorisation séparée).

## Décisions réservées à Matt (non tranchées par un agent)
Rappels de paiement : décision 1 (NO_EVIDENCE), 2 (langue de correspondance), 3 (textes) ; sélecteur d'entreprise ; taxes par défaut par fiche client ; pilote de navigateur en CI (Playwright ou autre) ; confirmation de l'item WAVE_BUSINESS_ID. Cadrage : `docs/CADRAGE_TROIS_CHANTIERS_2026-12-12.md`.

## Prochaine étape
Revue PR par PR par Matt (ordre : #255–#264 sur `main`, puis la pile #265 → #286 dans cet ordre, puis cette PR). Rien n'est fusionné ni déployé tant qu'il n'a pas dit « oui ».

## Mise à jour — 11 décembre 2026 (après #299 et #300)

- `main` = `50b63fa`. La pile #256–#293 est fusionnée via #299 ; 24 PR redondantes fermées. Restent ouvertes : #286 (correctif `ON CONFLICT DO NOTHING`, `src/recurring-invoice-store.js`, CI 10/10, brouillon), #301, #291, #296 (autres sessions).
- **Migrations — recomptage** : le verrou `db/migration-integrity-lock.json` couvre **001–060** (60 fichiers), `npm run check:migrations` PASS, SHA-256 `b75b2cfa…`. Le « 0/46 » des anciens documents est un diagnostic historique du 2 décembre, **périmé** : le nombre de migrations réellement appliquées en production n'est **pas mesuré** (la sonde publique ne le montre pas). À prouver par l'opérateur : `ops:prepare-db` réel 60/60 puis `check:runtime-db`.
- **Preuve réseau publique** (sonde en lecture seule sur un runner GitHub, `workflow_dispatch`, run 48722068197, SHA attendu `50b63fa`) : `https://facturations.bolon.ca` vivant, TLS fiable, `/health` 200, `/ready` 200 (PostgreSQL prêt) ; **mais** `build=unknown`, `releaseShaVerified=false` → la production ne sert pas `main` (le run push sur `c455d684` avait échoué `RELEASE_SHA_MISMATCH`). Connexion, migrations appliquées et Stripe : non vérifiés en production.
- `WAVE_BUSINESS_ID` : non requis au démarrage (`FACTURATIONS_BUSINESS_ID` = tenant) ; valeur manquante = geste de Matt, aucune valeur inventée.
- Restent à l'opérateur/propriétaire : fusion #302 puis #286 (Taktak), déploiement de `main` puis relance de la sonde avec le SHA attendu, `ops:prepare-db` 60/60, `check:runtime-db`, OWNER + MFA, SMTP, sauvegarde/restauration, Loi 25, validation fiscale.

## Mise à jour LIVE — 11 décembre 2026, 09 h 14 HNE

La sonde publique du run [48723600140](https://github.com/takatakca/Facturations/actions/runs/48723600140), réexécutée en lecture seule, a vérifié HTTPS/TLS et PostgreSQL readiness : `/health` et `/ready` ont répondu HTTP 200, JSON `ok:true`, et ont exposé le même SHA complet `50b63fa011b26bb1eb5341653ce8b1aaafecad03`, égal au `main` checkout du runner. Certificat TLS annoncé valide jusqu'au 6 mars 2027. La première tentative du même run a renvoyé `HTTP_502`; le rerun a réussi.

**Ne pas convertir ce constat en certification stricte** : le workflow planifié n'a pas transmis `FACTURATIONS_EXPECTED_SHA`, et le résultat porte `releaseShaVerified:false`. Un correctif CI est en cours pour exiger le SHA checkout complet à chaque preuve planifiée/manuelle sur `main`; un nouveau run devra confirmer `releaseShaVerified:true`.

Coolify n'a pas été inspecté : pas d'accès opérateur/interface connecté. La preuve du conteneur et du déploiement actif depuis Coolify est encore attendue. DNS local échoue (`ENOTFOUND`), mais le runner GitHub a pu joindre le domaine. Le run public a observé un premier HTTP 502 suivi d'un succès au rerun; surveiller les futures exécutions.

Toujours bloqués en production : vérification du registre 001–060 sur la base dédiée, privilèges runtime réels, backup/restore réel, OWNER+MFA, E2E sur la vraie instance, validation fiscale/légale. Les PR #286, #296 et #291 restent des brouillons (voir leurs fils). Aucun envoi, paiement, achat, remboursement ou écriture client n'a été effectué.

### Précision (Claude, 11 décembre 2026) sur la révision servie

Relevé ultérieur à celui de la première section ci-dessus : sonde publique `workflow_dispatch`, run 48791448630 (13 h 23 UTC), `/health` et `/ready` annoncent le build `50b63fa011b26bb1eb5341653ce8b1aaafecad03`, identique à `main` à ce moment. `releaseShaVerified` restait `false` faute de SHA attendu transmis : c'est l'écart que la PR #304 ferme. Connexion/MFA, migrations appliquées 60/60 et Stripe restent non vérifiés en production.


## Revalidation — 11 décembre 2026, 11 h 51 HNE

- **Main inchangé** : `50b63fa011b26bb1eb5341653ce8b1aaafecad03`. Les quatre workflows push les plus récents sur ce SHA sont terminés avec succès : Wave connector/draft tests, Chromium editor, Chromium MFA/PostgreSQL et Runtime DB least privilege.
- **Preuve publique ponctuelle** : run [48723600140](https://github.com/takatakca/Facturations/actions/runs/48723600140), job [150140108521](https://github.com/takatakca/Facturations/actions/runs/48723600140). À `2026-12-11T16:51:10.008Z`, `/health` et `/ready` renvoient tous deux HTTP 200, `ok:true`, TLS approuvé, certificat annoncé jusqu'au `2027-03-06T20:06:13Z`, et le même SHA complet que main. `releaseShaVerified:false` demeure, car le workflow encore présent sur main n'injecte pas `FACTURATIONS_EXPECTED_SHA` lors du schedule. La première tentative du run avait échoué HTTP 502; le job relancé a réussi. Cela ne prouve ni stabilité 24/7 ni image Coolify.
- **CI du head #303 mis à jour** `4e27f4859e3ca1ea8b05d3eb8b1acbe532aea31e` : cinq workflows terminés avec succès — runs `48832432872` (Chromium MFA/PostgreSQL), `48832432808` (régression de sonde), `48832432948` (Chromium editor), `48832432828` (tests Node 20/22 + backup/restore isolé) et `48832432699` (Runtime DB least privilege). Dans le run de la sonde PR, `public-https-and-readiness` est `skipped` : cette CI vérifie le code, elle ne vérifie pas LIVE. Aucun avis OWNER n'est enregistré; l'avis automatique Claude est resté `COMMENTED` avec mention de revue sautée faute de crédits.
- **PR #302/#303/#304** : toujours ouvertes et non fusionnées, base main `50b63fa`. Les tests de régression et contrôles CI sont verts; le job public est correctement *skipped* sur les événements pull request. Les branches contiennent le correctif strict qui limite la preuve au main et passe le SHA checkout à chaque événement non-PR. #303 est le dossier finalisation consolidé; #302 et #304 chevauchent le même changement. Aucun résultat LIVE ne vient de ces jobs PR.
- **PR de code** : #286 reste brouillon, mergeable, base main courante, revue OWNER absente; #301 reste brouillon et empilé sur la branche #286. #291 reste brouillon avec base SHA périmée et ne raccorde pas Checkout à une action HTTP; toute activation exige des décisions OWNER explicites (consentement, création/remplacement/révocation, statut incertain et stockage durable). #296 reste brouillon, base périmée et non mergeable; ses refus PostgreSQL 42501 sur les gardes 044 et 034 exigent une décision OWNER distincte avant toute évolution des privilèges.
- **Blocage d'infrastructure** : aucun connecteur Coolify et aucun onglet Coolify dans le navigateur; image/digest, commit réellement déployé, ID du déploiement, journaux applicatifs/proxy et politique d'auto-déploiement non inspectés. L'accès à la base dédiée n'est pas disponible; migrations réellement appliquées 001–060, privilèges runtime réels, sauvegarde chiffrée/restauration et parcours OWNER+MFA restent non prouvés.
- **Drive** : connecteur `DISABLED_BY_ADMIN / NOT_AVAILABLE / installed=false`; aucun accès en lecture/écriture et aucune synchronisation ne sont revendiqués.

### Actions précises encore requises

1. **OWNER** : relire et autoriser explicitement une PR à la fois. Éviter de fusionner séparément les PR redondantes #302/#303/#304; choisir la route documentaire consolidée (la branche #303 inclut le correctif strict et les notes de finalisation), après confirmation par l'opérateur du comportement d'auto-déploiement sur push main.
2. **Opérateur Coolify** : relever en privé l'application Facturations, image/digest, SHA du conteneur actif, ID/état du dernier déploiement et journaux proxy/app autour du 502; ne publier aucun secret. Après fusion autorisée, déployer le SHA main approuvé si nécessaire et attendre une preuve publique stricte `releaseShaVerified:true`.
3. **Opérateur DB** : sur la seule base dédiée Facturations, relever le registre réel 001–060, effectuer les contrôles du rôle runtime et fournir une preuve de sauvegarde chiffrée et de restauration isolée. Aucune migration n'a été exécutée ici.
4. **OWNER / professionnel externe** : revue #286; décisions sur les gardes 044/034 (#296) et le cycle Checkout (#291); bootstrap/récupération OWNER+MFA, E2E staging, accessibilité, et validation fiscale/légale avant GO.

Aucune fusion, aucun déploiement, aucune migration réelle, aucun changement de privilèges, aucune opération Stripe, facture client, SMTP ou courriel n'a été exécuté pendant cette reprise.


## Dernière CI documentaire — 11 décembre 2026

La tête #303 `4e27f4859e3ca1ea8b05d3eb8b1acbe532aea31e` a maintenant ses cinq workflows pull_request terminés en succès (runs `48832432872`, `48832432808`, `48832432948`, `48832432828`, `48832432699`). La sonde LIVE reste sautée sur PR comme prévu. Les quatre workflows push de main `50b63fa` restent verts; aucun nouveau push sur main n'a eu lieu. La dernière preuve externe valide demeure le job `150140108521` du run `48723600140`; une vérification directe depuis ce bac à sable échoue par DNS `Could not resolve host`, et le web viewer n'accède pas aux endpoints. Aucun nouveau résultat réseau n'est donc revendiqué. La revue OWNER de #303 n'est toujours pas enregistrée.


## Preuve publique relancée — 11 décembre 2026, 12 h 35 HNE

Le job public GET-only du run [48723600140](https://github.com/takatakca/Facturations/actions/runs/48723600140) a été relancé séparément et a terminé en succès avec le job `150169888918`. Sortie `checkedAt=2026-12-11T17:35:51.794Z` :
- `/health` : HTTP 200, `ok:true`, build `50b63fa011b26bb1eb5341653ce8b1aaafecad03`.
- `/ready` : HTTP 200, `ok:true`, même build complet.
- TLS approuvé sur les deux réponses; certificat annoncé jusqu'au `2027-03-06T20:06:13Z`.
- `releaseShaVerified:false` : l'ancien workflow schedule toujours fusionné dans main ne transmet pas `FACTURATIONS_EXPECTED_SHA`, même si les champs `build` des deux routes correspondent au SHA checkout de main.

Le rerun apporte une nouvelle observation positive ponctuelle après celle de 16:51Z; il ne certifie pas la disponibilité 24/7. Le contrôle direct du bac à sable continue d'échouer en DNS (`Could not resolve host`), donc aucune seconde vantage point n'est revendiquée. Le correctif strict est toujours uniquement sur la branche ouverte #303/#304, non intégré à main.

La tête #303 `2c4bc4198a647ab77e13015576bb770c84ba2da0` a ses cinq workflows PR en succès : `48834639633` (Node 20/22), `48834639828` (Chromium editor), `48834639626` (MFA/PostgreSQL), `48834639851` (Runtime DB least privilege) et `48834639695` (régression de sonde). Le job public LIVE de la PR est sauté comme prévu. Aucun avis OWNER n'est enregistré.

Coolify et la base de production restent non inspectés. Image/digest, commit/déploiement, journaux, règle auto-deploy, registre migrations 001–060 réellement appliquées, droits runtime, backup/restore, OWNER/MFA, E2E métier et validation fiscale/légale restent à faire par les personnes habilitées. Aucun déploiement, migration, changement de privilège ni effet client n'a eu lieu.


## Revalidation — 11 décembre 2026, 12 h 57 HNE

- `main` demeure `50b63fa011b26bb1eb5341653ce8b1aaafecad03`. Les quatre workflows push les plus récents sur main sont en succès.
- PR #303 reste ouverte, non fusionnée, non brouillon et mergeable; base main `50b63fa...`, tête contrôlée avant cette mise à jour documentaire `0f027b6742088768067a36233e9c618a85b8cdf9`. Les cinq workflows CI sur cette tête sont terminés en succès; le job public LIVE est skipped sur pull_request. Aucun avis OWNER n'est enregistré.
- Dernière preuve publique GET-only : [run 48723600140, job 150184130974](https://github.com/takatakca/Facturations/actions/runs/48723600140), success, `checkedAt=2026-12-11T17:57:39.295Z`. `/health` et `/ready` HTTP 200, `ok:true`, TLS trusted, build complet identique à main `50b63fa011b26bb1eb5341653ce8b1aaafecad03`; certificat jusqu'au `2027-03-06T20:06:13Z`. `releaseShaVerified=false` parce que le workflow planifié présent sur main n'injecte pas `FACTURATIONS_EXPECTED_SHA`. Un précédent essai avait répondu HTTP 502 avant une relance réussie : cette observation est ponctuelle, non une preuve de disponibilité continue.
- Cette sonde ne vérifie pas le login, les migrations réellement appliquées, Stripe, SMTP ou l'image/digest déployé dans Coolify. Le contrôle réseau direct depuis le bac à sable ne résout pas le DNS; seule la sortie du runner GitHub est revendiquée.
- Coolify : pas d'intégration ni d'onglet disponible. Opérateur requis pour relever le nom de l'app, l'image/digest, le SHA réellement déployé, l'ID/état du déploiement, les journaux proxy/app autour du 502 et la politique auto-deploy. Après fusion explicitement autorisée, déployer uniquement le SHA approuvé si nécessaire et obtenir `releaseShaVerified:true`.
- PostgreSQL de production : aucune connexion depuis cette session. Opérateur requis pour fournir le registre réel 001–060, le contrôle read-only du rôle runtime et la preuve de backup chiffré + restauration isolée. Aucune migration ni modification de privilèges effectuée.
- Google Drive : `DISABLED_BY_ADMIN / NOT_AVAILABLE / installed=false`; aucune lecture, écriture ou synchronisation Drive.
- Prochaine action OWNER/Matt : revue humaine et décision explicite sur la PR consolidée #303 (porte le correctif de #304 et le WORKLOG de #302), après confirmation de la politique auto-deploy par l'opérateur. Les décisions #286 (récurrence), #291 (consentement/session Checkout/remplacement/révocation/états incertains), #296 (privilèges distincts des gardes 044 et 034) restent séparées. OWNER+MFA/récupération, E2E authentifié, accessibilité et revue fiscale/légale/Loi 25 restent obligatoires.
- Aucun email, achat, paiement, remboursement, émission de facture, appel Stripe réel, SMTP, migration, changement de privilèges, déploiement ou merge n'a été exécuté. **NO-GO 100% LIVE** tant que ces preuves et décisions ne sont pas fournies.


## Revalidation continue — 11 décembre 2026 (après commit documentaire #303)

- `main` inchangé : `50b63fa011b26bb1eb5341653ce8b1aaafecad03`; quatre workflows push main récents en succès.
- #303 ouverte, non fusionnée, non-draft, mergeable; tête actuelle `bc9b79466e6baace10f921eae65345529847554f`; CI 5/5 workflows success sur cette tête. Le job public LIVE est skipped sur PR.
- PR de chevauchement : #302 et #304 restent ouvertes/non fusionnées/mergeable; chacune a 5/5 workflows PR en succès. #286, #301, #291 et #296 ont chacune quatre workflows PR en succès; #301 est empilée sur #286, #291 a une base ancienne, #296 base ancienne et `mergeable=false`. Ces workflows n'annulent pas les revues OWNER ni décisions métier/SQL.
- Dernière preuve publique vérifiable : [run 48723600140, job 150184130974](https://github.com/takatakca/Facturations/actions/runs/48723600140), `checkedAt=2026-12-11T17:57:39.295Z`, HTTP 200 sur /health et /ready, `ok:true`, TLS trusted, build full SHA `50b63fa...` égal à main. `releaseShaVerified=false` car le workflow schedule présent sur main n'injecte pas `FACTURATIONS_EXPECTED_SHA`.
- Une nouvelle demande de rerun du job GET-only a retourné une acceptation côté API, mais la lecture GitHub renvoie toujours le même job ID, les mêmes logs et l'ancien timestamp. Donc aucun nouveau résultat de sonde n'est attesté par cette reprise. Les tentatives directes depuis le bac à sable échouent par DNS `Could not resolve host`; le web viewer ne peut pas ouvrir les routes. Seule la sortie horodatée du runner est citée.
- Google Drive reste `DISABLED_BY_ADMIN / NOT_AVAILABLE / installed=false` : aucune lecture, écriture ou synchronisation. Aucune intégration/onglet Coolify ni accès à la DB de production.
- Prochaines étapes : OWNER/Matt doit faire une revue humaine et une décision explicite de merge sur #303 après confirmation par l'opérateur de la politique auto-deploy; opérateur Coolify fournit image/digest/SHA/deploy/logs et preuve stricte `releaseShaVerified:true` après release autorisée; opérateur DB fournit registre réel 001–060, contrôle du rôle runtime, backup chiffré et restauration isolée. OWNER/Matt doit encore statuer sur #286/#291/#296 et compléter OWNER+MFA/récupération, E2E réel, accessibilité et validation fiscale/légale/Loi 25.
- Aucun email, achat, paiement, remboursement, facture, Stripe réel, SMTP, migration, privilège, déploiement ou merge n'a été exécuté. **NO-GO 100% LIVE** jusqu'à obtention des preuves et décisions.
