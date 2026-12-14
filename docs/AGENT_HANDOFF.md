## REPRISE LIVE — 14 décembre 2026, mise à jour après vérification de 17:51:44Z

**NON FINALISÉ / NOT FULLY LIVE-CERTIFIED.**

### Vérité GitHub / CI
- Dépôt `takatakca/Facturations`; `main` protégée et SHA `f5d6f0302686dcbcd67dbb57a150359bf9735703`, arbre 542 entrées.
- Checks push exact-main les plus récents : Node20/22, Chromium editor, MFA/PostgreSQL isolé, runtime DB least-privilege — tous SUCCESS. Runs : 49366429753, 49366429172, 49366429349, 49366429444.
- PR #316 (notes) OPEN/DRAFT HEAD `51148e9520cb031741248cbd39e2269417f168cb`, 4/4 PR + 4/4 push SUCCESS. #318 (RLS prep) OPEN/DRAFT `482399481e204dd3cf07bad2ac0ddac37df9c59d`, 4/4 + 4/4. #314 diagnostics OPEN/DRAFT `c2ffa719ba15796b3f3b3f7953babab8ad736fd4`, 6/6 PR + 4/4 push. #315 calculations `30c0636624b2a662d352d6bf4514830271b1bc1a`, 4/4 + 4/4. #317 bank-credit tests `0ab8820eb3b97274ad3bc91cc0d703df6a13581a`, 4/4 + 4/4. Aucun merge n'est fait dans cette relève.
- Ruleset #24082056 actif; required PR + checks + conversations résolues, aucun bypass; approbation requise = 0 (décision Matt encore ouverte).

### Statut public — distinguer incident 503 et état actuel
- [Run 49207464800 / job 151878926882](https://github.com/takatakca/Facturations/actions/runs/49207464800/job/151878926882) est la vérification planifiée GET-only la plus récente relevée ici, horodatée `2026-12-14T17:51:44.384Z`. `/health` et `/ready` HTTP 200, `ok=true`, TLS approuvé/certificat jusqu'au 2027-03-06, SHA annoncé par les deux routes = main complète `f5d6f0302686dcbcd67dbb57a150359bf9735703`, `releaseShaVerified=true`, `live=true`.
- Diagnostic antérieur #314 [49290516354/job 151656446079](https://github.com/takatakca/Facturations/actions/runs/49290516354/job/151656446079) : à `12:53:31.317Z`, /health et /ready renvoyaient 503 HTML `HOSTING_SITE_NOT_AVAILABLE`, TLS valide, aucun service/build exposé. Un autre job de probe main a échoué HTTP_503 à 13:19Z. Le run de 17:51Z est postérieur et SUCCESS; la cause de la panne transitoire demeure non identifiée.
- Depuis l'environnement courant, les requêtes directes /health et /ready ont échoué par résolution DNS locale; le navigateur Web ne rend pas l'hôte accessible. N'inverser ni invalider la preuve positive du runner, ni prétendre avoir reproduit la requête depuis cet environnement.

### Ce qui bloque la certification globale
- Issue #184 P0 reste OPEN. Coolify/DB dédiés sont non accessibles à la session; aucun relevé opérateur de la ressource, image/digest, Host/SNI, maintenance/fallback, conteneur/healthcheck, port/proxy ou logs redacted.
- Migration lock du dépôt = 001–060; registre réel PG et statut d'application 60/60 inconnus. Grants runtime de production, rôles, vues/objets, backup chiffré/restauration isolée, OWNER/MFA, isolation inter-tenant et émission native/PDF sous rôle runtime restent non vérifiés.
- Issue #182 P0 Drive/Git/DB toujours OPEN; Drive `DISABLED_BY_ADMIN / NOT_AVAILABLE / installed=false`, pas de note Drive lue ni synchronisée. #187 P1 reçus/dépenses OPEN.
- PR #318 = préparation; pas de `ENABLE ROW LEVEL SECURITY` ni de politiques activées; couverture incomplète, vues summary non invoker-safe à la dernière lecture.
- Documentation de main reste périmée (README migrations 001–045; DEPLOYMENT 0/46 / diagnostic ancien). Revoir les documents seulement dans les PR documentation validées; ne pas modifier main directement.
- Garde statique a11y/CSP ne vaut pas audit WCAG complet; pas de mesure runtime performance/Lighthouse, ni certification SEO/crawlability (robots/sitemap non repérés dans l'arbre).

### Prochaine décision de Matt / opérateur
1. Autoriser un opérateur à transmettre les éléments **READ-ONLY expurgés** Coolify + DB dédiée : identité/état de ressource, image/digest/SHA, Host/SNI, Maintenance/fallback, port 3000/proxy, healthcheck/logs; ledger 001–060, rôles/grants, vues, backup chiffré et restauration isolée.
2. Décider si main doit requérir ≥1 approbation indépendante avant fusion, puisque le ruleset actif est configuré à zéro approbation obligatoire.
3. Aucun choix de rail Interac/banque/Stripe, aucun paiement/remboursement, émission ou email ne découle de la CI ou du check HTTP. Ces gestes nécessiteraient décision distincte et explicite.

**Restrictions :** aucune écriture production/DB, migration, secret/PII, Coolify write, DNS, merge, déploiement, restart, suppression, achat, facture/commande/paiement/remboursement, email ou brouillon email. Ne pas confondre HTTP 200 ponctuel avec certification 100% LIVE.

# Facturations — Relève entre agents

## REPRISE LIVE — 14 décembre 2026 (prioritaire sur les états historiques ci-dessous)

- **Dépôt / branche** : `takatakca/Facturations`, `main` au SHA `f5d6f0302686dcbcd67dbb57a150359bf9735703` (commit de merge #301). Source de vérité pour les branches de PR : champs `head_sha` relus sur chaque PR; ne jamais réutiliser un verdict CI d'un SHA précédent.
- **Schéma source** : le dépôt verrouille 60 migrations (001–060). Le ledger PostgreSQL de production et l'application réelle de ces migrations sont NON VÉRIFIÉS; ne pas traduire « 60 fichiers présents » par « 60 migrations appliquées ».
- **CI main** : les quatre workflows push les plus récents observés sont SUCCESS : runs `49231817591` (Node 20/22), `49231817595` (Chromium), `49231817598` (MFA/PostgreSQL isolé), `49231817652` (runtime least-privilege). CI ne prouve pas le déploiement.
- **Preuve HTTPS publique — échec actuel** : workflow programmé `49207464800`, job `151471954048`, terminé FAILURE le 14 décembre à `07:34:24Z`; journal exact : `PUBLIC_PRODUCTION_HTTPS_PROOF_FAIL=HTTP_503`. L'étape échoue après la vérification de certificat/TLS. Le script exécuté sur main ne publie pas quelle route (`/health` ou `/ready`) a échoué ni si le 503 vient du proxy ou de l'application. Aucun SHA servi n'est ainsi attesté.
- **Accès externe** : les GET via le navigateur de cette session n'ont pas fourni de réponse; le curl local a échoué `curl: (6) Could not resolve host`. Ce dernier résultat ne prouve pas un défaut DNS mondial; les runners GitHub ont résolu l'hôte et validé TLS avant leur HTTP 503. Aucun accès Coolify ni connexion à la base de production disponibles ici.
- **PR de diagnostic** : [#314](https://github.com/takatakca/Facturations/pull/314), OPEN/DRAFT, HEAD `de45978dfd1b6919c9f3036bbc6dad6dd9390ce6`; workflows de PR terminés avec succès, mais job de preuve publique SKIPPED sur `pull_request`. Son diagnostic de route nécessite un run autorisé hors PR; ne pas déclarer que le 503 est résolu.
- **PR de notes** : [#316](https://github.com/takatakca/Facturations/pull/316), OPEN/DRAFT sur `docs/facturations-interac-live-audit-20261214`. Le HEAD documentaire `b6d04a443f3c4c3c455858cb5d7ccfd0f55b42b5` a terminé **8/8 SUCCESS** (4 PR + 4 push, voir `WORKLOG.md`). Les cycles 2–5 sont publiés et relus dans les commentaires #316; le cycle 6 et l'inventaire des blocages sont consignés et relus dans issue #184. La présente réconciliation crée un nouveau HEAD : relire `head_sha` et suivre les 8 workflows exact-head avant toute décision. Garder OPEN/DRAFT; préserver les modifications parallèles et ne pas ouvrir de PR concurrente.
- **Drive** : non synchronisé. Aucun outil Google Drive n'est disponible dans les connecteurs de cette session; le statut consigné dans les notes du projet est `DISABLED_BY_ADMIN / NOT_AVAILABLE / installed=false`. Ne pas prétendre à une lecture ou une écriture Drive.
- **Prochain pas externe exact** : opérateur doit, en lecture seule et sur la seule ressource Facturations, identifier Host/SNI, la route 503, l'origine proxy/application, l'image/digest et SHA du conteneur, l'ID/heure/logs du déploiement Coolify; fournir aussi le registre réel 001–060, la preuve des privilèges runtime, puis les éléments de sauvegarde chiffrée et de restauration isolée. Ne pas redémarrer/redéployer ni exécuter de migration sur le seul constat 503. Après diagnostic, faire un run public strict sur le SHA autorisé. Le propriétaire/opérateur devra ensuite valider OWNER+MFA, parcours E2E, fiscalité/Loi 25 et accessibilité en staging.
- **Restrictions confirmées** : aucun merge, aucun marquage Ready, aucun déploiement/restart, aucune migration ou écriture DB réelle, aucun secret/DNS, aucun appel fournisseur, facture, paiement, remboursement, achat, courriel ou commande. Facturations uniquement; ne pas toucher aux autres projets.
- Les lignes d'état datées du 6 décembre qui suivent sont historiques et ne décrivent plus le HEAD ou le statut LIVE courant.

---

## ÉTAT FACTUEL VÉRIFIÉ — 6 décembre 2026, mise à jour après PR #186

- `main` protégée : `6c60095a493a0ae5ef7bd2cf5cc7a625a84ce148`. PR #181 catalogue + migration 047 fusionnée; PR #183 readiness schéma fusionnée; PR #186 précontrôle de justificatifs fusionnée dans ce SHA.
- CI du commit `6c60095a493a0ae5ef7bd2cf5cc7a625a84ce148` : **5/5 contrôles réussis** (Node 20, Node 22, PostgreSQL/runtime privileges, Chromium et MFA/PostgreSQL). Cette CI ne prouve pas un déploiement.
- Le dépôt contient **47 migrations verrouillées** (001–047). Aucun accès opérateur Coolify, aucune sauvegarde/restauration de la base de production et aucun ledger PostgreSQL réel vérifiés dans cette session. `ops:prepare-db` n'a pas été exécuté.
- Le contrôle `/ready` exige maintenant les tables client et catalogue et les permissions runtime. Un 503 tant que le schéma requis manque est volontaire.
- **LIVE non prouvé** : aucun SHA déployé, certificat TLS public, HTTP 200 `/health` + `/ready`, MFA OWNER réel ou parcours de production vérifié. Le moteur Stripe actuel reçoit des preuves webhook signées; il ne crée pas encore de Checkout autonome.
- [Issue #182](https://github.com/takatakca/Facturations/issues/182) demeure le suivi de réconciliation des lots Codex natifs/SMTP avec la migration 047 existante. Ne jamais réécrire 047.
- [Issue #184](https://github.com/takatakca/Facturations/issues/184) contient la checklist des preuves opérateur LIVE. [Issue #187](https://github.com/takatakca/Facturations/issues/187) suit le vrai parcours privé de reçus/dépenses/rapprochement; PR #186 n'en est que le précontrôle de fichier.
- **Concurrent : FreshBooks Canada**. Revue officielle consignée dans [COMPETITOR_REVIEW_FRESHBOOKS_2026-12-06.md](COMPETITOR_REVIEW_FRESHBOOKS_2026-12-06.md). Écarts majeurs : émission native + SMTP, reçus stockés/OCR, dépenses, rapprochement, comptabilité double entrée, factures récurrentes/rappels, propositions et suivi de projets.
- Directive Matt : LIVE seulement; aucun achat, paiement, remboursement, émission ou envoi externe sans son « oui » explicite pour chaque item. Aucune opération de ce type ni migration de production n'a été effectuée. Ne pas toucher TAKATAK-V1.
- Le dossier Drive de relève reste : [note de suivi](https://docs.google.com/document/d/1zp7-QT51to9iJx4zK0TeJh-lO3rVI7uWspXQZdvyUX8/edit). Les patchs Drive natifs/SMTP ne sont pas fusionnés ni exécutables tels quels avant résolution #182.

## Reprise 2026-12-06 — PR #181 fusionnée et readiness avant migrations

- [PR #181](https://github.com/takatakca/Facturations/pull/181) **fusionnée**. Le SHA vérifié de `main` immédiatement après fusion est `950baeb458308c4addd02f190439ba181e59a3b3` et le verrou contient 47 migrations, `047_product_catalog.sql`. Le commit fusionné a lancé ses workflows CI, dont le verdict final doit être relu sur ce SHA. **Aucune migration 047 exécutée en production**; le badge GitHub n'est pas preuve de serveur LIVE.
- **Nouvelle branche** `fix/readiness-requires-invoicing-schema-20261206` : le diagnostic actuel montre que `/ready` vérifiait seulement `SELECT 1`, donc une base non migrée pouvait être déclarée opérationnelle. `src/readiness-probe.js` vérifie maintenant les tables `invoice_customers`, `facturations_catalog_products` et `facturations_catalog_product_events` par une requête `LIMIT 0` **sans lire les données**. Si une table ou permission manque, `/ready` renvoie 503. Le drainage SIGTERM reste prioritaire.
- Tests dans `tests/readiness-probe.test.js` : refus des erreurs PostgreSQL `42P01` et `42501`, refus d'un ping invalide, fermeture pendant les deux étapes. Vérifier les suites Node 20/22, Chromium et PostgreSQL sur le HEAD de la PR qui suivra.
- **Attention opérationnelle** : le nouveau /ready reste volontairement NON PRÊT sur un déploiement sans migration 047. Si Coolify refuse l'accès au terminal d'un conteneur unhealthy, opérer les migrations **dans une console administrative dédiée** avec sauvegarde/contrôle du DB/URL, jamais désactiver les gardes.
- [Issue #182](https://github.com/takatakca/Facturations/issues/182) suit la collision 047 de la recette native/SMTP issue de Drive. Ne pas écraser la migration 047 fusionnée.
- **Règle inchangée** : LIVE seulement, aucun achat ni envoi externe / opération financière sans oui de Matt pour chaque item. Pas de connecteur Coolify dans cette session, pas de preuve HTTPS publique ni Stripe live, aucune action client exécutée.
- Drive : [relève mise à jour](https://docs.google.com/document/d/1zp7-QT51to9iJx4zK0TeJh-lO3rVI7uWspXQZdvyUX8/edit). Toute preuve future doit porter le SHA réellement déployé et les résultats des routes réelles.


## Point de reprise du 6 décembre 2026 — GPT-6 / Facturations

- **GitHub**, au début de la reprise : `main` protégée `e3e783d3aa832a8ca701867eb3f330ed920ef2c8`, une PR ouverte, [#181](https://github.com/takatakca/Facturations/pull/181), HEAD `6ca0f9649637f5172fa9a4d8681a3e5f68c97033`. **10 contrôles CI success, 0 failure**, contrôle Cursor neutre; revue `claude[bot]` COMMENTED indiquant qu'aucune revue de fond n'a eu lieu faute de budget. Le statut « CI verte » ne vaut ni revue indépendante ni preuve LIVE.
- **Drive** : [note de relève initiale, réconciliée en ajout](https://docs.google.com/document/d/1zp7-QT51to9iJx4zK0TeJh-lO3rVI7uWspXQZdvyUX8/edit) ; ancienne note du 28 octobre explicitement historique. La décision du 4 décembre abandonne Wave. Le [lot 3 SMTP en recette](https://docs.google.com/document/d/1D--R3YQjMaWg0LnogKu_OKWQW2tRpO3H5fL2K6dt17M/edit) attend son intégration; **ne pas l'envoyer ni exécuter**.
- **Collision de migrations** : PR #181 introduit `047_product_catalog.sql`, le lot 1 Codex de Drive réclame également `047` et ses lots 2/3 ciblent `048/049`. Voir [coordination explicite](MIGRATION_SEQUENCE_COORDINATION_2026-12-06.md). Le correctif des verrous a déjà été fusionné par PR #180; déterminer ce qui reste réellement du lot 1 avant tout portage. Les versions historiques verrouillées ne se modifient pas silencieusement.
- **HTTPS réel** : `curl` strict vers `https://facturations.bolon.ca/health` et `/ready` a échoué sur la résolution DNS depuis le conteneur de cet agent (`curl: (6)`), et le navigateur de recherche n'a pas obtenu de réponse. **Aucun 200 ni certificat TLS valide ni SHA déployé n'est démontré**, sans conclure à une panne globale.
- **Blocage opérateur** : pas d'accès connecté à Coolify; impossible de lire ou définir `FACTURATIONS_BUSINESS_ID`, voir le ledger de la DB réelle, exécuter `ops:prepare-db`, démarrer le service, confirmer le compte Stripe LIVE ou l'authentification propriétaire. Aucune action sur les comptes externes.
- **Règle propriétaire ferme** : **aucun achat ni aucun envoi externe sans « oui » de Matt, par item**; LIVE seulement. La fusion de code ne vaut pas autorisation d'envoyer une facture ni de débiter un client. Aucune facture, transaction, email, relance, publication externe ni achat effectué dans cette reprise.
- **Prochaine action** : relire le nouveau HEAD après les mises à jour de documentation, confirmer la CI de #181; fusion si les règles GitHub et la revue technique le permettent, puis traiter les lots concurrents dans une nouvelle branche et les tâches purement internes. Pour la production, exiger séparément accès Coolify, PostgreSQL dédié, sauvegarde et preuve HTTPS vérifiée; ne pas inventer le « LIVE ».


## Catalogue privé des produits et services — branche de développement du 5 décembre 2026

La base historique de Facturations n'avait pas de fiches de produits/services persistées; les articles et les taxes étaient saisis indépendamment dans chaque brouillon. Cette branche ajoute une **fonction interne et autonome** (sans Wave et sans Stripe) :

- `db/047_product_catalog.sql` + verrou d'intégrité `migration-integrity-lock.json` : table `facturations_catalog_products` avec `business_id`, `sku` unique par entreprise, prix CAD en centimes, codes TPS/TVQ explicitement choisis, révision optimiste, état actif/inactif; journal `facturations_catalog_product_events` immuable. Les 46 premières migrations restent inchangées.
- `src/product-catalog-store.js` : lecture et écriture réservées à une **session OWNER vivante et confirmée par PostgreSQL**, recherche toujours conditionnée par `business_id`, changements et audit transactionnels, refus de SKU déjà utilisé et de révision dépassée.
- `src/browser-product-catalog.js` : pages FR/EN `/internal/products` (liste de 100 + création/édition), cache interdit, contrôle d'origine, cookie de session, CSRF HMAC, formulaire UTF-8 limité; **aucune facturation déclenchée**.
- `app.js` et `src/dashboard-view.js` : navigation réservée au propriétaire; `ops/runtime-db-grants.sql` et `scripts/verify-runtime-db-privileges.js` : droits stricts d'un rôle runtime sans DELETE ni modification des historiques.
- `tests/product-catalog.test.js` et `tests/product-catalog.integration.test.js` : validation de prix, taxes, échappement HTML, isolation locataire, session révoquée, audit, concurrence et unicité.

**Important :** les codes de taxe sont des choix explicites TPS (5 %) et TVQ (9,975 %) et ne décident pas automatiquement du caractère taxable d'une vente. Le catalogue ne modifie pas les brouillons immuables existants, et l'application ne dispose pas encore d'un mécanisme de conversion automatique produit → ligne de facture. Aucune migration réelle ou facture de client n'a été exécutée depuis cette session. Une fois la PR examinée et les tests verts, l'opérateur appliquera la migration **047** exclusivement à la base Facturations dédiée, après sauvegarde et contrôle des privilèges.


## Reprise du 2026-12-05 — GPT-6 : production autonome et preuve HTTPS

- **Dernière tâche GitHub vérifiée avant nouvelle branche :** [PR #178](https://github.com/takatakca/Facturations/pull/178), fusionnée; `main` protégé `608b9c0ddf8ae48405c7021601d0555aed6bc077`; 4 workflows principaux `success`, aucune PR ouverte au contrôle. Nouvelle branche de travail `ops/production-https-proof-20261205`; lire son HEAD GitHub après chaque push.
- **Tâche en cours :** produire une vérification HTTPS publique fiable et actualiser la documentation périmée qui bloque encore l'app sur `WAVE_BUSINESS_ID`, désormais remplacé par `FACTURATIONS_BUSINESS_ID` indépendant. Fichiers : `scripts/verify-public-production.js`, `tests/verify-public-production.test.js`, `.github/workflows/production-readonly-proof.yml`, `package.json`, `docs/PRODUCTION_STARTUP_NO_WAVE.md`, les cinq documents de suivi et `WORKLOG.md`.
- **Actions réellement réalisées :** lecture `AGENTS.md`, PR/commits/Actions et code `src/config.js`, `app.js`, `ops:prepare-db`, migrations 001-046, signalements Coolify, Stripe. Ajout d'un contrôle public strict `GET /health` + `GET /ready` avec validation TLS et JSON, sans données client ni secrets; tests négatifs 301/503/TLS/non-ready et workflow exécutable sur PR/manual/schedule.
- **Preuves en attente :** tests CI du dernier HEAD de la branche et exécution du workflow public depuis GitHub; aucun HTTP 200/certificat externe ni SHA réellement déployé vérifié avant ces contrôles. Résolution DNS échouée dans cet environnement : ce n'est pas une preuve de panne du serveur.
- **Blocage opérateur :** pas de connecteur Coolify disponible; aucune variable ajoutée, aucune migration exécutée, aucun redéploiement, aucun remboursement, émission ou débit Stripe réel. `0/46` était un diagnostic au 2 décembre, pas une mesure récente. Ne pas contourner les contrôles d'identité/fiscalité/paiement.
- **Accès nécessaires :** ressource Coolify **Facturations uniquement**, secrets en environnement privé, rôle PostgreSQL de migration distinct du rôle runtime, sauvegarde/restore, identité stable et authentification propriétaire/MFA. Aucun secret ne doit être placé dans GitHub.
- **Prochaine action exacte :** ouvrir PR de la branche, vérifier `npm run check` / `npm test` et le résultat séparé du workflow public; corriger tout échec de code; revue/fusion normale; opérateur Coolify configure `FACTURATIONS_BUSINESS_ID`, exécute `ops:prepare-db` après contrôles, puis atteste `/health` et `/ready`, user flows et SHA déployé. Continuer le développement catalogue/Stripe sans faux live.
- **Décision ferme :** Wave est abandonné selon `docs/SPEC-PARITE-WAVE.md`. Les paragraphes d'octobre/du 2 décembre plus bas sont historiques.


## Reprise du 2026-12-03 — claude (session 01KBGh1v)

- **Avant :** `main` `467ff32`, 0 PR ouverte; site `503` (variables Coolify toujours absentes).
- **Fait :** ré-intégration du correctif de la PR #165. Sur `main`, `readJson` restait en attente si le client coupait la connexion en plein envoi (reproduit); le nouveau lecteur `src/http-json-body.js` rejette, refuse les `Content-Length` invalides et ferme la connexion sur 413.
- **Reste :** uniquement les gestes du propriétaire de `FINALISATION.md` (items 10–12, 14, 16–17, 21–26).
— signé : claude (session 01KBGh1v) @ Claude Code cloud · 2026-12-03

## Reprise du 2026-12-02 — claude (session 01KBGh1v), branche `claude/compassionate-dijkstra-kmyerl`

- **État lu avant :** `main` `d74fb98`, aucune PR ouverte; #158, #159, #160 fusionnées; #165 et #171 fermées sans fusion. `facturations.bolon.ca` → serveur Coolify, `503 Site not available`, certificat auto-signé (constaté en direct).
- **Cause trouvée :** sans `WAVE_BUSINESS_ID`, `loadConfig` refuse de démarrer en production → boucle de redémarrage → pas de Terminal → migrations 0/46.
- **Fait sur la branche :** ré-intégration du correctif d'arrêt de #171; journal de démarrage qui nomme les variables manquantes; guide Coolify (boucle, 001–046); `docs/FINALISATION.md` (fait / bloqué / propriétaire); skills TAKATAK sous `docs/taktak-skills/`.
- **[PÉRIMÉ depuis la décision du 2026-12-04/05 et la PR #178 : ne plus poser `WAVE_BUSINESS_ID` ; la variable attendue est `FACTURATIONS_BUSINESS_ID`.]**
- **Prochaine action exacte (historique) :** le propriétaire pose `WAVE_BUSINESS_ID` et les variables de `docs/FINALISATION.md` (items 10–12) dans Coolify, *Redeploy*, puis migrations approuvées (item 14). Ensuite reprendre FINALISATION à l'item 15.
— signé : claude (session 01KBGh1v) @ Claude Code cloud · 2026-12-02

**Actualisé : 2026-10-28**. Pour éviter une référence circulaire, le dernier commit de **la branche en cours** doit toujours être relu depuis GitHub (`git rev-parse HEAD` ou API); le SHA ci-dessous est le dernier commit de **code vérifié de la session précédente**, pas une assertion sur la tête de cette PR documentaire.

## Reprise GPT-6 du 28 octobre 2026 — vérification GitHub + Drive et nouveau correctif

- **Source GitHub :** `takatakca/Facturations`, branche `main` toujours protégée au SHA `995d5cbb6296fca5ea852985c2cb9c4e4d89f2d3`. `AGENTS.md` relu. Le présent fichier et les quatre autres docs de relève se trouvent sur la branche de [PR #166](https://github.com/takatakca/Facturations/pull/166), pas encore sur `main`. Le HEAD #166 vérifié avant les nouvelles écritures est `9d5ebe1284b1770cdce7156130d993b1471e61c6` (10/10 checks GitHub Actions réussis).
- **Note Drive distincte créée et vérifiée :** [Facturations — Relève agents du 28 octobre](https://docs.google.com/document/d/1zp7-QT51to9iJx4zK0TeJh-lO3rVI7uWspXQZdvyUX8/edit), basée sur l'addendum Drive « HANDOFF addendum — what connects to what » du 27 octobre. Celui-ci confirme la séparation Facturations B2B/Wave et Food Hub/ON2GO/Clover/QCMEV : **aucun branchement interproduits inventé**.
- **Dernière tâche de code poussée :** [PR #171](https://github.com/takatakca/Facturations/pull/171), branche `fix/shutdown-db-cleanup-on-http-error-20261016`, HEAD **`efbe5236ca9289f7e49e497e99a0f61cea2fe7fc`**. Dans `src/graceful-shutdown.js`, `readinessProbe.markDraining()` peut lancer une exception : auparavant l'arrêt quittait le flux avant `server.close()` et `pool.end()`, ce qui risquait aussi de produire un rejet non observé du gestionnaire SIGTERM/SIGINT. La fermeture HTTP/DB est désormais poursuivie malgré cette défaillance; `exitCode=1`.
- **Fichiers réellement modifiés :** `src/graceful-shutdown.js`, `tests/graceful-shutdown.test.js` (test de régression du hook qui lance une exception), `docs/final-go-live-runbook.md`; les cinq fichiers de relève sont actualisés séparément sur #166.
- **Vérifications exécutées :** API GitHub pour `main`, branches/PR, `AGENTS.md`, cinq docs et Actions; #171 ancien SHA `9d1e1615239efdbd3ac62e80d095c7de9095478b` = 10/10 checks success; #166 SHA antérieur `9d5ebe1284b1770cdce7156130d993b1471e61c6` = 10/10. Le **nouveau SHA #171** `efbe5236ca9289f7e49e497e99a0f61cea2fe7fc` a **10/10 contrôles GitHub Actions `success`, aucun échec**, avec les tests Node 20/22, Chrome et privilèges DB. Ce verdict ne démontre pas un staging réel ni une revue humaine. Aucune preuve de tests directs sur hébergement ou sur fournisseur.
- **Statut réel déploiement :** **NON VÉRIFIÉ / NON AUTORISÉ**. `facturations.bolon.ca` n'a pas de staging isolé HTTPS/PostgreSQL dédié attesté, aucune migration ni émission Wave, email client, Stripe, remboursement ou publication effectuée. Aucun accès ni secret ajouté.
- **Blocages / permissions :** revues humaines indépendantes `takatakmtl` de #164, #166 et #171 non approuvées; #166 est empilée sur #164; décision d'hébergement MochaHost/Coolify, backup/restore, conformité fiscale et fournisseurs réels non homologués.
- **Prochaine action exacte :** CI 10/10 vérifiée sur `efbe5236ca9289f7e49e497e99a0f61cea2fe7fc`; obtenir la revue indépendante de #164 et sa fusion autorisée, retargeter #166 vers `main` puis valider sa CI et sa revue; traiter #171 et les autres PR une par une. Pour le staging, suivre la PR #159 et le GO/NO-GO avec preuves réelles. Le SHA HEAD de **la branche documentaire** change après chaque écriture : relire GitHub plutôt que le présumer.

## Reprise du 16 octobre 2026 — délai d'arrêt borné

- **Dernier correctif applicatif poussé** : [PR #171](https://github.com/takatakca/Facturations/pull/171), branche `fix/shutdown-db-cleanup-on-http-error-20261016`, HEAD **`9d1e1615239efdbd3ac62e80d095c7de9095478b`**. Le SHA précédent `1cbf7735fbc3b43a28a77a23a9776ffbda3c99fd` a passé 10/10 checks, mais ces checks ne valident pas automatiquement le nouveau HEAD.
- **Problème identifié** : l'ancien timer d'arrêt forçait les connexions HTTP mais ne dénouait pas la promesse `shutdown()` lorsque `server.close(callback)` ou `pool.end()` restait suspendu. Une exception de `server.closeAllConnections()` pouvait aussi échapper au callback du timer.
- **Fichiers modifiés de #171** : `src/graceful-shutdown.js` fait concourir chaque fermeture avec la même promesse de délai, tente toujours le nettoyage DB et signale l'expiration avec `exitCode=1`; `tests/graceful-shutdown.test.js` couvre les hangs HTTP/DB avec minuterie contrôlée; `docs/final-go-live-runbook.md` rend cette preuve obligatoire au staging.
- **Vérifications réellement exécutées** : lecture `AGENTS.md`, cinq documents de relève, PR/issues et dernier SHA de `main` (`995d5cbb6296fca5ea852985c2cb9c4e4d89f2d3`, protégé); revue des diffs du code, tests et guide; commits/push GitHub. Sur le HEAD final `9d1e1615239efdbd3ac62e80d095c7de9095478b`, **10/10 jobs GitHub Actions `success`**, aucun échec (Node 20/22, Chromium, MFA/PostgreSQL et least privilege). Aucun test exécuté contre une base ou un domaine réel.
- **Statut de déploiement** : non déployé, non homologué. Aucun client réel, aucune émission Wave, remise email, charge Stripe ou remboursement. L'accès à un staging Facturations dédié (HTTPS, PostgreSQL, rôle runtime, backup/restore) n'est pas confirmé.
- **Blocages** : les PR #164, #166 et #171 restent soumises à une revue indépendante `takatakmtl`; les comptes fournisseurs, la fiscalité et la mise en service ont leurs propres gates.
- **Prochaine action exacte** : CI 10/10 réussie sur le SHA `9d1e1615239efdbd3ac62e80d095c7de9095478b`; demander la revue humaine indépendante de #171; finaliser la revue de #164 puis retargeter #166 sur `main`. Les tests de staging réel restent NO-GO.

## Reprise du 16 octobre 2026 — fermeture HTTP et PostgreSQL

- **Dépôt :** `takatakca/Facturations`; `main` protégée inchangée au SHA `995d5cbb6296fca5ea852985c2cb9c4e4d89f2d3`. Les PR #164 et #166 restent ouvertes et attendent une revue indépendante; le HEAD précédent de #166 `140c9c87938f53e0b07365fdd054618e7622d121` avait **10/10 checks `success`**.
- **Dernière tâche de code poussée :** [PR #171](https://github.com/takatakca/Facturations/pull/171), branche `fix/shutdown-db-cleanup-on-http-error-20261016`, **HEAD actuel `1cbf7735fbc3b43a28a77a23a9776ffbda3c99fd`** (SHA initial `897137b19bf95f82e81247127a79c9014cbee95c`, CI initiale 10/10).
- **Anomalie confirmée :** `src/graceful-shutdown.js` sautait `pool.end()` si `server.close()` échouait; le callback `server.close(error)` était ignoré et pouvait entraîner un code de sortie trompeur `0`.
- **Changements sur la PR #171 :** `src/graceful-shutdown.js` gère séparément les échecs HTTP et PostgreSQL; `tests/graceful-shutdown.test.js` couvre callback en erreur, exception synchrone et échec DB; `docs/final-go-live-runbook.md` ajoute les critères de vérification.
- **Vérifications réellement exécutées :** relecture `AGENTS.md`, état GitHub `main` / PR / issues / CI et des cinq docs; comparaison avec #170 et lecture du code actuel; push des trois fichiers; PR créée et revue `takatakmtl` demandée. **CI #171 : 10/10 checks `success` au SHA final `1cbf7735fbc3b43a28a77a23a9776ffbda3c99fd`** (Node 20/22, Chromium, MFA/PostgreSQL, privilèges DB), aucun échec; pas de test local ni de staging allégué.
- **Correctif additionnel sur #171 :** la promesse de fermeture est désormais partagée entre appels concurrents `shutdown()`; un second appel attend la fin du nettoyage SQL au lieu de se terminer immédiatement. Test du chemin différé ajouté dans `tests/graceful-shutdown.test.js`; runbook complété. SHA exact `1cbf7735fbc3b43a28a77a23a9776ffbda3c99fd`; **10/10 contrôles GitHub Actions `success` sur le SHA final**, aucun échec.
- **Blocages :** approbations humaines des PR, HTTPS proxy et base PostgreSQL dédiés non vérifiés, sauvegardes/restauration, fiscalité et fournisseurs réels non homologués. **Déploiement : aucun déploiement réalisé ni vérifié**; aucune facture, Stripe, Wave, email ou base TAKATAK existante utilisée.
- **Prochaine action exacte :** vérifier les 10 checks du SHA `897137b19bf95f82e81247127a79c9014cbee95c`, corriger tout échec sur #171, demander revue humaine; finaliser la revue/fusion #164 avant retarget de #166 et revalider; faire les essais d'arrêt réel sur staging isolé autorisé avant production. Ne pas modifier `main` directement.

## Reprise technique du 2026-10-16 — tâche réellement poussée

- **Dépôt / base :** `takatakca/Facturations`, `main` protégée au SHA `995d5cbb6296fca5ea852985c2cb9c4e4d89f2d3` au contrôle. L'ancienne PR #169 reste ouverte et ses 10/10 checks sur `731faefc5a2ae833d9ab51a3145e282d5a1d6086` sont confirmés. Le HEAD de #166 avant ce relevé était `c9cf734f79d43c08fc4e646e7854a486906ef10e`, 10/10 checks verts.
- **Dernière tâche de code terminée :** [PR #170](https://github.com/takatakca/Facturations/pull/170), branche `fix/readiness-draining-inflight-20261016`, SHA `2fd6251a19deb66bc44ba36c32052f601093d82f`. La vérification `/ready` refuse un résultat PostgreSQL réussi si le serveur entre en mode arrêt pendant la requête; l'ancien code contrôlait l'état uniquement avant `await`.
- **Fichiers modifiés sur la branche #170 :** `src/readiness-probe.js`, `tests/readiness-probe.test.js`, `docs/final-go-live-runbook.md`. Les tests ajoutés déclenchent une requête asynchrone différée, puis `markDraining()`, vérifient le résultat faux et l'absence de requêtes suivantes, et couvrent une exception différée sans fuite.
- **Vérifications exécutées :** lecture `AGENTS.md`, des cinq documents de relève, des PR/issues et Actions via GitHub; diff de #170 vérifiée; revue indépendante demandée à `takatakmtl`. Les GitHub Actions de #170 au SHA exact `2fd6251a19deb66bc44ba36c32052f601093d82f` ont terminé : **10/10 checks `success`**, aucun échec (Node 20/22, Chromium, MFA/PostgreSQL, privilèges runtime). Une réussite CI n'est pas une preuve de staging. Aucun clone ni test local intégré attesté.
- **Statut du déploiement :** non exécuté, non homologué. Aucun accès PostgreSQL réel, aucune facture, émission Wave, email client, paiement ou remboursement.
- **Accès / preuves manquantes :** approbation indépendante GitHub des PR ouvertes, environnement staging Facturations dédié (base, reverse-proxy HTTPS et sauvegarde), validation du GO/NO-GO, attestations des fournisseurs et revue fiscale/comptable.
- **Prochaine action exacte :** la CI de #170 est 10/10 verte au SHA `2fd6251a19deb66bc44ba36c32052f601093d82f` : obtenir revue `takatakmtl` sans contourner la protection de `main`; poursuivre #164 puis #166 dans cet ordre avant de retargeter; n'intégrer les autres PR qu'après leurs revues et validations. Le HEAD de la branche documentaire **change à chaque édition** : le lire via GitHub, ne pas confondre avec le SHA de code #170.

## Dernière tâche terminée

**PR #171 :** nettoyage garanti du pool PostgreSQL même si l'arrêt HTTP échoue, erreurs callback prises en compte, appels `shutdown()` concurrents synchronisés sur une unique promesse de fermeture. HEAD `1cbf7735fbc3b43a28a77a23a9776ffbda3c99fd`; **10/10 contrôles CI `success` sur le HEAD final**. Fichiers : `src/graceful-shutdown.js`, `tests/graceful-shutdown.test.js`, `docs/final-go-live-runbook.md`. Code poussé, **non fusionné**; aucune mise en service.

**Correctifs antérieurs :** #170 HEAD `2fd6251a19deb66bc44ba36c32052f601093d82f` (10/10 CI), et #169 HEAD `731faefc5a2ae833d9ab51a3145e282d5a1d6086` (10/10 CI), tous deux en attente de revue indépendante.

## Travail applicatif supplémentaire poussé

[PR #165](https://github.com/takatakca/Facturations/pull/165), SHA `653c90cda1b8c102f5e0a57f37d17b767d900b10` : lecteur JSON de brouillon avec limites et traitement d'abandon, nouveaux tests; revue indépendante demandée. Vérifier les jobs GitHub Actions du SHA exact, encore en cours lors de la mise à jour.

## Nouvelle tâche terminée en branche indépendante

[PR #167](https://github.com/takatakca/Facturations/pull/167), branche `fix/client-cookie-header-bound-20261014`, commit `16be6d2f7b716dc6ab44975ee8818665ba695ab3` : refuse les en-têtes `Cookie` du portail client dépassant 4096 caractères (même borne que les cookies du personnel). Les tests couvrent le seuil 4096/4097, les doublons, et le rejet HTTP 401 sur liste/détails/PDF sans lecture du store; un cookie valide reste autorisé. Fichiers : `src/client-session-cookie.js`, `tests/client-session-cookie.test.js`, `tests/browser-client-portal.test.js`. CI GitHub Actions **10/10 `success`** au SHA `16be6d2f7b716dc6ab44975ee8818665ba695ab3`; revue `takatakmtl` demandée; toujours **non fusionnée**.

## Travail terminé lors de la reprise du 2026-10-15

- Après relecture de `AGENTS.md`, des PR ouvertes, des issues et de la CI, `main` reste protégé au SHA `995d5cbb6296fca5ea852985c2cb9c4e4d89f2d3`. Les PR #164, #166 et #167 restent en attente de revue humaine `takatakmtl`.
- Vérification du précédent HEAD #166 `21111e9192dbc9eaa5ca213ad880064bce6603d0` : **10/10 checks `success`**.
- [PR #168](https://github.com/takatakca/Facturations/pull/168) indépendante créée contre `main`, branche `fix/staging-evidence-input-guard-20261015`, SHA du dernier correctif poussé `395d133795741ce202a3dd9eab23e10c7b7dc4e5`. Fichiers : `src/staging-readiness-evaluator.js`, `scripts/evaluate-staging-readiness.js`, `tests/staging-readiness-evaluator.test.js`, `tests/staging-evidence-file.test.js` et `docs/staging-go-no-go.md`. Contrôle d'horodatage UTC canonique, fichier JSON privé borné à 65 536 octets et décodage UTF-8 strict; symlinks rejetés. Aucun changement fournisseur, DB ou production.
- Checks #168 déclenchés dans GitHub Actions, résultats finaux à confirmer sur ce SHA; revue demandée à `takatakmtl`.
- Aucun test contre un serveur de production, aucune migration, émission Wave, remise d'email ou paiement réel. Le statut du déploiement est **non homologué/non vérifié**.

## Correction de sécurité en cours de validation — Stripe

- [PR #169](https://github.com/takatakca/Facturations/pull/169) ouverte contre `main` protégé (SHA `995d5cbb6296fca5ea852985c2cb9c4e4d89f2d3`), branche `fix/stripe-test-mode-production-gate-20261015`, dernier commit poussé `731faefc5a2ae833d9ab51a3145e282d5a1d6086` (UTF-8 strict, test et documentation additionnels); premier SHA validé `c54decd8857e7e2e97526139707e328c4baa7758`.
- Anomalie : `NODE_ENV=production` acceptait `FACTURATIONS_STRIPE_ALLOW_TEST_MODE=1`, malgré le caractère staging-only; et `stripeEventScope` acceptait les événements sans `livemode` booléen explicite si l'option était activée.
- Correctif : `src/config.js` bloque cette configuration en production; `src/stripe-payment-webhook.js` ne permet que `livemode === true` ou `livemode === false` avec autorisation staging. Tests de configuration et de portée dans `tests/config.test.js`, `tests/stripe-payment-webhook.test.js`; documentation `docs/stripe-verified-payment-webhook.md`.
- GitHub Actions sur le SHA `c54decd8857e7e2e97526139707e328c4baa7758` : **10/10 contrôles `success`**, zéro échec (tests Node 20/22, navigateur Chromium, MFA/PostgreSQL et privilèges runtime). Revue humaine demandée `takatakmtl`; aucune fusion.
- Correction additionnelle sur la même PR : rejet du JSON Stripe signé contenant de l'UTF-8 malformé avant parsing, avec test HMAC valide sur octets invalides. HEAD `731faefc5a2ae833d9ab51a3145e282d5a1d6086` : **10/10 contrôles GitHub Actions `success` sur le SHA final**, aucun échec (Node 20/22, Chromium, MFA/PostgreSQL, contrôle DB).
- PR #168 au SHA `395d133795741ce202a3dd9eab23e10c7b7dc4e5` et #166 à l'ancien SHA `6a1fcf41bc3359d02c1eefa771763032e6710797` : 10/10 checks chacun lors du dernier contrôle; nouvelles écritures documentaires changent le SHA de #166.
- Aucune migration, mise en ligne, émission Wave, courriel client, charge ni remboursement Stripe. `main` non modifié et staging isolé non attesté.

## Tâche en cours

Faire homologuer les PR #164 et #166 et réintégrer les correctifs Stripe #169 et HTTP #167 sous revue humaine; aucune fusion ni production avant gates. La partie technique du correctif de validation UTF-8 des documents de relève est terminée sur `fix/project-docs-strict-utf8-20261014`, [PR #166](https://github.com/takatakca/Facturations/pull/166) empilée sur [PR #164](https://github.com/takatakca/Facturations/pull/164). La lecture du handoff avec `TextDecoder('utf-8', { fatal: true })` bloque désormais les octets invalides au lieu de les remplacer silencieusement. Le test de régression couvre aussi des caractères FR, ES et chinois valides. Le contrôle rejette désormais les fichiers et répertoires `docs` symboliquement liés, empêchant CI de suivre des chemins extérieurs au checkout.

**Dernier commit technique poussé dans cette branche à la présente mise à jour :** `6e02f7ba3582bd607814902dd931fb6f02b3d416` (tests contre les symlinks); correctif symlink `24f32e95e346e47bc973f468d5e57184a503ba4f`; tests UTF-8 `d7ef397a798e65222f38fba185f869f1925ea3d2`; commit initial du fix `f39cfaf5a2a4f8a1fc7832b3943c2d0572397a78`. Après toute modification de ce document, lire le nouveau SHA HEAD GitHub; une annotation du SHA dans un commit qu'elle modifie ne peut pas être autoréférentielle.

## Références et fichiers

- `main` constaté : `995d5cbb6296fca5ea852985c2cb9c4e4d89f2d3` (protégé).
- Code de #163 : `src/stripe-raw-body.js`, `src/stripe-payment-webhook-route.js`, `tests/stripe-webhook-body.test.js`, `docs/stripe-verified-payment-webhook.md`.
- Correctif UTF-8 de #166 : `scripts/check-project-docs.js`, `tests/project-docs.test.js`, `docs/AGENT_HANDOFF.md`, `docs/TASK_QUEUE.md`, `docs/PROJECT_STATUS.md`.
- Branche de relève (#164) : `docs/PROJECT_STATUS.md`, `docs/TASK_QUEUE.md`, `docs/AGENT_HANDOFF.md`, `docs/DEPLOYMENT.md`, `docs/DECISIONS.md`, `scripts/check-project-docs.js`, `tests/project-docs.test.js`, `package.json`, `.github/workflows/ci.yml`.

## Vérifications réellement exécutées

- #167 SHA `16be6d2f7b716dc6ab44975ee8818665ba695ab3` : GitHub Actions **10/10 success** sur push et PR, comprenant Node 20/22, Chromium, MFA/PostgreSQL et runtime least privilege. Les tests de cookie et les assertions HTTP s'exécutent dans `npm test`.

- CI du commit initial `f39cfaf5a2a4f8a1fc7832b3943c2d0572397a78` : cinq jobs GitHub Actions terminés avec conclusion `success` (Node 20/22, Chromium, MFA/PostgreSQL, least privilege).
- CI de `docs/agent-handoff-ci-20261014` au SHA `2ee146883e5bb301d3a30c6cf24dd6cdce9e2c6e` : les jobs consultés sont `success`.
- Correctifs `d7ef397a798e65222f38fba185f869f1925ea3d2` et `6e02f7ba3582bd607814902dd931fb6f02b3d416` : tests UTF-8 et symlinks; résultats GitHub Actions à examiner sur le **HEAD final**, pas sur un ancien SHA.
- Tentative `git ls-remote https://github.com/takatakca/Facturations.git HEAD` dans le conteneur local : échec DNS `Could not resolve host: github.com` ; ne pas prétendre avoir exécuté les tests complets localement.
- PR #165 au SHA `653c90cda1b8c102f5e0a57f37d17b767d900b10` : 10/10 checks GitHub Actions `success`.

- Lecture du dépôt, de `AGENTS.md`, des documents de release, des PR/issues et des workflows sur GitHub.
- Statuts `main` et PR vérifiés; #163 : 10/10 checks GitHub Actions réussis.
- Tentative de lecture détaillée de la protection de branche : API GitHub **403** (permission absente), mais branche marquée `protected=true`.
- Vérification CI de cette branche : lire les nouveaux runs et consigner le verdict; ne pas supposer `PASS` sans résultat.
- Aucune migration, requête à une base réelle, émission Wave, envoi email ou transaction Stripe n'a été exécuté.
- Le conteneur local ne peut pas cloner `github.com` (DNS indisponible); GitHub Actions reste la source d'exécution CI à vérifier.

## Blocages et autorisations manquantes

- #158, #159, #160, #162, #163 : revue/merge selon règles réelles de GitHub.
- Aucun staging HTTPS + PostgreSQL dédié confirmé. Kit Coolify seulement en PR #159; ne pas considérer le VPS comme connecté.
- Preuves réelles Wave, email, paiement, conformité fiscale, sauvegardes et signature hébergement manquantes.
- Aucune clé/secrète ni donnée de client ne doit figurer dans le dépôt. Les déploiements et opérations financières irréversibles exigent les décisions spécifiques prévues dans `AGENTS.md`.

## Statut de déploiement

**Non déployé / non validé** dans le périmètre consulté. Une CI verte n'est pas une preuve d'installation.

## Prochaine action exacte

1. La [PR #171](https://github.com/takatakca/Facturations/pull/171) a passé **10/10 checks GitHub Actions** sur le SHA `1cbf7735fbc3b43a28a77a23a9776ffbda3c99fd`; attendre la revue indépendante de `takatakmtl` et ne fusionner qu'avec les protections `main`.
2. Obtenir la revue indépendante puis fusion autorisée de [PR #164](https://github.com/takatakca/Facturations/pull/164); retargeter ensuite [PR #166](https://github.com/takatakca/Facturations/pull/166) sur `main`, vérifier la CI et les conflits après l'intégration.
3. Examiner les correctifs #158, #163, #165, #167, #168, #169, #170 et #171, un par un, sans chevauchement ni écrasement des autres agents.
4. Préparer uniquement un staging **isolé et autorisé** en suivant #159 : HTTPS, base PostgreSQL dédiée, rôle DB et sauvegarde/restitution; valider MFA et readiness/drainage sur le SHA réellement servi.
5. Bloquer la production, les émissions Wave, les emails clients, les paiements et remboursements réels jusqu'aux revues spécifiques, à l'homologation fiscale et au GO/NO-GO documenté.

## Historique des prochaines actions précédemment relevées


1. Examiner tous les contrôles GitHub Actions du SHA `395d133795741ce202a3dd9eab23e10c7b7dc4e5` de #168, puis corriger tout échec sans toucher `main` ni au staging réel.
2. Maintenir la demande de revue indépendante de #168 et attendre l'autorisation de fusion conforme à la protection de `main`.
3. #167 est CI verte au SHA `16be6d2f7b716dc6ab44975ee8818665ba695ab3` : attendre la revue indépendante et ne fusionner que selon les protections de `main`. Consulter les jobs du dernier SHA de #166 après cette mise à jour.
4. Vérifier les GitHub Actions du HEAD courant de la PR #166, incluant `npm run check:project-docs`, `npm run check` et `npm test`; corriger les erreurs avec un nouveau SHA.
5. Obtenir une revue indépendante de #164 puis la fusion autorisée sur `main`; retargeter ensuite #166 vers `main` et réexécuter les vérifications exactes.
6. Lire les PR #158 (login réel), #159 (kit staging isolé), #160 (statut d'émission), #163 (Stripe) et #165 (HTTP); ne pas écraser ni dupliquer ces changements. La CI verte ne remplace pas leurs revues.
7. Ne tenter aucun déploiement ou fournisseur réel sans les gates TLS, staging dédié, fiscalité, revues, privilèges et GO/NO-GO validés.


## Update 2026-12-09 — recurring invoice persistence

Main verified at `963b8946165e0e5921bc20332bc18cdf7360e7c5`; PR #229 merged, PR #227 merged, main check-runs 10/10 success. PR #230 remains open and docs-only. Reusable receipts/expenses, bank CSV import/reconciliation and double-entry GL are now integrated in main (migrations 053–056 in source; production application not verified).

A new isolated branch `feat/recurring-invoice-persistence-20261209` proposes migration 057 and an OWNER-only PostgreSQL store for recurring templates, append-only approval/pause/stop events, immutable hashed snapshots, and idempotent scheduled invoice drafts. This work does not issue invoices, send emails/reminders or trigger payments. CI is pending. The UI, quote/proposal persistence/acceptance, prepared reminders and LIVE operation remain outstanding. Never run migration 057 in production without operator backup and explicit authorization.


## Successeur — checkpoint Interac / RLS du 14 décembre 2026, 04:20 HNE

Périmètre strict : `takatakca/Facturations`. Main `f5d6f0302686dcbcd67dbb57a150359bf9735703`, non modifiée.

- Inventaire statique migrations 001–060 : 58 tables avec `business_id`; 56 tables + 2 vues dans le SELECT runtime; deux tables MFA recovery hors grants runtime. Voir [RLS_TENANT_RELATION_INVENTORY_2026-12-14.md](RLS_TENANT_RELATION_INVENTORY_2026-12-14.md).
- Aucune policy RLS n'est présente/activée dans les migrations. Les deux vues de synthèse n'ont pas `security_invoker=true`; ne pas créer/appliquer la migration 061.
- PR #318 OPEN/DRAFT, HEAD `f9525178a57a0ee1002848a27198b47cf2bb82dd`, prépare uniquement le contexte transaction-local pour les deux stores de synthèse et les tests synthétiques A→B→A, rollback et isolation de vue. CI exacte encore en cours; revalider PR + push sur le HEAD exact.
- Les autres stores, scripts, jobs, vues, triggers, fonctions et téléchargements doivent être inventoriés et convertis avant RLS. Aucun contexte GUC ne remplace l'authentification serveur.
- Interac : aucun adaptateur/API/webhook ni contrat bancaire/sandbox autorisé. PR #317 reste test-only CSV/OFX; un crédit n'est pas un paiement de facture.
- LIVE : HTTP_503 sur la dernière sonde connue; route/origine/SHA servi inconnus. Coolify/PostgreSQL/ledger/backup/restore/OWNER/MFA restent des gestes opérateur.

Prochaine suite indépendante : attendre la CI exacte #318; compléter la matrice `module → relation → opération → tenant source → rôle → transaction` sur les 58 tables; préparer le futur design des vues invoker-safe et des politiques sans migration active. Opérateur : inspection READ-ONLY Coolify/DB dédiée et preuves 001–060/backup-restore. Propriétaire : confirmer institution, rail Interac, contrat, sandbox, identifiants et statut terminal. Aucun merge, déploiement, migration, paiement, remboursement, facture ou envoi externe.

## Delta CI PR #318 — 14 décembre 2026, 04:42 HNE

PR #318 HEAD `f9525178a57a0ee1002848a27198b47cf2bb82dd` : 4/4 PR + 4/4 push SUCCESS. Node20/22 : 737 tests, 736 pass, 0 fail, 1 skip; `npm run check` et backup/restore jetable SUCCESS. Le test A→B→A/rollback a été exécuté sur PostgreSQL jetable; tests négatifs des deux vues PASS. Backup synthétique : 59 tables / 900 lignes, SHA-256 `d2858e034d8258265e3eb9ebad7116e231b417e8112bd9ca80fffa9c7df4ad61`.

Prochaine action : revalider les 8 workflows de la nouvelle tête PR #316 créée par ce delta documentaire. Ne pas fusionner #318 ni #316 sans revue indépendante. Le travail RLS complet exige encore l'inventaire module→table→opération→tenant→rôle→transaction pour toutes les 58 tables, les vues invoker-safe, les fonctions/triggers et les jobs. Aucun RLS live n'est certifié.
