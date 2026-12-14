# Facturations

## REVALIDATION LIVE — 14 décembre 2026 (cycle de continuité Facturations)

**NOT FINALIZED / NOT LIVE-CERTIFIED — NO-GO.** Référence `main` : `f5d6f0302686dcbcd67dbb57a150359bf9735703`. Le dépôt verrouille 60 migrations (001–060); aucune preuve du registre appliqué dans PostgreSQL de production n'est disponible.

- **CI push main** : les runs `49231817591` (Node 20/22), `49231817595` (Chromium), `49231817598` (MFA/PostgreSQL isolé) et `49231817652` (runtime DB least privilege) sont tous SUCCESS. Cela ne prouve pas l'image déployée ni le SHA servi.
- **Probe public la plus récente retrouvée** : run `49207464800`, job `151471954048`, FAILURE à `2026-12-14T07:34:24.569Z` avec `PUBLIC_PRODUCTION_HTTPS_PROOF_FAIL=HTTP_503`. L'étape a passé la validation de certificat/TLS avant le refus HTTP. La version du script exécutée sur `main` ne journalise pas la route fautive; impossible de distinguer `/health` de `/ready`, ou le proxy de l'application. Aucun SHA du service n'est confirmé.
- **PR #314** : OPEN/DRAFT, HEAD `de45978dfd1b6919c9f3036bbc6dad6dd9390ce6`; les cinq workflows de PR concluent SUCCESS, mais le job `public-https-and-readiness` est SKIPPED pour `pull_request`. Le patch qui conserve le chemin échoué est donc testé hors réseau, pas exécuté contre le service réel.
- **PR #316** : OPEN/DRAFT, branche documentaire existante `docs/facturations-interac-live-audit-20261214`. Dernier HEAD entièrement vérifié `b6d04a443f3c4c3c455858cb5d7ccfd0f55b42b5` : **8/8 SUCCESS** (pull_request `49244251008`, `49244250916`, `49244250839`, `49244251025`; push `49244242473`, `49244242366`, `49244242346`, `49244242369`). La présente réconciliation crée un nouveau HEAD documentaire : relire ensuite `head_sha` et vérifier ses huit workflows exact-head avant toute affirmation.
- **Accès et Drive** : aucun accès Coolify ni PostgreSQL production. GET direct via navigateur sans réponse, curl local `curl: (6) Could not resolve host` (pas une preuve DNS globale). Aucun connecteur Google Drive disponible dans cette session; statut enregistré `DISABLED_BY_ADMIN / NOT_AVAILABLE / installed=false`, pas de synchronisation.
- **Suite opérateur précise** : inspection READ-ONLY de la ressource Facturations uniquement (Host/SNI, route qui renvoie 503, proxy vs application, image/digest/SHA, ID et logs du déploiement); ensuite preuve READ-ONLY du registre 001–060 et du rôle runtime de la base dédiée, puis backup chiffré et restauration isolée. Ne pas redémarrer/redéployer ni migrer à partir du seul 503. Une fois la cause établie et l'action autorisée, exécuter la sonde stricte sur le SHA approuvé; puis staging OWNER+MFA/E2E, accessibilité et validations fiscale/Loi 25.
- Aucun merge/Ready, déploiement/restart, migration ou écriture DB réelle, secret, DNS, achat, paiement, remboursement, facture, commande ou courriel effectué.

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
