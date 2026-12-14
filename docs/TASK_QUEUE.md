## ACTUALISATION DE REPRISE — 14 décembre 2026, 17:51Z

**État : NON FINALISÉ.** Mise à jour prioritaire; les historiques datés plus bas ne sont pas la preuve du statut public actuel.

| Priorité | Travail / preuve | État vérifié | Prochaine action |
| --- | --- | --- | --- |
| P0 | HTTPS public de `facturations.bolon.ca` | Run planifié `49207464800`, job `151878926882`, 17:51:44.384Z : `/health` et `/ready` HTTP 200, TLS approuvé, SHA complet attendu/servi identique, `releaseShaVerified=true`. Un 503 antérieur `HOSTING_SITE_NOT_AVAILABLE` est historique, cause inconnue. | Suivre la prochaine preuve planifiée; opérateur lit Coolify en lecture seule pour déterminer la cause transitoire; aucun redémarrage/redéploiement à l'aveugle. |
| P0 | Base dédiée / migrations / rôle runtime / sauvegarde | Lock du dépôt 001–060 seulement; aucun ledger prod, grants réels, backup chiffré ou restauration indépendante vérifiés. | Opérateur : relever version PG, ledger réel 60/60, rôle runtime et objets autorisés, preuve backup+restore isolée. Aucun `ops:prepare-db`, DDL, migration 061 ou write. |
| P0 | Coolify / image et route hôte | Pas d'accès opérateur depuis cette session; Host/SNI, Maintenance Mode/fallback, image/digest/SHA, conteneur, healthcheck, port 3000, proxy et logs internes non inspectés. | Matt/opérateur fournit preuve READ-ONLY expurgée; ne pas conclure à un conteneur arrêté sur la seule page placeholder. |
| P0 | Issue #184 — certification globale | Toujours OPEN. HTTP/readiness est vérifié ponctuellement, mais login, OWNER/MFA, isolation inter-tenant, émission/PDF et preuves de DB/récupération manquent. | Fermer uniquement les gates appuyées de preuves indépendantes; pas de déclaration 100% LIVE avant toutes les étapes du runbook. |
| P0 | Drive/Git réconciliation #182 | OPEN; Drive est `DISABLED_BY_ADMIN / NOT_AVAILABLE / installed=false`; README reste 001–045, DEPLOYMENT 0/46. | Réactiver l'accès Drive par l'administrateur hors de cette session; ensuite rapprochement documentaire/migrations avec base réelle. Ne pas inventer d'état Drive. |
| P1 | RLS / tenant isolation (#318) | OPEN/DRAFT, HEAD `482399481e204dd3cf07bad2ac0ddac37df9c59d`, 8/8 CI SUCCESS. Préparation seulement; RLS non activée, 26 stores restent à couvrir selon inventaire PR, deux vues sans `security_invoker=true`. | Revue sécurité, inventaire complet routes/jobs/scripts/triggers/fonctions; aucun SQL RLS ou migration production. |
| P1 | Crédit bancaire / Interac (#317) | OPEN/DRAFT, HEAD `0ab8820eb3b97274ad3bc91cc0d703df6a13581a`, 8/8 CI SUCCESS sur données synthétiques; pas d'adaptateur/contrat bancaire ou Interac attesté. | Décision distincte du propriétaire sur institution/rail/contrat/sandbox; pas d'appel bancaire, import réel, paiement ou remboursement. |
| P1 | Reçus/dépenses #187 | OPEN; flux complet/OCR/homologation réelle restent incomplets. | Continuer après disponibilité DB privée, sécurité stockage, conservation et revue fonctionnelle; aucune donnée client réelle pendant la préparation. |
| P1 | Accessibilité, SEO et performance | Garde statique accessibility/CSP présente; pas de certification WCAG, test réel mobile/staging, score Lighthouse, TTFB/Core Web Vitals ni preuve SEO complète; robots/sitemap non trouvés dans l'arbre main. | Audit staging autorisé après disponibilité; mesurer séparément a11y, SEO crawlability et performance réelle. |
| P1 | Politique de revue GitHub | Ruleset main actif, PR + status checks et fils résolus; `required_approving_review_count=0`. | Matt décide si au moins une revue indépendante doit être obligatoire; aucun réglage modifié. |

### PR et SHA relus

- `main` protégée : `f5d6f0302686dcbcd67dbb57a150359bf9735703`; CI push exacte la plus récente : `test (20)`, `test (22)`, Chromium editor, MFA/PostgreSQL isolé, runtime least privilege, tous SUCCESS (runs 49366429753 / 49366429172 / 49366429349 / 49366429444).
- #316 HEAD `51148e9520cb031741248cbd39e2269417f168cb` : 4/4 PR + 4/4 push SUCCESS; #314 `c2ffa719ba15796b3f3b3f7953babab8ad736fd4` 6/6 + 4/4; #315 `30c0636624b2a662d352d6bf4514830271b1bc1a` 4/4 + 4/4; #317 `0ab8820eb3b97274ad3bc91cc0d703df6a13581a` 4/4 + 4/4; #318 `482399481e204dd3cf07bad2ac0ddac37df9c59d` 4/4 + 4/4. Garder ces PR en brouillon, sans merge, et revalider chaque nouveau HEAD.

### Claim / sécurité

29 cycles lecture seule avant cette mise à jour; aucun doublon de PR. Google Drive recherché avant audit et après écriture : désactivé par administrateur, aucune synchronisation. Aucune facture réelle, commande, paiement, remboursement, écritures DB, secrets, PII, modification Coolify/DNS, merge, déploiement, restart, courriel ou brouillon de courriel.

## Correctif de dernière revalidation — 2026-12-14, 13:44Z

- La PR #318 a avancé après le relevé à 08:39 EST. Son HEAD courant est maintenant `482399481e204dd3cf07bad2ac0ddac37df9c59d` (updated `2026-12-14T13:44:19Z`), toujours OPEN/DRAFT. Sur ce SHA neuf : **4/4 workflows pull_request SUCCESS** (`49300227515`, `49300227571`, `49300227471`, `49300227490`) et **4/4 workflows push SUCCESS** (`49300218183`, `49300218275`, `49300218227`, `49300218184`). Le précédent échec OFX `TENANT_CONTEXT_NOT_ESTABLISHED` est confirmé historiquement sur l'ancien HEAD `a532e581...`; il ne décrit plus la tête actuelle.
- Notre branche de notes #316 est maintenant au HEAD `2c9d6f57f15f30afe037af15fe6b62f8e19a2e82`. Les quatre workflows PR (`49300692146`, `49300692250`, `49300692092`, `49300692098`) et les quatre workflows push (`49300683836`, `49300683250`, `49300683386`, `49300683215`) sont QUEUED à cette relecture exacte; aucune conclusion CI finale n'est encore revendiquée. Ne pas réutiliser les 8/8 de l'ancien HEAD documentaire `d7493351...`.

## Revalidation successor slot 7/15 — angle A — 2026-12-14, 08:39 EST

Cette actualisation s'ajoute à la branche documentaire existante [PR #316](https://github.com/takatakca/Facturations/pull/316) pour éviter une PR parallèle. Contrôles lecture seule; aucun merge, changement de code applicatif, accès production, DB, Coolify, secret, redémarrage ou déploiement.

### État GitHub confirmé

- Dépôt : `takatakca/Facturations`; `main` protégée, SHA exact `f5d6f0302686dcbcd67dbb57a150359bf9735703`; arbre Git complet, 542 entrées. Dernier commit main : merge #301, 2026-12-12 19:37:01Z.
- CI push de ce SHA main : quatre workflows les plus récents SUCCESS — Wave connector/draft `49255668852`, Chromium editor `49255668862`, MFA/PostgreSQL isolé `49255668912`, runtime least-privilege `49255668835`. Ces tests ne certifient pas le runtime de production.
- PR #316 reste OPEN/DRAFT, HEAD `d74933513dac43622eb48037ca45cabd89591667`, base main `f5d6f030...`; 4/4 workflows pull_request SUCCESS (runs `49292930525`, `49292930655`, `49292930794`, `49292930994`) et 4/4 push SUCCESS (`49292923433`, `49292923365`, `49292923445`, `49292923410`).
- PR #318 RLS prep, HEAD `a532e581e42fca9a92c037fdd439f25914222a99`, reste OPEN/DRAFT. CI exact-head : 3/4 PR et 3/4 push SUCCESS; le workflow Wave/tests échoue dans les deux événements (`49293960532` et `49293948331`). Les jobs Node 20 et 22 de la PR échouent sur le test `tests/bank-ofx-import.test.js:47`, cas « store accepts an OFX statement through the same OWNER-session import path », erreur `TENANT_CONTEXT_NOT_ESTABLISHED` (lignes 60). Dans ces jobs : `npm audit`, vérification du lock, `npm run check` et vérification docs passent; `npm test` échoue (741 tests, 739 pass, 1 fail, 1 skip); le backup/restore est sauté après l'échec.
- Autres têtes exactes relues : #317 4/4 PR SUCCESS; #315 4/4 PR SUCCESS; #314 (`c2ffa719...`) 6/6 PR + 4/4 push SUCCESS; #313, #312, #311, #310, #309, #308, #307, #306, #305, #296 et #291 : 4/4 workflows PR SUCCESS chacun. Sur #314, le job de preuve réseau est SKIPPED sur l'événement pull_request; seul un run push distinct peut établir l'état public.
- #302, #303, #304 et #286 sont désormais fermées et fusionnées; les anciennes notes qui les décrivent encore ouvertes sont périmées.

### Gates LIVE, issues et schéma

- La dernière sonde publique GET-only déjà consignée est le run `49290516354`, job `151656446079`, horodaté `2026-12-14T12:53:31.317Z` : `/health` et `/ready` répondent tous deux HTTP 503; TLS est validé, page HTML classée `HOSTING_SITE_NOT_AVAILABLE`; aucun identifiant applicatif ni SHA servi n'est obtenu. Cela confirme le symptôme public, pas sa cause interne. Maintenance Mode, fallback proxy, domaine/Host/SNI, conteneur, image, healthcheck et journaux restent à inspecter par l'opérateur en lecture seule.
- Issues toujours ouvertes : #184 P0 production (mis à jour 2026-12-14 13:04Z), #182 P0 réconciliation Drive/Git et base dédiée (13 décembre 03:11Z), #187 P1 reçus/dépenses (13 décembre 01:28Z). Leurs corps conservent des sections historiques du 6 décembre; #184 mentionne encore 47 migrations.
- Le fichier source `db/migration-integrity-lock.json` a `lockedThrough: 60` et 60 entrées (001–060), SHA de blob `45f2a3af7ec23d60c8333079c9ec6b1b180cb15a`. C'est l'état du dépôt, **pas** une preuve que la base dédiée a appliqué 60/60 migrations. Aucun accès à son registre réel, rôle runtime ou backup/restore de production.
- Dérive documentaire vérifiée sur main : README indique encore « 001 à 045 » (et répète 045 dans la liste); `docs/DEPLOYMENT.md` évoque encore « 0/46 » et une ancienne explication de cause 503; l'ancienne partie de `docs/TASK_QUEUE.md` reste datée du 6 décembre / 47 migrations. Ces textes ne doivent pas être utilisés comme preuve d'état actuel. Le contrôle `scripts/check-project-docs.js` vérifie les sections et limite la taille, et ses règles de compte de migrations ciblent surtout `.env.example`, `docs/PRODUCTION_STARTUP_NO_WAVE.md` et `docs/PRODUCTION-CHECKLIST.md`; il ne garantit pas l'actualité du README, DEPLOYMENT ou des descriptions d'issues.
- Dépendances observées dans le manifeste et lock : package `0.5.3`, Node `>=20.11.0`, nodemailer `10.6.4`, pg résolu `8.23.1`, smtp-server `3.21.9`; `npm audit --omit=dev --audit-level=high` est dans la CI et a réussi dans le job #318, sans compenser son test en échec. Le endpoint GitHub Releases ne retourne aucune release publiée; la lecture de refs/tags a retourné 404, donc aucune conclusion n'est tirée sur les tags.
- Google Drive : `DISABLED_BY_ADMIN / NOT_AVAILABLE / installed=false`. Aucun connecteur Drive accessible; aucune lecture ni synchronisation Drive ne peut être affirmée.

### File de reprise

1. Opérateur : examiner en lecture seule la seule ressource Facturations dans Coolify — Maintenance Mode/fallback, domaine + Host/SNI, image/digest/SHA, état/healthcheck, port 3000, proxy et logs expurgés. Ne pas redémarrer, redéployer ou modifier la configuration sur la seule base d'un 503.
2. Opérateur DB : seulement après identification vérifiée de la base dédiée, lire le ledger réel 001–060, le TLS `verify-full`, les privilèges du rôle runtime et la preuve backup/restauration. Ne pas lancer `ops:prepare-db`, DDL, migration 061 ou changement de privilèges.
3. Branche existante #318 : corriger/reproduire l'erreur de contexte tenant du test OFX et revalider la CI sur son HEAD exact; ne pas transférer les anciens résultats 4/4 du SHA `f9525178...`.
4. Revue humaine/Matt : examiner les PR brouillon une par une et confirmer les décisions propriétaires encore nécessaires. Ce relevé ne constitue aucune approbation de merge, de rail bancaire, d'interac, de Stripe, d'émission ou d'envoi.
5. Après résolution du décalage de documentation : aligner README, DEPLOYMENT, TASK_QUEUE et les descriptions P0 avec le lock 060, tout en séparant explicitement code verrouillé et migrations réellement appliquées.

**NON FINALIZED / LIVE NO-GO.** Aucune facture, aucun courriel, achat, paiement, remboursement, import bancaire réel, écriture de base, migration, changement DNS, merge, redémarrage ou déploiement n'a été exécuté par cette actualisation.



## Actualisation 2026-12-14 — RLS / Interac

| Priorité | Travail | État | Prochaine action |
| --- | --- | --- | --- |
| P1 | Préparation RLS tenant/vues | [PR #318](https://github.com/takatakca/Facturations/pull/318), OPEN/DRAFT, HEAD `f9525178a57a0ee1002848a27198b47cf2bb82dd`; CI 4/4 PR + 4/4 push SUCCESS; 737 tests (736 pass, 0 fail, 1 skip) | Revalider les 8 workflows exact-head; revue sécurité; convertir tous les stores/jobs avant migration 061 |
| P0 | Certification Facturations LIVE | [Issue #184](https://github.com/takatakca/Facturations/issues/184), NO-GO | Opérateur : Coolify/DB en lecture seule, SHA/TLS/health/ready, ledger 001–060, privilèges et backup/restore |
| P1 | Adaptateur Interac | Bloqué contrat/rail/mandat | Propriétaire confirme institution, rail/API/version, sandbox, événement authentifié et statut terminal; aucun appel réel |
| P1 | Remboursements Interac | Non spécifiables sans contrat fournisseur | Définir idempotence, partials, reversals et finalité après réception du contrat |

RLS n'est pas activée dans les migrations 001–060; les deux vues de synthèse n'ont pas encore `security_invoker=true`. Aucun SQL de migration 061 ni changement production autorisé.
# Facturations — File des tâches

## TRIAGE PRIORITAIRE — 14 décembre 2026 (remplace les priorités historiques ci-dessous)

### P0 — blocage LIVE (aucune action destructive autorisée)

1. **Identifier le HTTP 503 sans toucher au déploiement.** Preuve de référence : run programmé [49207464800](https://github.com/takatakca/Facturations/actions/runs/49207464800), job `151471954048`, erreur exacte `PUBLIC_PRODUCTION_HTTPS_PROOF_FAIL=HTTP_503` à `2026-12-14T07:34:24.569Z`, après validation TLS. Route et origine proxy/application inconnues. Opérateur : inspection READ-ONLY de Host/SNI, règles proxy, route `/health` et `/ready`, conteneur/image/digest, SHA servi, ID/horodatage et logs du déploiement. **Ne pas redémarrer ni redéployer sur le seul 503.**
2. **Établir l'état réel du PostgreSQL dédié** : confirmer de façon READ-ONLY que la ressource est exclusivement Facturations; relever le registre 001–060, l'inventaire et les privilèges runtime. Aucun accès DB de production n'est disponible ici. Le verrou 001–060 est seulement un état du dépôt.
3. **Établir la résilience réelle** : fournir preuve de sauvegarde chiffrée et restauration isolée, volume/coffre/clés et procédure de récupération; ne pas exécuter de migration ni toucher aux données clients dans cette reprise.
4. **Après diagnostic et autorisation distincte** : run de preuve HTTPS strict sur le SHA autorisé, OWNER+MFA en staging, parcours authentifié E2E, sécurité mobile/accessibilité, validation fiscale/comptable et Loi 25. La production reste NO-GO jusqu'à toutes les preuves.

### État GitHub / CI vérifié

- `main` = `f5d6f0302686dcbcd67dbb57a150359bf9735703`; 4 workflows push récents SUCCESS : Node 20/22 (run `49231817591`), Chromium (`49231817595`), MFA/PostgreSQL isolé (`49231817598`), privilèges runtime (`49231817652`). Cela ne prouve ni la révision servie ni la base de production.
- [#314](https://github.com/takatakca/Facturations/pull/314) — OPEN/DRAFT, HEAD `de45978dfd1b6919c9f3036bbc6dad6dd9390ce6`; 5 workflows PR conclus SUCCESS, mais job `public-https-and-readiness` SKIPPED sur `pull_request`; seul le test de régression est exécuté. La sonde planifiée sur main reste HTTP 503.
- [#315](https://github.com/takatakca/Facturations/pull/315) — OPEN/DRAFT, HEAD contrôlé `30c0636624b2a662d352d6bf4514830271b1bc1a`; 4/4 workflows PR SUCCESS, tests de calcul seulement.
- [#316](https://github.com/takatakca/Facturations/pull/316) — OPEN/DRAFT, branche documentaire existante `docs/facturations-interac-live-audit-20261214`. Dernier HEAD clos `b6d04a443f3c4c3c455858cb5d7ccfd0f55b42b5` : **8/8 SUCCESS** (4 PR + 4 push; runs consignés dans `WORKLOG.md`). La présente mise à jour de relève crée un nouveau HEAD; re-lire ce HEAD et attendre ses 8 conclusions avant toute fusion/décision. Aucun doublon de PR.
- [#317](https://github.com/takatakca/Facturations/pull/317) — OPEN/DRAFT, HEAD contrôlé `0691b17c886bd47b9528ab65ebf88de2afff78d9`; 4/4 workflows PR SUCCESS, tests synthétiques d'import/crédit bancaire uniquement. Aucun rail bancaire, paiement ou comptabilisation live n'est autorisé.
- #309 PDF v3, #310 récurrences, #311/#312 diagnostics PostgreSQL, #313 runbook Coolify et #305/#306/#307/#308 restent des PR brouillon distinctes; préserver leurs branches et revues. Aucun merge ou « ready » automatique.

### Décisions et limites de cette reprise

- Le dépôt verrouille 60 migrations; leur application live, le rôle runtime réel, le backup/restore, l'image Coolify et le SHA servi restent non prouvés.
- Google Drive : `DISABLED_BY_ADMIN / NOT_AVAILABLE / installed=false`; aucun connecteur Drive n'est présent dans cette session. Aucune synchronisation n'est déclarée.
- Ne pas fusionner les PR en attente sans décision/revue humaine propriétaire exigée par le projet. Ne pas créer une PR concurrente pour les notes : utiliser la branche #316 existante et préserver les commits parallèles.
- Aucun email, achat, paiement, remboursement, facture, commande, appel bancaire, déploiement, redémarrage, migration, écriture de production, secret ou changement DNS.

---

## ÉTAT FACTUEL VÉRIFIÉ — 6 décembre 2026 (GPT-6 / Facturations uniquement)

- `main` protégée : **`b571a1a08a94c809778d73355556daff81fbb364`**. [PR #181](https://github.com/takatakca/Facturations/pull/181) catalogue de produits/services, migration 047, **fusionnée** au SHA `950baeb458308c4addd02f190439ba181e59a3b3`; 10/10 contrôles du commit de fusion réussis. [PR #183](https://github.com/takatakca/Facturations/pull/183) durcit `/ready` contre l'absence des tables/permissions, **fusionnée** au SHA `b571a1a08a94c809778d73355556daff81fbb364`; 10/10 contrôles sur le HEAD de la PR réussis, contrôles du commit de fusion à relever séparément.
- Le dépôt contient **47 migrations verrouillées** (001–047). L'état **réel** du ledger PostgreSQL Coolify est inconnu, `ops:prepare-db` n'a PAS été exécuté dans cette reprise, aucune sauvegarde/restore Coolify attestée. `/ready` exige maintenant `invoice_customers`, `facturations_catalog_products`, `facturations_catalog_product_events` sous le rôle runtime; un 503 avant 047 et attribution des privilèges est volontaire.
- **Blocage LIVE :** accès opérateur Coolify non disponible; HTTPS `facturations.bolon.ca/health` et `/ready` non vérifiable (échec DNS depuis l'environnement de l'agent), aucun SHA déployé, MFA OWNER ou Stripe LIVE prouvé. Un code compilé et une CI verte ne valent pas un déploiement.
- [Issue #182 — collision de migrations](https://github.com/takatakca/Facturations/issues/182) : le lot 1 Codex dans Drive demandait également 047; ne pas remplacer la migration 047 fusionnée. Lots d'émission native/SMTP non fusionnés, nécessitent rebase/revue des dépendances.
- [Issue #184 — preuves opérateur de production](https://github.com/takatakca/Facturations/issues/184) : variables privées, PostgreSQL dédié 47/47, contrôle runtime, TLS, login/MFA, Stripe et parcours, avec preuves sans secrets.
- **Directive de Matt : LIVE uniquement, aucun achat ni envoi externe sans son oui explicite PAR ITEM.** Aucune facture réelle émise, courriel SMTP envoyé, débit/refund Stripe, achat, relance, ou migration de production effectué dans cette session. Ne pas toucher TAKATAK-V1.
- La [note Google Drive de relève](https://docs.google.com/document/d/1zp7-QT51to9iJx4zK0TeJh-lO3rVI7uWspXQZdvyUX8/edit) est mise à jour et vérifiée. Les sections précédentes conservées ci-dessous décrivent leur état à la date indiquée, et non l'état du 6 décembre.


## Tri prioritaire du 6 décembre 2026 — LIVE, sans envoi externe

- **PR #181** : CI sur SHA `6ca0f9649637f5172fa9a4d8681a3e5f68c97033` = 10 success / 0 failure; nouvelle doc et SHA à revalider après push, revue technique requise. Catalogue en code, **pas LIVE**.
- **Conflit de schéma** : le lot 1 dans Drive réclame migration 047 alors que PR #181 utilise aussi 047. Le lot 2 émission native et lot 3 SMTP ne doivent pas être appliqués avant rebase / analyse et reprise des tests. Voir [coordination](MIGRATION_SEQUENCE_COORDINATION_2026-12-06.md).
- **Blocage Coolify** : `FACTURATIONS_BUSINESS_ID` et URL DB runtime/migration, `ops:prepare-db`, certificat public, routes `/health` et `/ready` 200, auth OWNER réelle et Stripe LIVE non attestés. L'agent ne dispose pas du connecteur opérateur.
- **Directive Matt** : aucun achat, envoi SMTP, paiement, remboursement, émission/relance ou communication externe sans oui distinct par action/client. Ne pas substituer une recette synthétique à une preuve LIVE.


## Catalogue privé des produits et services — branche de développement du 5 décembre 2026

La base historique de Facturations n'avait pas de fiches de produits/services persistées; les articles et les taxes étaient saisis indépendamment dans chaque brouillon. Cette branche ajoute une **fonction interne et autonome** (sans Wave et sans Stripe) :

- `db/047_product_catalog.sql` + verrou d'intégrité `migration-integrity-lock.json` : table `facturations_catalog_products` avec `business_id`, `sku` unique par entreprise, prix CAD en centimes, codes TPS/TVQ explicitement choisis, révision optimiste, état actif/inactif; journal `facturations_catalog_product_events` immuable. Les 46 premières migrations restent inchangées.
- `src/product-catalog-store.js` : lecture et écriture réservées à une **session OWNER vivante et confirmée par PostgreSQL**, recherche toujours conditionnée par `business_id`, changements et audit transactionnels, refus de SKU déjà utilisé et de révision dépassée.
- `src/browser-product-catalog.js` : pages FR/EN `/internal/products` (liste de 100 + création/édition), cache interdit, contrôle d'origine, cookie de session, CSRF HMAC, formulaire UTF-8 limité; **aucune facturation déclenchée**.
- `app.js` et `src/dashboard-view.js` : navigation réservée au propriétaire; `ops/runtime-db-grants.sql` et `scripts/verify-runtime-db-privileges.js` : droits stricts d'un rôle runtime sans DELETE ni modification des historiques.
- `tests/product-catalog.test.js` et `tests/product-catalog.integration.test.js` : validation de prix, taxes, échappement HTML, isolation locataire, session révoquée, audit, concurrence et unicité.

**Important :** les codes de taxe sont des choix explicites TPS (5 %) et TVQ (9,975 %) et ne décident pas automatiquement du caractère taxable d'une vente. Le catalogue ne modifie pas les brouillons immuables existants, et l'application ne dispose pas encore d'un mécanisme de conversion automatique produit → ligne de facture. Aucune migration réelle ou facture de client n'a été exécutée depuis cette session. Une fois la PR examinée et les tests verts, l'opérateur appliquera la migration **047** exclusivement à la base Facturations dédiée, après sauvegarde et contrôle des privilèges.


## Priorités à jour — 2026-12-05

| Priorité | Travail | Statut réel | Condition de clôture |
| --- | --- | --- | --- |
| P0 | [#178] Démarrage découplé de Wave | **CODE FUSIONNÉ** `608b9c0d`, CI verte | Déploiement réel du SHA vérifié dans Coolify |
| P0 | Mettre `FACTURATIONS_BUSINESS_ID` / DB / origine HTTPS / MFA dans la **ressource Coolify dédiée** | **BLOQUÉ : accès Coolify non connecté** | Paramètres vérifiés dans l'environnement privé, aucun secret public |
| P0 | Exécuter `ops:prepare-db` sur la base dédiée après sauvegarde et contrôle du nom | **NON EXÉCUTÉ DANS CETTE SESSION** | Ledger complet, `check:runtime-db` réussi, aucune base d'un autre projet |
| P0 | Attester certificat, `/health` et `/ready` externes | **CODE DE PREUVE EN PR**, HTTPS non confirmé | `npm run ops:verify-production` = PASS + certificat public + les deux HTTP 200 |
| P0 | Clients / brouillons et articles / taxes saisies | **CODE EXISTANT**, usage réel non validé | Sessions OWNER réelles, permission croisée interdite, saisie et persistance vérifiées |
| P1 | Catalogue autonome de produits/services et taux fiscaux réutilisables | **À CONSTRUIRE** | Migration, CRUD propriétaire, tests DB et formulaires FR/EN |
| P1 | Paiement Stripe en mode live | **INCOMPLET** (webhook de preuve seulement) | Checkout/intent validé avec compte réel et consentement, pas de fausse preuve |
| P1 | Comptabilité double entrée et reporting de parité Wave | **À CONSTRUIRE** | Journal équilibré, rapports et contrôles d'intégrité propres à Facturations |

Le tableau ci-dessous est historique et ne remplace pas ces priorités.

## File au 2026-12-02

La liste à jour, item par item, est [`FINALISATION.md`](FINALISATION.md). Les lignes ci-dessous (octobre) sont historiques : #158–#160 fusionnées, #171 ré-intégrée sur `claude/compassionate-dijkstra-kmyerl`, #165 à décider.

Date de triage : 2026-10-28. Statuts : `DONE_PR` = code poussé mais pas nécessairement fusionné; `REVIEW` = attendre une revue autorisée; `BLOCKED_EXTERNAL` = preuve réelle ou accès opérateur absent. Les tâches peuvent évoluer; toujours comparer à GitHub avant d'agir.

| Priorité | Tâche | État vérifié | Prochaine action |
| --- | --- | --- | --- |
| P0 | Empêcher une exception du hook readiness d'interrompre le shutdown HTTP/DB | [#171](https://github.com/takatakca/Facturations/pull/171), SHA `efbe5236ca9289f7e49e497e99a0f61cea2fe7fc` : code/test/runbook poussés; CI du HEAD exact à vérifier | Si CI verte, revue indépendante; ne fusionner que selon protection `main` |
| P0 | Garantir un délai de fin de shutdown même si les callbacks HTTP/DB ne terminent jamais | [#171](https://github.com/takatakca/Facturations/pull/171), SHA `9d1e1615239efdbd3ac62e80d095c7de9095478b`, **10/10 checks verts** | Obtenir revue indépendante, ne déployer qu'après staging réel |
| P0 | Libérer PostgreSQL et signaler une erreur lors d'un arrêt HTTP défectueux | [#171](https://github.com/takatakca/Facturations/pull/171), SHA initial `897137b19bf95f82e81247127a79c9014cbee95c` (10/10 CI), HEAD `1cbf7735fbc3b43a28a77a23a9776ffbda3c99fd` (appels concurrents, **10/10 checks verts**) | Revue indépendante nécessaire avant fusion, revue indépendante, fusion seulement selon les règles GitHub |
| P0 | Empêcher `/ready` de rester vert pendant un arrêt serveur avec requête DB déjà en cours | [#170](https://github.com/takatakca/Facturations/pull/170), SHA `2fd6251a19deb66bc44ba36c32052f601093d82f`, code/tests/runbook poussés, **10/10 checks verts** | Obtenir revue indépendante; fusion autorisée seulement après protections |
| P0 | Empêcher les preuves de paiement Stripe de test en production | [#169](https://github.com/takatakca/Facturations/pull/169), SHA initial `c54decd8857e7e2e97526139707e328c4baa7758` (10/10 verts), HEAD `731faefc5a2ae833d9ab51a3145e282d5a1d6086` (UTF-8 strict, **10/10 checks verts**) | Attendre revue indépendante, puis fusion autorisée, fusion selon protection de `main` |
| P0 | Rejeter les preuves de préproduction de taille excessive ou de date ambiguë | [#168](https://github.com/takatakca/Facturations/pull/168), SHA `395d133795741ce202a3dd9eab23e10c7b7dc4e5`, code/tests/docs poussés | Examiner les checks du HEAD exact, corriger tout échec, attendre revue indépendante; aucun GO réel n'est validé |
| P0 | Refuser les cookies de portail client surdimensionnés | [#167](https://github.com/takatakca/Facturations/pull/167) : code/tests poussés, 10/10 checks verts au SHA `16be6d2f7b716dc6ab44975ee8818665ba695ab3` | Revue indépendante, fusion selon règles GitHub |
| P0 | Réparer les formulaires et la connexion Chromium | [#158](https://github.com/takatakca/Facturations/pull/158) : code et test proposés, non fusionnés | Revue indépendante du SHA exact, CI puis fusion autorisée |
| P0 | Durcir l'ingestion Stripe (taille du corps, requête avortée) | [#163](https://github.com/takatakca/Facturations/pull/163) : `DONE_PR`, 10 checks verts, revue demandée | Intégrer les remarques de revue, fusionner selon protection |
| P0 | Éviter les lectures JSON bloquées sur uploads interrompus | [#165](https://github.com/takatakca/Facturations/pull/165) : `DONE_PR`, 10/10 checks verts, revue en attente | Revue indépendante, fusion selon règles GitHub |
| P0 | Consolider les outils de relève et vérifier leur présence en CI | [#164](https://github.com/takatakca/Facturations/pull/164), CI verte, revue en attente | Examiner et fusionner selon protection de main |
| P0 | Interdire le UTF-8 invalide dans les documents de relève | [#166](https://github.com/takatakca/Facturations/pull/166), empilée sur #164 : correctif et tests poussés | Vérifier CI du HEAD final, revue #164 puis retargeter #166 |
| P1 | Préparer staging dédié et création du premier OWNER | [#159](https://github.com/takatakca/Facturations/pull/159) : kit Coolify proposé, non fusionné | Revue, puis construire un environnement isolé autorisé et vérifier HTTPS/DB/MFA |
| P1 | Exposer les statuts d'émission/solde à TAKATAK sans données étrangères | [#160](https://github.com/takatakca/Facturations/pull/160) : implémentation proposée, non fusionnée | Revue, CI, test interentreprises, fusion |
| P1 | Règle de worklog et outil Claude de relève | [#162](https://github.com/takatakca/Facturations/pull/162) : PR documentation en attente | Examiner les éventuels conflits avec ces cinq nouveaux documents |
| P2 | Consolider la chaîne des PR IA et UX (dont #122–#147) | Plusieurs PR ouvertes, dépendances entre branches | Examiner ordre, test, sécurité des actions proposées, revues une par une |
| P2 | Connecteur Wave d'émission réelle et réconciliation | `BLOCKED_EXTERNAL` : compte de test autorisé, mappings et preuves fournisseur absents | Définir et tester dans environnement isolé; ne pas activer les écritures réelles |
| P2 | Livraisons email, callbacks signés et preuves de remise | `BLOCKED_EXTERNAL` | Valider le fournisseur, domaine, signature et sandbox; garder les envois réels désactivés |
| P2 | Fiscalité, profil émetteur, règles d'accès client et vie privée | `BLOCKED_EXTERNAL` | Validation juridique/comptable et tests de séparation des données |
| P2 | Sauvegarde/restauration, vulnérabilités, accessibilité, exploitation et GO/NO-GO | `BLOCKED_EXTERNAL` | Exercices réels et preuves du SHA déployé, pas seulement CI synthétique |

## Règles d'exécution

1. Lire `AGENTS.md`, `README.md`, `PROJECT_STATUS.md` et les PR ouvertes.
2. Ne pas commencer une fonctionnalité déjà développée sur une branche existante; vérifier sa diff et sa base.
3. Corriger les tests rouges et les failles bloquantes avant d'ajouter des fonctionnalités.
4. N'effectuer aucune opération financière réelle ni déploiement sur des systèmes TAKATAK existants sans ses autorisations spécifiques.
5. Après chaque tâche, actualiser `AGENT_HANDOFF.md` et les statuts sans présenter les mocks comme du réel.
