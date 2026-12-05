# Catalogue produits/services et taux de taxes réutilisables (Phase 1, lot 1)

Statut (2026-12-05, branche `claude/admiring-darwin-f1nrhh`) — signé Claude Sonnet 5.5.

## Implémenté
- Migration `db/047_tax_rates_and_catalog.sql` (verrouillée dans `migration-integrity-lock.json`, 47/47) : `facturations_tax_rate_versions`, `facturations_catalog_items`, `facturations_catalog_item_versions`.
- **Append-only par version** : un changement = une nouvelle révision; déclencheur PostgreSQL qui refuse UPDATE/DELETE. Le rôle runtime n'a donc que SELECT + INSERT (`ops/runtime-db-grants.sql`, `verify-runtime-db-privileges.js` mis à jour) et **aucun verrou de ligne** n'est pris (leçon de la PR #180); la concurrence passe par `pg_advisory_xact_lock` + révision attendue (409 `REVISION_CONFLICT`).
- `src/catalog-store.js` : écritures réservées à une session OWNER valide (sinon 403), lectures limitées au locataire, SKU unique insensible à la casse, argent en cents entiers CAD seulement, taxes par défaut vérifiées actives à l'écriture, `resolveLineDefaults()` renvoie prix et taux courants comme **suggestion de ligne** (aucune décision d'applicabilité fiscale).
- **Garde de taux légaux, à deux niveaux (application et CHECK PostgreSQL)** : tout taux dont le code ou le libellé nomme TPS/GST doit valoir 5,000 %, TVQ/QST 9,975 %. L'inversion constatée dans le compte Wave (« TPS 9,975 % / TVQ 5 % ») est impossible à enregistrer.

## Testé
`tests/catalog-store.test.js` (validation, inversion Wave, bornes) et `tests/catalog-store.integration.test.js` sur PostgreSQL 16 jetable : création/versions, conflit de révision, deux écritures concurrentes (une seule gagne), isolation entre locataires, refus STAFF, append-only, désactivation. Suite complète : 374/374 avec base de test.

## Non fait / bloqué
- Routes HTTP et formulaires FR/EN du catalogue (lot 2) — le magasin n'est pas encore exposé au navigateur.
- Branchement des lignes de brouillon sur le catalogue; remappage des données Wave (aucune donnée Wave importée).
- La migration 047 n'est **pas** appliquée à la base dédiée (geste propriétaire : `ops:prepare-db`, 46 → 47 selon l'état réel de la base).
- Revue fiscale externe des taux et de leur applicabilité.
