# Facturations — liste de contrôle de démarrage en production

Statut au 2026-12-05. Mode **LIVE seulement** (aucun mode test). Ne contient aucun secret ni valeur de variable.

## Seul geste propriétaire restant avant le démarrage

- **Coolify → application → Environment Variables : poser `FACTURATIONS_BUSINESS_ID`** (clé de locataire propre à l'app, texte court stable, ex. `groupe-takatak`; **permanente**, écrite dans chaque ligne), puis *Redeploy*. Aucune variable Wave n'est requise (PR #178). Si elle manque, le journal de démarrage affiche `(missing: FACTURATIONS_BUSINESS_ID)`.

Variables déjà exigées (items 11–12 de `FINALISATION.md`) : `NODE_ENV=production`, `FACTURATIONS_TRUST_PROXY=1`, `FACTURATIONS_PUBLIC_ORIGIN=https://facturations.bolon.ca`, `FACTURATIONS_TOTP_ENCRYPTION_KEY` (64 hex), `FACTURATIONS_DATABASE_URL` (rôle runtime), et pour la préparation de la base `FACTURATIONS_MIGRATION_DATABASE_URL`, `FACTURATIONS_RUNTIME_DB_ROLE`, `FACTURATIONS_RUNTIME_DB_PASSWORD`.

## Séquence (Terminal Coolify, une fois le conteneur stable)

1. `npm run ops:prepare-db -- --confirm=APPLY_FACTURATIONS_MIGRATIONS` → `46/46 applied`, rôle runtime créé, droits minimaux appliqués. Relançable sans risque (0 nouvelle).
2. `npm run check:runtime-db` → `PASS`.
3. *Restart*; `/health` et `/ready` → 200; certificat valide (le contrôle de santé exige `/ready`).
4. `npm run ops:bootstrap-owner -- --email=… --verified-by="…" --confirm=BOOTSTRAP_FIRST_OWNER` avec le propriétaire présent (code TOTP).
5. Connexion `/internal/login?lang=fr`, puis parcours client → brouillon → révision → approbation.

## Vérifié dans le code et en répétition locale (PostgreSQL jetable, données synthétiques, mode production)

- Démarrage sans aucune variable Wave; `/health`, `/ready`, sonde du conteneur (421 hors proxy HTTPS).
- `ops:prepare-db` 46/46, relance idempotente, refus sans confirmation; `check:runtime-db` PASS.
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
