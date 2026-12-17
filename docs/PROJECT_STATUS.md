## REVALIDATION LIVE — 14 décembre 2026, 17:51:44Z (contrôle public) / 19:29Z (relecture GitHub)

**NON FINALISÉ / NOT FULLY LIVE-CERTIFIED.** `main` est protégée et inchangée à `f5d6f0302686dcbcd67dbb57a150359bf9735703`. Le contrôle HTTP public le plus récent est maintenant positif, mais la certification de production globale reste bloquée par les preuves opérateur/DB et les parcours OWNER.

### Preuve publique et historique HTTP 503

- Run planifié [49207464800](https://github.com/takatakca/Facturations/actions/runs/49207464800), job [151878926882](https://github.com/takatakca/Facturations/actions/runs/49207464800/job/151878926882), GET-only, terminé SUCCESS. Journal exact : `checkedAt=2026-12-14T17:51:44.384Z`; `/health` et `/ready` : HTTP 200, `ok=true`, TLS trusted, certificat valide jusqu'au `2027-03-06T20:06:13Z`; les deux rapportent le SHA complet `f5d6f0302686dcbcd67dbb57a150359bf9735703`; `releaseShaVerified=true`, `live=true`.
- L'incident est réel et conservé : [49290516354 / 151656446079](https://github.com/takatakca/Facturations/actions/runs/49290516354/job/151656446079) avait observé à `12:53:31.317Z` HTTP 503 HTML `HOSTING_SITE_NOT_AVAILABLE` sur les deux routes, TLS valide, sans identité applicative ni SHA. Le job main [151666055456](https://github.com/takatakca/Facturations/actions/runs/49207464800/job/151666055456) avait aussi échoué `PUBLIC_PRODUCTION_HTTPS_PROOF_FAIL=HTTP_503` à 13:19Z. Le rerun planifié à 17:51Z est postérieur et positif. La cause du 503 transitoire n'est pas attribuée; aucune conclusion sur conteneur arrêté n'est permise.
- Les GET directs lancés dans l'environnement de cette session n'ont pas abouti : résolution DNS locale temporairement indisponible et lecteur Web inaccessible pour cet hôte. La preuve positive est celle du runner GitHub distant; elle n'est pas présentée comme une seconde requête indépendante de cet environnement.

### GitHub et CI au SHA exact

- Dépôt public, branche par défaut `main`, branch protection active, SHA `f5d6f0302686dcbcd67dbb57a150359bf9735703`; arbre Git : 542 entrées.
- Checks push les plus récents du commit exact `f5d6f030...` : `test (20)` + `test (22)` SUCCESS (run 49366429753); Chromium editor SUCCESS (49366429172); MFA/PostgreSQL isolé SUCCESS (49366429349); runtime DB least privilege SUCCESS (49366429444).
- Ruleset actif [24082056](https://github.com/takatakca/Facturations/rules/24082056) exige PR, résolution des conversations et cinq status checks, interdit suppression/force-push et n'a aucun bypass. Constat de gouvernance à trancher : `required_approving_review_count=0`; il n'exige pas actuellement une approbation indépendante positive.
- PR #316 documentation, OPEN/DRAFT, HEAD `51148e9520cb031741248cbd39e2269417f168cb`: 4/4 PR + 4/4 push SUCCESS. PR #318 RLS preparation, OPEN/DRAFT, HEAD `482399481e204dd3cf07bad2ac0ddac37df9c59d`: 4/4 + 4/4 SUCCESS. PR #314 route diagnostic, OPEN/DRAFT, HEAD `c2ffa719ba15796b3f3b3f7953babab8ad736fd4`: 6/6 PR + 4/4 push SUCCESS. PR #315 calculation tests, HEAD `30c0636624b2a662d352d6bf4514830271b1bc1a`: 4/4 + 4/4 SUCCESS. PR #317 bank credit isolation tests, HEAD `0ab8820eb3b97274ad3bc91cc0d703df6a13581a`: 4/4 + 4/4 SUCCESS. Ces statuts CI ne remplacent pas les preuves de production; aucun de ces PR n'est fusionné dans cette opération.
- Le lock Git `db/migration-integrity-lock.json` est au blob `45f2a3af7ec23d60c8333079c9ec6b1b180cb15a`, `lockedThrough=60` avec 60 entrées. Il prouve le contenu du dépôt, pas le ledger réel de la base dédiée.

### Blocages encore actifs — P0 conservé

- [Issue #184](https://github.com/takatakca/Facturations/issues/184) reste OPEN/P0. Coolify et PostgreSQL dédiés ne sont pas accessibles dans cette session. Manquent : identité de la ressource/image/digest/SHA et config proxy observés par opérateur; ledger réellement appliqué 001–060; matrice du rôle runtime sur la base réelle; sauvegarde chiffrée et restauration isolée; OWNER réel + MFA; parcours E2E contrôlé; émission native/PDF homologués.
- [Issue #182](https://github.com/takatakca/Facturations/issues/182) reste OPEN/P0 pour réconciliation Drive/Git/migrations; aucune migration 061 ni activation RLS. [Issue #187](https://github.com/takatakca/Facturations/issues/187) reste OPEN/P1 pour la parité reçus/dépenses.
- PR #318 reste une préparation RLS : 58 relations tenant dans l'inventaire statique, 11/37 stores et cinq chemins hors stores couverts au dernier état de PR; 26 stores et autres voies à inventorier/adapter; deux vues sans `security_invoker=true`; pas de preuve RLS en production.
- Documentation `main` stale : README affirme encore 001–045 et DEPLOYMENT garde 0/46 / ancienne hypothèse causale 503. Ne pas les utiliser comme source de statut courant.
- Google Drive : `DISABLED_BY_ADMIN / NOT_AVAILABLE / installed=false`. Notes Drive non lues/non synchronisées; aucune mise à jour Drive n'est revendiquée.
- Audit statique repéré : gardes de CSP, headers, auth et accessibilité existent dans le dépôt; elles ne constituent pas audit WCAG complet, scan runtime, pentest, Lighthouse/performance ou preuve de staging. Aucun inventaire robots/sitemap n'a été trouvé dans l'arbre 542 entrées vérifié; SEO technique complet reste non certifié.

### Décision Matt / opérateur — prochaine étape

1. Désigner/autoriser l'opérateur à fournir les éléments **READ-ONLY et expurgés** de la ressource Coolify Facturations : domaine/Host/SNI, Maintenance Mode/fallback, image/digest/SHA, état/healthcheck, port 3000/proxy et logs expurgés; ne pas redémarrer/redéployer sur le seul incident 503.
2. Pour la base Facturations dédiée seulement, fournir lecture du ledger 001–060, version PostgreSQL, rôles/grants runtime, vues et preuve de sauvegarde chiffrée + restauration isolée. Ne lancer aucune migration ou commande d'écriture.
3. Décider si la règle main doit exiger au moins une approbation indépendante (le ruleset actuel en exige zéro); aucune modification n'est faite sans décision.

**Aucune** écriture de production, migration, secret/PII, changement Coolify/DNS, merge, déploiement, redémarrage, facture réelle, paiement, remboursement, commande, achat, courriel ou brouillon de courriel n'a été exécuté.

# Facturations

## REVALIDATION LIVE — 14 décembre 2026, diagnostic hôte actualisé

**NOT FINALIZED / NOT LIVE-CERTIFIED — NO-GO.** `main` protégé et inchangé : `f5d6f0302686dcbcd67dbb57a150359bf9735703`. Le dépôt verrouille 60 migrations (001–060); le ledger réel de production reste inconnu.

- **Nouvelle preuve publique** : run [49290516354](https://github.com/takatakca/Facturations/actions/runs/49290516354), job [151656446079](https://github.com/takatakca/Facturations/actions/runs/49290516354/job/151656446079), `2026-12-14T12:53:31.317Z`, SHA main attendu `f5d6f0302686dcbcd67dbb57a150359bf9735703`. `/health` ET `/ready` renvoient HTTP 503 avec TLS autorisé et certificat valide jusqu'au `2027-03-06T20:06:13Z`; les deux réponses sont HTML `HOSTING_SITE_NOT_AVAILABLE`, sans identifiant Facturations ni build SHA.
- **Diagnostic** : la page placeholder sur `/health` signifie que les requêtes ne touchent pas le handler applicatif (qui retourne 200 JSON s'il est atteint). Ce n'est donc pas seulement un échec PostgreSQL `/ready`. La piste P0 est le routage/ressource d'hébergement ou l'absence d'un conteneur sain/déployé. Le Docker healthcheck vérifie localement `/ready`, avec `Host` dérivé de `FACTURATIONS_PUBLIC_ORIGIN` et `X-Forwarded-Proto: https`; il exige 200 + JSON positif. Le garde applicatif refuserait Host/XFP incorrects par HTTP 421 JSON, alors que la mesure publique reçoit un 503 HTML avant le handler. Un défaut `/ready` dû à DB/schema/grant/config peut rendre le conteneur unhealthy et provoquer le placeholder; mapping domaine, état/image, port et proxy restent aussi possibles. Coolify/logs non accessibles pour les départager.
- **PR #314** : OPEN/DRAFT, branche `ops/probe-failed-route-20261213`. HEAD code diagnostic `a9bf548368d3d88f0580f38eae9edd614ae1af11` : 6/6 workflows PR + 5/5 push SUCCESS, dont le GET-only public diagnostic (run 49290516354). Le HEAD suivant `c2ffa719ba15796b3f3b3f7953babab8ad736fd4` ne modifie que WORKLOG; ses 4 push workflows sont encore QUEUED et les runs PR exact-head ne sont pas encore retournés.
- **Accès** : aucun accès Coolify, console PostgreSQL ou contexte Browser d'origine. Google Drive `DISABLED_BY_ADMIN / NOT_AVAILABLE / installed=false`; aucune modification Drive revendiquée.
- **Action restante** : opérateur, inspection READ-ONLY de l'app Facturations : Host/SNI/mapping de domaine, image/digest/SHA, dernier déploiement, état du conteneur et healthcheck, port 3000/réseau proxy, logs expurgés. Si unhealthy, contrôler ensuite TLS `verify-full`, DB dédiée, registre 001–060 et grants du rôle runtime. Ne pas redémarrer/redéployer ni migrer à l'aveugle.
- **Toujours non certifié** : SHA réellement servi, DB dédiée et ledger appliqué 001–060, privilèges réels, backup chiffré/restauration réelle, OWNER/MFA, parcours E2E, intégration Stripe/Interac et validations fiscales/Loi 25. Aucun déploiement, restart, migration, écriture SQL, transaction, émission, remboursement, achat ou email.

## Nuance Coolify — lecture de la preuve HTTP 503

La page `HOSTING_SITE_NOT_AVAILABLE` confirme un 503 de la couche hosting/proxy, mais ne prouve pas que le conteneur est arrêté. La documentation Coolify précise que Maintenance Mode peut servir 503 alors que l'application tourne et qu'une page fallback personnalisée peut aussi répondre 503. Si Traefik est utilisé, aucun backend sain peut aussi expliquer le 503 et les conteneurs unhealthy sont retirés du routage.

Collecte opérateur READ-ONLY dans l'ordre : Maintenance Mode, fallback proxy, domaine Host/SNI et ressource, déploiement/image/SHA, conteneur/healthcheck, port 3000/réseau et logs. Le healthcheck Facturations appelle `/ready` en loopback; s'il échoue, vérifier la readiness PostgreSQL dédiée, les migrations réelles et les grants runtime. Aucun redémarrage, changement fallback, désactivation maintenance ou migration à l'aveugle.

Sources officielles : [Coolify Maintenance and Error Pages](https://coolify.io/docs/core/networking/proxy/maintenance-and-error-pages), [No Available Server](https://coolify.io/docs/troubleshoot/applications/no-available-server), [Health Checks](https://coolify.io/docs/applications/configuration/health-checks).

## Références Git



- Dépôt : [takatakca/Facturations](https://github.com/takatakca/Facturations).
- `main` : `f5d6f0302686dcbcd67dbb57a150359bf9735703`.
- PR #315 : [tests de calcul](https://github.com/takatakca/Facturations/pull/315), OPEN/DRAFT, HEAD `bf3d755b2239e4e3e5cb83af3c76c187b362c480`, 4/4 workflows PR + 4/4 push SUCCESS.
- PR #313 : [guide TLS/Coolify](https://github.com/takatakca/Facturations/pull/313), OPEN/DRAFT.
- PR #314 : [diagnostic sonde publique](https://github.com/takatakca/Facturations/pull/314), OPEN/DRAFT; le job LIVE est SKIPPED sur pull_request.
- PR #316 : [audit documentaire Facturations / Interac](https://github.com/takatakca/Facturations/pull/316), OPEN/DRAFT.
- [Audit détaillé Interac / LIVE](INTERAC_LIVE_AUDIT_2026-12-14.md), [revue concurrentielle](COMPETITOR_REVIEW_FRESHBOOKS_2026-12-06.md), [checklist](FINALISATION.md), [runbook production](PRODUCTION_STARTUP_NO_WAVE.md).

## État opérationnel

**NOT FINALIZED / NOT LIVE-CERTIFIED — NO-GO.** Les quatre workflows push de main (49231817652, 49231817598, 49231817595, 49231817591) sont SUCCESS, mais la CI n'est pas une preuve de production.

Les sondes planifiée et relancée en lecture seule, run [49207464800](https://github.com/takatakca/Facturations/actions/runs/49207464800), jobs 151379199132 puis 151459814289, ont toutes deux échoué `PUBLIC_PRODUCTION_HTTPS_PROOF_FAIL=HTTP_503` (dernière : 2026-12-14T07:07:59Z). Le script actuellement sur main ne publie pas la route. Son ordre de contrôle vérifie le certificat et le TLS avant le statut HTTP : les runners GitHub ont donc résolu l'hôte et validé TLS pour les requêtes qui ont renvoyé 503; la route (`/health` ou `/ready`) et l'origine du 503 (proxy ou application) restent inconnues. Le candidat #314 ajoute un diagnostic de route et passe 5/5 workflows PR, mais le job LIVE est SKIPPED. Les lectures via Web n'ont retourné aucun HTTP/TLS/SHA. Un curl indépendant (racine HTTPS, `/health`, `/ready`, racine HTTP) a terminé `curl: (6) Could not resolve host` dans cet environnement; cela ne prouve pas une panne DNS mondiale. Les probes GitHub, elles, ont réussi résolution et validation TLS avant de recevoir les réponses HTTP 503. Coolify et la DB réelle restent inaccessibles à cette session; migrations 001–060, privilèges runtime, sauvegarde/restauration, OWNER/MFA et parcours E2E restent non certifiés. Google Drive est `DISABLED_BY_ADMIN / NOT_AVAILABLE`; aucune mise à jour Drive n'est revendiquée. Ne pas redéployer sur le seul 503.

Le chemin de preuve fournisseur vérifié dans main est Stripe signé. Aucun adaptateur Interac vérifié ni contrat bancaire autorisé n'est attesté. L'import CSV/OFX ne rapproche que les débits contre des dépenses approuvées; les crédits entrants ne sont pas des paiements de facture dans le flux actuel. Business Request Money et l'API Instant Payments BMO nécessitent un onboarding bancaire; pour l'API BMO Interac, `ACCC` est le statut terminal documenté, pas `ACTC` ou `ACSP`.

Prochaines actions : inspection READ-ONLY de la ressource Coolify et de la base dédiée par l'opérateur; confirmation du rail et onboarding par le propriétaire; puis adaptateur et tests PostgreSQL synthétiques sur documentation bancaire officielle. Aucun merge, déploiement, paiement ou courriel n'est autorisé par cette passe.


## Revalidation indépendante — 14 décembre 2026

- PR #317 [test PostgreSQL tenant/Interac](https://github.com/takatakca/Facturations/pull/317) : OPEN/DRAFT, HEAD 5bd5460f65b52fddd57f439dac03b46493846ea4, 4/4 PR + 4/4 push SUCCESS. Le test PostgreSQL réel sur base jetable passe sous Node 20 et 22; suites 734/733 pass/0 fail/1 skipped. Vérifie import concurrent idempotent, isolation de deux tenants, refus de session OWNER étrangère, crédit positif refusé côté store et trigger migration 055, aucun paiement/grand livre.
- RLS PostgreSQL : non activée / non vérifiée. Aucune instruction ENABLE ROW LEVEL SECURITY ni CREATE POLICY trouvée dans les migrations. L'isolation testée est au niveau application/store, pas RLS.
- Remboursements : les tests d'intégration main vérifient les événements synthétiques, la filiation, les remboursements partiels, le trop-perçu, les conflits et les protections append-only; aucun remboursement réel ni adaptateur Interac.
- Anciennes PR : #13/#16/#17/#19 fermées et fusionnées (CI historique 2/2 PR + 2/2 push chacune); #18 fermée non fusionnée (CI historique PR + push en échec). Aucun réouverture/modification.
- Dernière sonde planifiée main [49207464800](https://github.com/takatakca/Facturations/actions/runs/49207464800), job 151471954048 : HTTP_503 à 07:34:24Z; la route fautive n'est pas publiée. GET web sur racine, /health et /ready inaccessibles; aucune preuve SHA servi. Toujours NOT LIVE-CERTIFIED / NO-GO.
- Revue concurrentielle officielle Canada actualisée le 14 décembre dans COMPETITOR_REVIEW_FRESHBOOKS_2026-12-06.md. Aucun accès bancaire/fournisseur demandé.



## Reprise indépendante — 2026-12-14 02:57 EST

**NOT FINALIZED / NOT LIVE-CERTIFIED — NO-GO.** `main` = `f5d6f0302686dcbcd67dbb57a150359bf9735703`; migrations du dépôt 001–060, ledger Coolify non vérifié. Push CI main 4/4 SUCCESS ne prouve pas la production.

| PR | HEAD vérifié | CI PR | CI Push | Statut |
|---|---|---:|---:|---|
| #314 | `de45978dfd1b6919c9f3036bbc6dad6dd9390ce6` | 5/5 | 4/4 | OPEN/DRAFT; job public PR SKIPPED |
| #315 | `30c0636624b2a662d352d6bf4514830271b1bc1a` | 4/4 | 4/4 | OPEN/DRAFT |
| #316 | `b88b7be56040844d6fbb6ac218c8f215fcb3aa81` | 4/4 | 4/4 | OPEN/DRAFT; documentation |
| #317 | `5bd5460f65b52fddd57f439dac03b46493846ea4` | 4/4 | 4/4 | OPEN/DRAFT; bank-credit tests/docs |

Latest scheduled public probe run 49207464800 / job 151471954048 failed `HTTP_503`; TLS validation preceded the HTTP status. Route, proxy/application origin, served SHA and live PostgreSQL state remain unknown. `billing.takatak.ca` is not referenced in the repository; canonical origin in current code is `facturations.bolon.ca`. Operator must confirm any alias.

No Interac adapter exists. Existing refund evidence and tests are Stripe-specific/synthetic. No RLS policy is enabled in main; current isolation uses `business_id` predicates and composite constraints. The exact Interac/refund/RLS preparation and operator checklist are in [INTERAC_RLS_REFUND_TEST_PLAN.md](INTERAC_RLS_REFUND_TEST_PLAN.md).

Next: operator READ-ONLY evidence for domain/Host/SNI, route-specific 503, TLS, full SHA, Coolify image, dedicated PostgreSQL, 60/60 applied migrations, runtime privilege preflight and backup/restore. Owner: confirm bank/rail/contract/sandbox/status/refund semantics. No merge, deployment, migration, restart, payment, refund, external message or change to inntime.ca.


## Correction de HEAD documentaire — 2026-12-14 02:57 EST

Après l'ajout des cinq fichiers/documentations de cette reprise, le HEAD courant de PR #316 est désormais `e1e086db7b6e9452329fa4de6d35783fca766110`. Les résultats 4/4 PR + 4/4 Push du HEAD antérieur `b88b7be5` ne sont pas transférables. Les huit workflows du HEAD `e1e086db` ont été déclenchés et sont encore QUEUED au moment de cette note; certification exacte en attente. PR #316 reste OPEN/DRAFT et ses cinq fichiers modifiés sont tous documentaires.

## Note de méthode — HEAD PR #316

La branche documentaire a reçu plusieurs commits successifs pendant cette reprise. Les SHA `b88b7be5`, `e1e086db` et `562ae728` cités dans les relevés précédents sont des références historiques, pas une affirmation du HEAD courant après cette dernière correction. **La source de vérité pour le HEAD courant est le champ `head_sha` de PR #316**. Aucun résultat CI d'un SHA antérieur ne vaut pour un nouveau commit; le HEAD courant doit avoir ses propres checks PR et Push terminés avant toute affirmation.

## Reprise indépendante — 2026-12-14 03:10 EST

**NOT FINALIZED / NOT LIVE-CERTIFIED — NO-GO.** Main reste \`f5d6f0302686dcbcd67dbb57a150359bf9735703\`; les quatre derniers workflows push main sont SUCCESS, mais la sonde LIVE planifiée reste en échec HTTP_503.

| PR | HEAD relu | CI PR | CI Push | Statut |
|---|---|---:|---:|---|
| #314 | \`de45978dfd1b6919c9f3036bbc6dad6dd9390ce6\` | 5/5 | 4/4 | OPEN/DRAFT; job public PR SKIPPED |
| #315 | \`30c0636624b2a662d352d6bf4514830271b1bc1a\` | 4/4 | 4/4 | OPEN/DRAFT |
| #316 | \`d6400130ab08cc54fb8c801c776ddcc60bbf500e\` | 4 QUEUED | 4 QUEUED | OPEN/DRAFT au relevé, avant les nouveaux commits documentaires |
| #317 | \`0691b17c886bd47b9528ab65ebf88de2afff78d9\` | 4/4 | 4/4 | OPEN/DRAFT; tests bancaires synthétiques |

Sonde planifiée : run 49207464800/job 151471954048, \`HTTP_503\` à 07:34:24Z après validation TLS; route \`/health\` ou \`/ready\` et origine proxy/application inconnues. Les GET Web des deux origines et de leurs endpoints restent inaccessibles. \`billing.takatak.ca\` est un alias à confirmer; \`facturations.bolon.ca\` reste l'origine canonique du dépôt.

Aucun adaptateur Interac vérifié; le store de preuve reste Stripe-only, et les remboursements testés sont synthétiques. Aucun RLS n'est activé; le design doit couvrir les lectures \`pool.query\` avant toute migration. Le plan technique ajoute la frontière d'adaptateur, les tests de concurrence/refund, les contraintes de hash/idempotence, et la revue concurrentielle officielle QuickBooks/FreshBooks/Zoho.

Prochaines actions : revalider les workflows PR + Push du nouveau HEAD #316 après les commits documentaires; inspection opérateur READ-ONLY Host/SNI/proxy/Coolify/SHA/TLS/PostgreSQL/backup; confirmation propriétaire du rail, contrat, sandbox, finalité et remboursements; tests synthétiques concurrents et conception RLS avant implémentation. Aucun merge, déploiement, migration, redémarrage, écriture DB, appel bancaire, paiement/refund, courriel, achat, reset ou déconnexion; inntime.ca intact.


## Correction HEAD documentaire — 2026-12-14 03:12 EST

Après ajout du complément de compatibilité adaptateur/refund/RLS et de la baseline d'inventaire des privilèges runtime, le HEAD #316 est \`064050ee24a49f0a8ed22612b51bee3b4a44bf85\`. Ses huit workflows exact-head (4 pull_request + 4 push) sont QUEUED au dernier relevé; les résultats des commits antérieurs ne se transfèrent pas. Le plan identifie 58 relations accordées en SELECT dans \`ops/runtime-db-grants.sql\` (56 tables + 2 vues) comme baseline minimale, avec 2 tables MFA recovery séparées hors privilèges runtime. Aucun RLS n'est activé.


## Revalidation exacte avant dernier relevé — 2026-12-14 03:15 EST

PR #316 est OPEN/DRAFT au HEAD \`adbf420ca5c0fad2f6232ab339a78c496730e981\`. Sur ce SHA, 4 workflows pull_request et 4 push sont déclenchés : les jobs restent QUEUED/IN_PROGRESS au relevé; combined status ne retourne aucun statut consolidé. Aucun résultat d'un commit précédent ne certifie ce HEAD. Le job push MFA/PostgreSQL est le run \`49243011026\`; les autres runs sont \`49243011056\`, \`49243011107\`, \`49243011199\` et PR \`49243014595\`, \`49243014476\`, \`49243014629\`, \`49243014633\`. Cette note crée un nouveau HEAD documentaire qui devra être contrôlé séparément.


## Reprise successor — RLS / Interac — 2026-12-14 04:20 EST

- Référence main inchangée : `f5d6f0302686dcbcd67dbb57a150359bf9735703`.
- #314 `de45978dfd1b6919c9f3036bbc6dad6dd9390ce6`: 5/5 PR + 4/4 push SUCCESS; le job public reste SKIPPED sur pull_request.
- #315 `30c0636624b2a662d352d6bf4514830271b1bc1a`: 4/4 PR + 4/4 push SUCCESS.
- #316 (HEAD avant cette actualisation) `8aa620c5218da61f44219c0cdd0a5432e501230f`: 4/4 PR + 4/4 push SUCCESS; cette mise à jour documentaire crée un nouveau HEAD à revalider.
- #317 `0691b17c886bd47b9528ab65ebf88de2afff78d9`: 4/4 PR + 4/4 push SUCCESS; tests synthétiques d'import bancaire/crédits, aucun adaptateur Interac.
- #318 [préparation RLS](https://github.com/takatakca/Facturations/pull/318), OPEN/DRAFT, HEAD `f9525178a57a0ee1002848a27198b47cf2bb82dd`: 4 workflows PR QUEUED/IN_PROGRESS, 4 workflows push IN_PROGRESS au dernier relevé. Aucun résultat terminal annoncé.

Inventaire statique : 58 tables avec `business_id`; SELECT runtime sur 56 tables + 2 vues; les deux tables MFA recovery sont exclues des grants. Aucune activation/policy RLS dans 001–060. Les deux vues n'ont pas `security_invoker=true`. PR #318 ajoute le helper transaction-local pour les deux stores de synthèse et les tests sur PostgreSQL jetable; les autres stores/jobs restent à convertir. Voir [l'inventaire détaillé](RLS_TENANT_RELATION_INVENTORY_2026-12-14.md).

**LIVE : NO-GO.** Dernière sonde planifiée connue : run 49207464800/job 151471954048, HTTP_503 à 07:34:24Z après validation TLS; route /health ou /ready et origine proxy/application inconnues; SHA servi non prouvé. PostgreSQL dédié Coolify, ledger réel 001–060, privilèges, backup/restore, OWNER/MFA et E2E restent non certifiés. Aucun adaptateur Interac ni contrat/rail bancaire/sandbox approuvé. Aucun accès DB de production, merge, déploiement, migration, paiement, remboursement, émission, email, achat ou reset n'a eu lieu.

## Actualisation CI exacte — 2026-12-14 04:42 EST

PR #318 RLS prep : HEAD `f9525178a57a0ee1002848a27198b47cf2bb82dd`, OPEN/DRAFT, 4/4 PR + 4/4 push SUCCESS. Node20/22 : `npm run check` SUCCESS; `npm test` 737 total / 736 pass / 0 fail / 1 skip. Le test A→B→A/rollback sur PostgreSQL jetable est exécuté et PASS; les deux tests négatifs de lecture interentreprises des vues sont dans les suites intégrées. Backup/restore synthétique : 59 tables / 900 lignes, SHA-256 `d2858e034d8258265e3eb9ebad7116e231b417e8112bd9ca80fffa9c7df4ad61`.

Runs PR : `49256380300`, `49256380262`, `49256380374`, `49256380305`. Runs push : `49256348769`, `49256348891`, `49256348921`, `49256348925`. Main n'a pas bougé; #318 n'est pas fusionnée. Cette CI reste entièrement synthétique.

La dernière sonde de production connue reste HTTP_503 après validation TLS; la route et l'origine ne sont pas identifiées. La lecture directe Web de /health et /ready est inaccessible. Aucun SHA servi, ledger PostgreSQL réel, privilèges runtime effectifs ou backup/restore production n'est prouvé. RLS reste désactivée; les vues ne sont pas encore `security_invoker`; aucun adaptateur Interac/contrat/sandbox n'est attesté. NO-GO.


## DERNIÈRE PREUVE PUBLIQUE — 14 décembre 2026, 12:31 HNE (17:31:33Z)

**PASS HTTP/TLS/readiness et identité du build — PARTIAL LIVE PROOF; NOT FINALIZED / NOT FULLY LIVE-CERTIFIED.**

- Workflow planifié main [run 49207464800](https://github.com/takatakca/Facturations/actions/runs/49207464800), job 151863799857, journal horodaté 2026-12-14T17:31:33.151Z.
- Sur https://facturations.bolon.ca, /health et /ready ont tous deux répondu HTTP 200, ok:true, TLS approuvé; certificat valide jusqu'au 2027-03-06T20:06:13.000Z.
- Les deux réponses déclarent le build f5d6f0302686dcbcd67dbb57a150359bf9735703; releaseShaVerified:true, live:true. main reste protégé et inchangé à ce SHA.
- Cette preuve remplace comme état public le diagnostic plus ancien du 14 décembre à 12:53:31Z, où la sonde de candidat #314 avait vu HTTP 503 HTML HOSTING_SITE_NOT_AVAILABLE sur les deux routes. La cause du 503 transitoire reste non attribuée; il n'est pas correct de conclure qu'un conteneur était arrêté.
- La sonde précise expressément que le login, les migrations de production et Stripe ne sont pas vérifiés. Le runbook interdit de déclarer l'application entièrement LIVE avant preuve des étapes 1–7; /health et /ready seuls ne suffisent pas.
- Toujours manquant côté production : ledger réel PostgreSQL dédié 001–060 (60/60), rôle runtime et matrice de droits, sauvegarde chiffrée et restauration isolée démontrée, bootstrap OWNER + login FR/EN/MFA + isolation interentreprises, émission native et archivage PDF sous le rôle runtime. Coolify et PostgreSQL de production restent inaccessibles depuis cette session.
- #314 avant la présente note : HEAD c2ffa719ba15796b3f3b3f7953babab8ad736fd4, 6/6 workflows PR + 4/4 push SUCCESS. #316 avant la présente note : HEAD 81b3d59edf00e85484c9a0f592e0552cf8712149, 4/4 PR + 4/4 push SUCCESS; le nouveau commit documentaire exige sa propre CI exact-head.
- Google Drive : connecteur DISABLED_BY_ADMIN / NOT_AVAILABLE / installed=false; aucun miroir Drive n'est mis à jour. Aucune migration, écriture DB, modification Coolify/DNS/secret, restart, redeploy, facture réelle, paiement, courriel ou achat n'a été effectué.

**Verdict :** les endpoints publics sont revenus à 200 et servent le bon SHA; la disponibilité HTTP/readiness est vérifiée à l'instant du contrôle. Le projet n'est pas certifié à 100 % LIVE tant que les preuves de base de données, OWNER/MFA et émission/PDF ci-dessus ne sont pas closes.


## Reprise superviseur Facturations — 14 décembre 2026, 17:45 HNE (preuve à 17:47 HNE)

**PASS HTTPS/readiness et SHA exact à 17:47:29.832 HNE; toujours NOT 100 % LIVE-CERTIFIED.**

- Run planifié main [49207464800](https://github.com/takatakca/Facturations/actions/runs/49207464800), tentative 24; job public [152091062771](https://github.com/takatakca/Facturations/actions/runs/49207464800/job/152091062771), compagnon de régression 152091065285 SUCCESS.
- checkedAt=2026-12-14T22:47:29.832Z. /health et /ready : HTTP 200, ok:true, TLS trusted sur les deux routes, certificat valide jusqu'au 2027-03-06T20:06:13Z.
- Build servi sur les deux endpoints et servedBuild = f5d6f0302686dcbcd67dbb57a150359bf9735703, exactement main; releaseShaVerified=true, live=true. Ce résultat certifie disponibilité HTTP/readiness et identité déclarée du build au moment de la mesure; pas tous les parcours applicatifs ni une disponibilité continue.

### Accès opérateur et console

- Issue #184 commentaire [7713745790](https://github.com/takatakca/Facturations/issues/184#issuecomment-7713745790), horodaté 16:00:46 HNE, rapporte Coolify GET /api/health HTTP 200 (« OK »), GET / → 302 /login, et le texte d'interface exact **« Sign in to manage your applications and infrastructure. »**. Aucun identifiant demandé ou saisi; accès privé donc BLOQUÉ sans session authentifiée.
- Re-test navigateur de cette session : l'outil de liste des onglets échoue exactement **Browser access requires the originating browser context. Open ChatGPT in the browser with the connected extension and try again.** Aucun connecteur Coolify/SSH/psql/PostgreSQL dédié n'est exposé. L'URL de la console n'est pas donnée dans les notes lisibles; aucune URL n'a été devinée.
- L'inspection opérateur reste à faire en lecture seule : Maintenance/fallback proxy, Host/SNI, ressource/app/domaine, changements/déploiements, événements Traefik, image/digest/SHA, statut/healthcheck/port/réseau et logs, spécialement dans la fenêtre d'incident 15:28–15:59 UTC du 14 décembre. La cause des 503 antérieurs reste inconnue.

### Google Drive

- Recherche d'accès Drive relancée : **DISABLED_BY_ADMIN / NOT_AVAILABLE / installed=false**. Lecture et écriture Drive impossibles depuis cette session. Le commentaire #184 7713745790 indique que l'autre passage a écrit et relu le checkpoint 7713673816 dans Drive; je ne peux pas confirmer le contenu complet du master Drive dans cette passe et aucune écriture Drive n'est revendiquée ici.

### GitHub exact-head

- main inchangé : f5d6f0302686dcbcd67dbb57a150359bf9735703.
- PR #314 OPEN/DRAFT, HEAD c2ffa719ba15796b3f3b3f7953babab8ad736fd4 : 6/6 workflows pull_request SUCCESS, 4/4 push SUCCESS.
- PR #316 OPEN/DRAFT, HEAD avant la présente note 82148042ef3b6085cd59b990ef903a02444abcc7 : 4/4 pull_request + 4/4 push SUCCESS. Cette mise à jour crée un nouveau HEAD; revalider les 8 workflows sur le SHA produit.

### Gates de certification encore NON PROUVÉS en production

1. Confirmer la ressource et la base PostgreSQL Facturations dédiée, version et TLS verify-full; registre réel des migrations 001–060 (attendu 60/60) par contrôle READ-ONLY.
2. Vérifier le rôle runtime effectif, grants, ownership, vues et fonctions sur cette base.
3. Sauvegarde de production chiffrée et restauration isolée réellement démontrée.
4. Bootstrap OWNER, session réelle FR/EN/MFA et isolation interentreprises.
5. Émission native sous le rôle runtime avec PDF archivé; parcours métier authentifiés.

ops:prepare-db est une opération mutante et n'a pas été exécutée. Pas de SQL production, merge, déploiement, redémarrage, changement DNS/secrets, facture réelle, SMTP/email, paiement/refund, achat, reset ou déconnexion. Interac réel/rail/provider n'est toujours pas attesté; RLS réel reste OFF d'après les notes de relève, ne pas le présenter comme activé.

**Verdict :** endpoints publics et SHA exact vérifiés à 17:47 HNE; accès privé Coolify et PostgreSQL non disponibles/authentifiés; projet pas encore certifié à 100 % LIVE.
