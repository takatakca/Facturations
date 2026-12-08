# Facturations — Décisions et contraintes

## Catalogue privé des produits et services — branche de développement du 5 décembre 2026

La base historique de Facturations n'avait pas de fiches de produits/services persistées; les articles et les taxes étaient saisis indépendamment dans chaque brouillon. Cette branche ajoute une **fonction interne et autonome** (sans Wave et sans Stripe) :

- `db/047_product_catalog.sql` + verrou d'intégrité `migration-integrity-lock.json` : table `facturations_catalog_products` avec `business_id`, `sku` unique par entreprise, prix CAD en centimes, codes TPS/TVQ explicitement choisis, révision optimiste, état actif/inactif; journal `facturations_catalog_product_events` immuable. Les 46 premières migrations restent inchangées.
- `src/product-catalog-store.js` : lecture et écriture réservées à une **session OWNER vivante et confirmée par PostgreSQL**, recherche toujours conditionnée par `business_id`, changements et audit transactionnels, refus de SKU déjà utilisé et de révision dépassée.
- `src/browser-product-catalog.js` : pages FR/EN `/internal/products` (liste de 100 + création/édition), cache interdit, contrôle d'origine, cookie de session, CSRF HMAC, formulaire UTF-8 limité; **aucune facturation déclenchée**.
- `app.js` et `src/dashboard-view.js` : navigation réservée au propriétaire; `ops/runtime-db-grants.sql` et `scripts/verify-runtime-db-privileges.js` : droits stricts d'un rôle runtime sans DELETE ni modification des historiques.
- `tests/product-catalog.test.js` et `tests/product-catalog.integration.test.js` : validation de prix, taxes, échappement HTML, isolation locataire, session révoquée, audit, concurrence et unicité.

**Important :** les codes de taxe sont des choix explicites TPS (5 %) et TVQ (9,975 %) et ne décident pas automatiquement du caractère taxable d'une vente. Le catalogue ne modifie pas les brouillons immuables existants, et l'application ne dispose pas encore d'un mécanisme de conversion automatique produit → ligne de facture. Aucune migration réelle ou facture de client n'a été exécutée depuis cette session. Une fois la PR examinée et les tests verts, l'opérateur appliquera la migration **047** exclusivement à la base Facturations dédiée, après sauvegarde et contrôle des privilèges.


## Décision propriétaire supérieure et vérifiée — 2026-12-04/05

- **D-014 (ADOPTÉE)** : abandon du fournisseur Wave, développement d'une application Facturations interne avec parité fonctionnelle cible (cf. `docs/SPEC-PARITE-WAVE.md` et PR #175, #176, #177). `FACTURATIONS_BUSINESS_ID` identifie le périmètre de la base Facturations; `WAVE_BUSINESS_ID` n'est plus nécessaire au démarrage depuis [PR #178](https://github.com/takatakca/Facturations/pull/178), fusionnée au SHA `608b9c0ddf8ae48405c7021601d0555aed6bc077`. Les décisions précédentes mentionnant Wave s'appliquent à l'historique, pas à la nouvelle architecture.
- **D-015 (EN COURS)** : avant de déclarer production LIVE, capturer preuve TLS public valide et `GET /health` + `GET /ready` à 200 depuis l'extérieur. Le code de contrôle ne remplace pas une vérification du SHA déployé, du rôle runtime, des migrations ou de Stripe.
- **D-016 (NON VALIDÉE)** : aucune configuration ou exécution réelle Coolify, migration, émission, email ou opération Stripe n'est attestée dans cette session. Un webhook d'observation Stripe ne constitue pas le Checkout ni un paiement.

Les décisions historiques restent reproduites ci-dessous pour traçabilité et ne doivent pas être appliquées lorsqu'elles contredisent D-014.


Historique de décisions techniques observées, vérifié au **2026-10-28**. Ce document distingue expressément les décisions déjà inscrites au dépôt des propositions encore soumises à revue.

| ID | Décision/contrainte | Source | État |
| --- | --- | --- | --- |
| D-001 | Facturations reste une application autonome FR/EN distincte du tableau de bord général GROUPE TAKATAK. | `AGENTS.md`, `docs/product-blueprint.md` | Adoptée en architecture |
| D-002 | Identité TAKATAK maître, mais appels serveur-à-serveur signés, droits OWNER/STAFF et `business_id` validés par Facturations; jamais de secrets dans le navigateur. | `docs/takatak-dashboard-integration-handoff-v1.md` | Contrat du code actuel; homologation réelle en attente |
| D-003 | Brouillon → revue humaine → autorisation d'émission → livraison explicitement et séparément autorisée. Aucune IA ne déclenche l'émission ou l'envoi. | `AGENTS.md`, `README.md` | Invariant obligatoire |
| D-004 | PostgreSQL isolé, migrations append-only, privilèges minimaux et restauration testée; jamais de modifications des autres bases TAKATAK. | `AGENTS.md`, `docs/staging-go-no-go.md` | Obligatoire |
| D-005 | SHA exact, CI, approbation indépendante, staging HTTPS et GO/NO-GO réel précèdent la production. | `docs/final-go-live-runbook.md` | Obligatoire |
| D-006 | Les données Stripe synthétiques et `SIMULATED_EMAIL` ne constituent jamais une preuve de paiement réel ou de livraison. | `docs/stripe-verified-payment-webhook.md`, `README.md` | Obligatoire |
| D-007 | Aucun écrasement de `main`, aucun force-push destructif; changements via branches et PR compatibles avec la protection constatée. | `AGENTS.md`; GitHub `main` protected | Obligatoire |
| D-008 | Ajouter cinq documents de relève et une vérification CI sans activer de fonctionnalités financières. | Demande de reprise du 2026-10-14 | En PR |
| D-009 | Les événements Stripe de test ne doivent jamais alimenter les preuves de paiement en production; l'option test ne peut être activée qu'en staging isolé. | `docs/stripe-verified-payment-webhook.md`, [PR #169](https://github.com/takatakca/Facturations/pull/169) | Invariant documenté, verrou technique en PR non fusionnée |
| D-010 | Le statut readiness doit être indisponible après le déclenchement du drainage du serveur, même si une vérification SQL déjà en cours retourne ensuite avec succès. | `src/readiness-probe.js`, [PR #170](https://github.com/takatakca/Facturations/pull/170) et `docs/final-go-live-runbook.md` | Correction et tests en PR; validation réelle de staging en attente |
| D-011 | Si la fermeture du serveur HTTP échoue, le nettoyage du pool PostgreSQL doit néanmoins être tenté et l'échec signalé; les appels concurrents attendent la même fermeture. La limite de temps couvre les opérations HTTP et DB sans marquer un dépassement comme succès. Des tests synthétiques précèdent les exercices staging. | `src/graceful-shutdown.js`, [PR #171](https://github.com/takatakca/Facturations/pull/171), `docs/final-go-live-runbook.md` | Correctif proposé en PR; staging non homologué |

## À ne pas considérer comme décidé

- **Plateforme du staging/production :** MochaHost et la proposition Coolify/Contabo #159 coexistent dans les documents; aucun déploiement constaté.
- **Activation Wave réelle :** aucune autorisation transactionnelle, preuve de réconciliation ni validation d'un compte de test n'est constatée.
- **Fournisseur email et consentement client :** non homologués; les actions externes restent désactivées.
- **Environnement Stripe réel et remboursements :** le traitement de preuves webhook n'autorise pas de créer ou rembourser une transaction.
- **Conformité légale/fiscale et rétention :** revue indépendante exigée; ne jamais inventer de numéro de taxes ou de certification.

| D-012 | **Proposition technique en revue** : si le hook readiness `markDraining()` échoue, l'arrêt HTTP/DB reste obligatoire; sortie en échec, aucun succès implicite. | [PR #171](https://github.com/takatakca/Facturations/pull/171) SHA `efbe5236ca9289f7e49e497e99a0f61cea2fe7fc` | Poussé, revue et validation staging en attente |
| D-013 | **Séparation existante confirmée** : Facturations B2B/Wave est distinct des reçus restaurant Food Hub/ON2GO/Clover/QCMEV; aucun lien de code interproduits n'est attesté et aucune intégration automatique n'est autorisée par cette note. | Addendum Google Drive du 2026-10-27 et [relève du 2026-10-28](https://docs.google.com/document/d/1zp7-QT51to9iJx4zK0TeJh-lO3rVI7uWspXQZdvyUX8/edit) | Architecture à préserver; tout nouveau contrat nécessite validation distincte |
| D-014 | **[Remplacée le 2026-12-04/05 : l'identifiant de locataire est `FACTURATIONS_BUSINESS_ID` ; `WAVE_BUSINESS_ID` n'est qu'un repli hérité, voir `src/config.js` et PR #178.]** `WAVE_BUSINESS_ID` est la clé de locataire permanente (colonne `business_id` de chaque ligne) : valeur réelle de l'entreprise Wave, jamais changée après la première migration, identique au `FACTURATIONS_BUSINESS_ID` de TAKATAK. | `src/config.js`, `docs/coolify-staging-deployment.md` (2026-12-02) | Obligatoire |

## Procédure pour consigner une nouvelle décision

Ajouter la date, l'ID, la décision effectivement autorisée, ses implications de sécurité, sa source (PR/issue/runbook) et le SHA pertinent. Ne pas transformer une recommandation d'agent en décision du propriétaire sans preuve.
