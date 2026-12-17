# Facturations — liste de contrôle de démarrage en production

## ÉTAT FACTUEL VÉRIFIÉ — 6 décembre 2026 (GPT-6 / Facturations uniquement)

- `main` protégée : **`b571a1a08a94c809778d73355556daff81fbb364`**. [PR #181](https://github.com/takatakca/Facturations/pull/181) catalogue de produits/services, migration 047, **fusionnée** au SHA `950baeb458308c4addd02f190439ba181e59a3b3`; 10/10 contrôles du commit de fusion réussis. [PR #183](https://github.com/takatakca/Facturations/pull/183) durcit `/ready` contre l'absence des tables/permissions, **fusionnée** au SHA `b571a1a08a94c809778d73355556daff81fbb364`; 10/10 contrôles sur le HEAD de la PR réussis, contrôles du commit de fusion à relever séparément.
- Le dépôt contient **63 migrations verrouillées** (001–063 ; 061/062 préparent le RLS avec RLS OFF, 063 est une activation séparée et différée ; 51 migrations avec l'envoi SMTP autorisé — 048 reconstruite, 050 renommage du fournisseur `FACTURATIONS`, 051 gardes `SECURITY DEFINER` option C, voir docs/emission-native.md). L'état **réel** du ledger PostgreSQL Coolify est inconnu, `ops:prepare-db` n'a PAS été exécuté dans cette reprise, aucune sauvegarde/restore Coolify attestée. `/ready` exige maintenant `invoice_customers`, `facturations_catalog_products`, `facturations_catalog_product_events` sous le rôle runtime; un 503 avant 047 et attribution des privilèges est volontaire.
- **Blocage LIVE :** accès opérateur Coolify non disponible; HTTPS `facturations.bolon.ca/health` et `/ready` non vérifiable (échec DNS depuis l'environnement de l'agent), aucun SHA déployé, MFA OWNER ou Stripe LIVE prouvé. Un code compilé et une CI verte ne valent pas un déploiement.
- [Issue #182 — collision de migrations](https://github.com/takatakca/Facturations/issues/182) : le lot 1 Codex dans Drive demandait également 047; ne pas remplacer la migration 047 fusionnée. Lots d'émission native/SMTP fusionnés (#190/#191/#192, `main` 9e63d5a2) ; 050/051 proposés dans cette PR, en attente de fusion.
- [Issue #184 — preuves opérateur de production](https://github.com/takatakca/Facturations/issues/184) : variables privées, PostgreSQL dédié, registre 001–063 verrouillé par `db/migration-integrity-lock.json` (063 reste séparément autorisé), contrôle runtime, TLS, login/MFA, Stripe et parcours, avec preuves sans secrets.
- **Directive de Matt : LIVE uniquement, aucun achat ni envoi externe sans son oui explicite PAR ITEM.** Aucune facture réelle émise, courriel SMTP envoyé, débit/refund Stripe, achat, relance, ou migration de production effectué dans cette session. Ne pas toucher TAKATAK-V1.
- La [note Google Drive de relève](https://docs.google.com/document/d/1zp7-QT51to9iJx4zK0TeJh-lO3rVI7uWspXQZdvyUX8/edit) est mise à jour et vérifiée. Les sections précédentes conservées ci-dessous décrivent leur état à la date indiquée, et non l'état du 6 décembre.


## Contrôle bloquant ajouté le 6 décembre 2026

Après fusion du catalogue (#181), `main` a 47 migrations verrouillées, mais **le nombre exécuté dans Coolify est inconnu**. Le précédent `/ready` ne testait que `SELECT 1` et pouvait réussir sur une base vide. La branche `fix/readiness-requires-invoicing-schema-20261206` vérifie aussi l'existence/l'accès en lecture des tables nécessaires de facturation et catalogue sans lire leurs lignes. Une base sans 047 ou un rôle runtime sans les droits SELECT retourne volontairement **503**; cela ne doit pas être masqué en forçant le healthy.

Ordre d'exécution : identifier la ressource et DB dédiée dans Coolify, sauvegarder, vérifier l'intégrité du lock, appliquer la migration 047 après 001–046 via le compte migrateur, attribuer les droits runtime et exécuter `npm run check:runtime-db`, redémarrer puis recueillir les deux preuves HTTPS `/health` **et** `/ready` 200 via sonde externe. La réponse `/ready` seule n'atteste toujours pas le numéro du SHA déployé, la MFA OWNER ou une transaction Stripe live. Ne faire aucun achat ni envoi externe sans oui de Matt pour le geste distinct.


## Catalogue privé des produits et services — branche de développement du 5 décembre 2026

La base historique de Facturations n'avait pas de fiches de produits/services persistées; les articles et les taxes étaient saisis indépendamment dans chaque brouillon. Cette branche ajoute une **fonction interne et autonome** (sans Wave et sans Stripe) :

- `db/047_product_catalog.sql` + verrou d'intégrité `migration-integrity-lock.json` : table `facturations_catalog_products` avec `business_id`, `sku` unique par entreprise, prix CAD en centimes, codes TPS/TVQ explicitement choisis, révision optimiste, état actif/inactif; journal `facturations_catalog_product_events` immuable. Les 46 premières migrations restent inchangées.
- `src/product-catalog-store.js` : lecture et écriture réservées à une **session OWNER vivante et confirmée par PostgreSQL**, recherche toujours conditionnée par `business_id`, changements et audit transactionnels, refus de SKU déjà utilisé et de révision dépassée.
- `src/browser-product-catalog.js` : pages FR/EN `/internal/products` (liste de 100 + création/édition), cache interdit, contrôle d'origine, cookie de session, CSRF HMAC, formulaire UTF-8 limité; **aucune facturation déclenchée**.
- `app.js` et `src/dashboard-view.js` : navigation réservée au propriétaire; `ops/runtime-db-grants.sql` et `scripts/verify-runtime-db-privileges.js` : droits stricts d'un rôle runtime sans DELETE ni modification des historiques.
- `tests/product-catalog.test.js` et `tests/product-catalog.integration.test.js` : validation de prix, taxes, échappement HTML, isolation locataire, session révoquée, audit, concurrence et unicité.

**Important :** les codes de taxe sont des choix explicites TPS (5 %) et TVQ (9,975 %) et ne décident pas automatiquement du caractère taxable d'une vente. Le catalogue ne modifie pas les brouillons immuables existants, et l'application ne dispose pas encore d'un mécanisme de conversion automatique produit → ligne de facture. Aucune migration réelle ou facture de client n'a été exécutée depuis cette session. Une fois la PR examinée et les tests verts, l'opérateur appliquera la migration **047** exclusivement à la base Facturations dédiée, après sauvegarde et contrôle des privilèges.


Statut au 2026-12-05. Mode **LIVE seulement** (aucun mode test). Ne contient aucun secret ni valeur de variable.

## Seul geste propriétaire restant avant le démarrage

- **Coolify → application → Environment Variables : poser `FACTURATIONS_BUSINESS_ID`** (clé de locataire propre à l'app, texte court stable, ex. `groupe-takatak`; **permanente**, écrite dans chaque ligne), puis *Redeploy*. Aucune variable Wave n'est requise (PR #178). Si elle manque, le journal de démarrage affiche `(missing: FACTURATIONS_BUSINESS_ID)`.

Variables déjà exigées (items 11–12 de `FINALISATION.md`) : `NODE_ENV=production`, `FACTURATIONS_TRUST_PROXY=1`, `FACTURATIONS_PUBLIC_ORIGIN=https://facturations.bolon.ca`, `FACTURATIONS_TOTP_ENCRYPTION_KEY` (64 hex), `FACTURATIONS_DATABASE_URL` (rôle runtime), et pour la préparation de la base `FACTURATIONS_MIGRATION_DATABASE_URL`, `FACTURATIONS_RUNTIME_DB_ROLE`, `FACTURATIONS_RUNTIME_DB_PASSWORD`.

## Séquence (Terminal Coolify, une fois le conteneur stable)

1. `npm run ops:prepare-db -- --confirm=APPLY_FACTURATIONS_MIGRATIONS` → 061/062 appliquées avec RLS OFF et 063 pending par défaut; `63/63` uniquement après l’autorisation séparée de 063. Rôle runtime créé, droits minimaux appliqués. Relançable sans risque (0 nouvelle).
2. `npm run check:runtime-db` → `PASS`.
3. *Restart*; `/health` et `/ready` → 200; certificat valide (le contrôle de santé exige `/ready`).
4. `npm run ops:bootstrap-owner -- --email=… --verified-by="…" --confirm=BOOTSTRAP_FIRST_OWNER` avec le propriétaire présent (code TOTP).
5. Connexion `/internal/login?lang=fr`, puis parcours client → brouillon → révision → approbation.

## Vérifié dans le code et en répétition locale (PostgreSQL jetable, données synthétiques, mode production)

- Démarrage sans aucune variable Wave; `/health`, `/ready`, sonde du conteneur (421 hors proxy HTTPS).
- `ops:prepare-db` prépare 061/062 avec RLS OFF et 063 pending par défaut; `63/63` seulement après autorisation séparée de 063; relance idempotente, refus sans confirmation; `check:runtime-db` PASS.
- Premier propriétaire + TOTP; second bootstrap refusé; mauvais code TOTP → 401; connexion; déconnexion.
- Brouillon (création, révision, conflit 409), aperçu, soumission, révision, **approbation, impression, autorisation d'émission en attente**, fiche client et modification de contact.
- Taxes : TPS **5 %** (50,00 $ sur 1 000,00 $) et TVQ **9,975 %** (99,75 $), calculées côté serveur en cents entiers.

## Défauts corrigés par cette branche

1. **Approbation, impression, autorisation et chaîne d'émission : 503 en production.** Des requêtes `SELECT … FOR SHARE` verrouillaient des tables en ajout seul (`invoice_drafts`, factures émises, documents…). PostgreSQL exige le privilège UPDATE pour verrouiller une ligne; le rôle runtime n'en a (volontairement) pas, donc `permission denied`. La CI ne le voyait pas car elle tourne sous le rôle propriétaire. Les verrous inertes sont retirés (les tables sont immuables par déclencheur); les verrous sur lignes modifiables restent. Test statique `tests/runtime-row-lock-privileges.test.js` : tout verrou doit viser une table que le rôle runtime peut mettre à jour.
2. **Étiquettes de taxes inversées de Wave** (« TPS 9,975 % », « TVQ 5 % ») : une taxe nommée TPS/GST ou TVQ/QST doit porter son taux légal (5 % / 9,975 %), sinon `TAX_RATE_MISMATCH` avant tout enregistrement (`src/quebec-sales-taxes.js`). Aucun taux n'est copié de Wave; les autres codes de taxe ne sont pas contraints.

## Non couvert / à ne pas confondre avec « terminé »

- Aucun enregistrement de produits/services ni de taux en base : les taxes sont saisies par brouillon (aucun préremplissage); catalogue produits et référentiel de taxes à construire (parité Wave, phase suivante).
- `/api/customers` et `/api/dashboard/summary` répondent 503 par cookie de session : ces routes API exigent un jeton porteur (comportement actuel, non modifié). Les pages `/internal/*` fonctionnent.
- Portail client sans publication : accès refusé (attendu). Émission réelle, courriel, Stripe LIVE, HTTPS public, sauvegardes, revue fiscale : voir `FINALISATION.md`; rien n'est émis ni envoyé par cette branche.
