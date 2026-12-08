# Audit de finalisation — passe du 2026-12-08

Base : main `7644ccc` (aucune PR ouverte). Lecture et commandes locales seulement ; aucun accès Coolify, base ou production.

## « WAVE_BUSINESS_ID manquant » : périmé
- `src/config.js` : la variable de départ attendue est `FACTURATIONS_BUSINESS_ID` ; `WAVE_BUSINESS_ID` n'est qu'un repli hérité (bases créées avant le renommage). En production, la liste des variables manquantes nomme `FACTURATIONS_BUSINESS_ID` (jamais Wave) — vérifié dans le code.
- Ce qui reste côté opérateur : **poser `FACTURATIONS_BUSINESS_ID`** (et les autres variables privées) dans Coolify. Je ne l'ai pas fait et n'ai pas d'accès.
- Documentation périmée corrigée dans cette passe : `docs/AGENT_HANDOFF.md` (reprise du 2026-12-02), `docs/DECISIONS.md` (D-014), `.env.example` (nombre de migrations).

## Migrations
- `npm run check:migrations` : PASS, verrou 001–051 (51 fichiers `db/*.sql`), preuve SHA-256 `9654b193…5492`.
- Appliquées sur la base dédiée ? **Non vérifié** (exige `ops:prepare-db`, action de l'opérateur, et aucun accès base ici). Le chiffre à relever est celui du verrou au moment de l'exécution.
- 052 : réservé au registre d'incidents (revue propriétaire avant tout SQL).

## État des PR / modules (fusionnés)
Devis (règles), récurrence (calendrier), droits Loi 25 (règles), rappels 3/5/7 jours après l'échéance (préparation seulement), formulaire Loi 25 (validation + page, **non branché**), brouillon de dépense #187 (règles). Tous purs : aucun stockage, aucune route, aucun envoi.

## Ne dépend pas du propriétaire — fait ou en cours
Docs périmées (ci-dessus) ; règles pures ; CI verte. Fait aussi : #187 analyse CSV bancaire stricte (`src/bank-csv-import.js`, données synthétiques, aucune route ni stockage).

## Dépend du propriétaire / opérateur (non vérifié)
SHA servi ; `FACTURATIONS_BUSINESS_ID` dans Coolify ; `ops:prepare-db` ; `check:runtime-db` ; `ops:verify-production` ; OWNER + MFA ; mot de passe d'application Gmail ; migration/schéma des nouvelles fonctions ; canal Loi 25 ; frais de retard ; validation juridique.
